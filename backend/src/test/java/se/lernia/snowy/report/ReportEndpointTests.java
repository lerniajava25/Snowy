package se.lernia.snowy.report;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockPart;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.image.*;
import se.lernia.snowy.security.*;
import se.lernia.snowy.support.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@IsolatedPostgresTest
@ContextConfiguration(initializers = LocalImageStorageTestInitializer.class)
class ReportEndpointTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @MockitoBean CurrentUserProvider identities;
    @MockitoSpyBean ImageStorageService images;
    private final List<Long> organizations = new ArrayList<>();
    private Long organization;
    private Long user;
    private Long colleague;
    private Long foreignOrganization;
    private Long foreignUser;
    private byte[] png;

    @BeforeEach void setup() throws Exception {
        assertThat(jdbc.queryForObject("select current_database()", String.class)).isEqualTo("snowy_report_test");
        organization = organization();
        foreignOrganization = organization();
        user = user(organization);
        colleague = user(organization);
        foreignUser = user(foreignOrganization);
        when(identities.requireCurrentUser()).thenReturn(new CurrentUser(user, organization, Role.USER));
        var buffer = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "png", buffer);
        png = buffer.toByteArray();
    }

    @AfterEach void cleanupFixtures() {
        for (Long id : organizations) {
            jdbc.update("delete from reports where organization_id = ?", id);
            jdbc.update("delete from users where organization_id = ?", id);
            jdbc.update("delete from organizations where id = ?", id);
        }
        organizations.clear();
    }

    private Long organization() {
        Long id = jdbc.queryForObject("insert into organizations (name) values ('Synthetic endpoint test') returning id", Long.class);
        organizations.add(id);
        return id;
    }

    private Long user(Long org) {
        return jdbc.queryForObject("""
                insert into users (organization_id, email, password_hash, first_name, last_name, role)
                values (?, ?, 'synthetic-only', 'Synthetic', 'Endpoint', 'USER') returning id
                """, Long.class, org, UUID.randomUUID() + "@example.invalid");
    }

    private Long report(Long org, Long author, boolean deleted) {
        return jdbc.queryForObject("""
                insert into reports (organization_id, user_id, latitude, longitude, snow_depth_cm, image_key, ai_status, deleted_at)
                values (?, ?, 59, 18, 12.34, 'synthetic/unavailable.png', 'PENDING', ?) returning id
                """, Long.class, org, author, deleted ? java.sql.Timestamp.from(java.time.Instant.now()) : null);
    }

    private MockMultipartHttpServletRequestBuilder upload(String json) {
        MockPart data = new MockPart("report", json.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        data.getHeaders().setContentType(MediaType.APPLICATION_JSON);
        MockPart image = new MockPart("image", "snow.png", png);
        image.getHeaders().setContentType(MediaType.IMAGE_PNG);
        return multipart("/api/v1/reports").part(data, image);
    }

    private MockMultipartHttpServletRequestBuilder upload() {
        return upload("{\"latitude\":59,\"longitude\":18,\"snowDepthCm\":12.34}");
    }

    @ParameterizedTest @EnumSource(Role.class)
    void createsCommittedPendingReportAndRetrievesPrivateImage(Role role) throws Exception {
        List<Boolean> transactions = new ArrayList<>();
        when(identities.requireCurrentUser()).thenAnswer(call -> {
            transactions.add(TransactionSynchronizationManager.isActualTransactionActive());
            return new CurrentUser(user, organization, role);
        });
        var result = mvc.perform(upload()).andExpect(status().isCreated())
                .andExpect(jsonPath("$.userId").value(user)).andExpect(jsonPath("$.organizationId").value(organization))
                .andExpect(jsonPath("$.aiStatus").value("PENDING")).andExpect(jsonPath("$.version").value(0))
                .andExpect(jsonPath("$.surfaceType").isEmpty()).andExpect(jsonPath("$.aiSurfaceType").isEmpty())
                .andReturn();
        assertThat(transactions).containsExactly(false, true);
        String location = result.getResponse().getHeader("Location");
        Long id = jdbc.queryForObject("select id from reports where organization_id = ?", Long.class, organization);
        assertThat(location).isEqualTo("/api/v1/reports/" + id);
        assertThat(result.getResponse().getContentAsString()).doesNotContain("imageKey");
        mvc.perform(get(location)).andExpect(status().isOk()).andExpect(jsonPath("$.id").value(id));
        mvc.perform(get(location + "/image")).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "private,no-store"))
                .andExpect(content().contentType("image/png")).andExpect(content().bytes(png));
        verify(images, never()).delete(anyString());
    }

    @ParameterizedTest @EnumSource(Role.class)
    void scopesRowsCountsDetailsAndImageAccess(Role role) throws Exception {
        Long own = report(organization, user, false);
        Long peer = report(organization, colleague, false);
        Long foreign = report(foreignOrganization, foreignUser, false);
        Long deleted = report(organization, user, true);
        when(identities.requireCurrentUser()).thenReturn(new CurrentUser(user, organization, role));
        mvc.perform(get("/api/v1/reports").param("sort", "id,asc"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(role == Role.USER ? 1 : 2))
                .andExpect(jsonPath("$.items[0].id").value(own));
        mvc.perform(get("/api/v1/reports/" + peer)).andExpect(status().is(role == Role.USER ? 404 : 200));
        for (Long hidden : List.of(foreign, deleted, Long.MAX_VALUE / 10000)) {
            mvc.perform(get("/api/v1/reports/" + hidden)).andExpect(status().isNotFound());
            mvc.perform(get("/api/v1/reports/" + hidden + "/image")).andExpect(status().isNotFound());
        }
        if (role == Role.USER) mvc.perform(get("/api/v1/reports/" + peer + "/image")).andExpect(status().isNotFound());
        verify(images, never()).open(anyString());
    }

    @Test void paginatesWithStableTieBreakerAndChecksBounds() throws Exception {
        Long first = report(organization, user, false);
        Long second = report(organization, user, false);
        jdbc.update("update reports set created_at = '2026-01-01T00:00:00Z' where organization_id = ?", organization);
        mvc.perform(get("/api/v1/reports").param("size", "1"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].id").value(second))
                .andExpect(jsonPath("$.totalElements").value(2)).andExpect(jsonPath("$.totalPages").value(2));
        mvc.perform(get("/api/v1/reports").param("size", "1").param("page", "1"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].id").value(first));
        mvc.perform(get("/api/v1/reports").param("page", "10"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items").isEmpty());
        for (String size : List.of("0", "101", "-1", "1.5", "2147483648")) {
            mvc.perform(get("/api/v1/reports").param("size", size)).andExpect(status().isBadRequest());
        }
        mvc.perform(get("/api/v1/reports").param("page", "2147483647").param("size", "2"))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/reports").param("sort", "userId,asc")).andExpect(status().isBadRequest());
    }

    @Test void rejectsMalformedTransportAndInvalidInputBeforeStorage() throws Exception {
        mvc.perform(upload("{\"latitude\":91,\"longitude\":18,\"snowDepthCm\":12}"))
                .andExpect(status().isBadRequest());
        mvc.perform(upload("{\"latitude\":59,\"longitude\":18,\"snowDepthCm\":12,\"userId\":1}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_REQUEST"));
        mvc.perform(upload().part(new MockPart("extra", new byte[0]))).andExpect(status().isBadRequest());
        mvc.perform(upload().part(new MockPart("image", "second.png", png))).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/reports").param("size", "1", "2")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/reports").param("unsupported", "0,0,1,1")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/reports").content("{}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_REQUEST"));
        for (String id : List.of("0", "1.5", "9007199254740992", "-1")) {
            mvc.perform(get("/api/v1/reports/" + id)).andExpect(status().isBadRequest());
        }
        verify(images, never()).store(any());
    }

    @Test void rejectsInactiveIdentityAndCleansUpAfterTransactionalRevalidationFailure() throws Exception {
        var unauthenticated = new ResponseStatusException(HttpStatus.UNAUTHORIZED) {
            @Override public org.springframework.http.HttpHeaders getHeaders() {
                var headers = new org.springframework.http.HttpHeaders();
                headers.set("WWW-Authenticate", "Bearer");
                return headers;
            }
        };
        when(identities.requireCurrentUser()).thenThrow(unauthenticated);
        mvc.perform(get("/api/v1/reports")).andExpect(status().isUnauthorized())
                .andExpect(header().string("WWW-Authenticate", "Bearer"));
        mvc.perform(upload()).andExpect(status().isUnauthorized());
        verify(images, never()).store(any());
        doReturn(new CurrentUser(user, organization, Role.USER)).doThrow(unauthenticated)
                .when(identities).requireCurrentUser();
        mvc.perform(upload()).andExpect(status().isUnauthorized());
        var deletedKey = org.mockito.ArgumentCaptor.forClass(String.class);
        verify(images).delete(deletedKey.capture());
        assertThatThrownBy(() -> images.open(deletedKey.getValue()))
                .isInstanceOfSatisfying(ImageStorageException.class,
                        error -> assertThat(error.reason()).isEqualTo(ImageStorageException.Reason.MISSING));
        assertThat(jdbc.queryForObject("select count(*) from reports where organization_id = ?", Long.class, organization)).isZero();
    }

    @Test void databaseFailureDeletesOnlyStagedImageAndCleanupFailurePreservesError() throws Exception {
        // A trusted test double supplying a nonexistent author forces the real FK/rollback path.
        when(identities.requireCurrentUser()).thenReturn(new CurrentUser(9007199254740991L, organization, Role.USER));
        doThrow(new ImageStorageException(ImageStorageException.Reason.UNAVAILABLE)).when(images).delete(anyString());
        mvc.perform(upload()).andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value("INTERNAL_ERROR"));
        verify(images).delete(anyString());
        assertThat(jdbc.queryForObject("select count(*) from reports where organization_id = ?", Long.class, organization)).isZero();
    }

    @Test void storageFailureCreatesNoRowAndMissingStoredImageIsServerFailure() throws Exception {
        doThrow(new ImageStorageException(ImageStorageException.Reason.UNAVAILABLE)).when(images).store(any());
        mvc.perform(upload()).andExpect(status().isServiceUnavailable());
        verify(images, never()).delete(anyString());
        assertThat(jdbc.queryForObject("select count(*) from reports where organization_id = ?", Long.class, organization)).isZero();
        Long id = report(organization, user, false);
        mvc.perform(get("/api/v1/reports/" + id + "/image")).andExpect(status().isInternalServerError());
    }
}
