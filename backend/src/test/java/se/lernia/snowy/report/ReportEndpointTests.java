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
import se.lernia.snowy.user.Role;
import se.lernia.snowy.support.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc(addFilters = false)
@IsolatedPostgresTest
@ContextConfiguration(initializers = LocalImageStorageTestInitializer.class)
class ReportEndpointTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @MockitoBean CurrentUserProvider identities;
    @MockitoSpyBean ImageStorageService images;

    @Test void editedAtTracksOnlyManualContentChanges() throws Exception {
        Long id = report(organization, user, false);
        String path = "/api/v1/reports/" + id;
        mvc.perform(put(path + "/surface-confirmation").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0,\"surfaceType\":\"ICE\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.editedAt").value(org.hamcrest.Matchers.nullValue()));
        mvc.perform(patch(path).contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":1,\"snowDepthCm\":12.34}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.editedAt").value(org.hamcrest.Matchers.nullValue()));
        mvc.perform(patch(path).contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":2,\"description\":\"Correction\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.editedAt").isString());
        var edited = jdbc.queryForObject("select edited_at from reports where id = ?", java.sql.Timestamp.class, id);
        mvc.perform(put(path + "/surface-confirmation").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":3,\"surfaceType\":\"SLUSH\"}"))
                .andExpect(status().isOk());
        assertThat(jdbc.queryForObject("select edited_at from reports where id = ?", java.sql.Timestamp.class, id)).isAfter(edited);
    }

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
                insert into reports (organization_id, user_id, latitude, longitude, snow_depth_cm, image_key, deleted_at)
                values (?, ?, 59, 18, 12.34, 'synthetic/unavailable.png', ?) returning id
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
    void mutationsEnforceOwnershipAndAdminOnlyDeletion(Role role) throws Exception {
        Long own = report(organization, user, false);
        Long other = report(organization, colleague, false);
        Long foreign = report(foreignOrganization, foreignUser, false);
        when(identities.requireCurrentUser()).thenReturn(new CurrentUser(user, organization, role));
        mvc.perform(patch("/api/v1/reports/" + own).contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0,\"description\":null}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1));
        mvc.perform(put("/api/v1/reports/" + own + "/surface-confirmation").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":1,\"surfaceType\":\"UNKNOWN\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(2));
        mvc.perform(patch("/api/v1/reports/" + other).contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0,\"description\":\"correction\"}"))
                .andExpect(status().is(role == Role.ADMIN ? 200 : role == Role.USER ? 404 : 403));
        mvc.perform(put("/api/v1/reports/" + other + "/surface-confirmation").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0,\"surfaceType\":\"ICE\"}"))
                .andExpect(status().is(role == Role.USER ? 404 : 403));
        mvc.perform(patch("/api/v1/reports/" + foreign).contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0,\"description\":null}")).andExpect(status().isNotFound());
        mvc.perform(replacement(other, role == Role.ADMIN ? "1" : "0", png))
                .andExpect(status().is(role == Role.ADMIN ? 200 : role == Role.USER ? 404 : 403));
        mvc.perform(replacement(foreign, "0", png)).andExpect(status().isNotFound());
        mvc.perform(put("/api/v1/reports/" + own + "/surface-confirmation").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":1,\"surfaceType\":\"ICE\"}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("REPORT_VERSION_CONFLICT"));
        if (role == Role.ADMIN) {
            mvc.perform(delete("/api/v1/reports/" + own).param("version", "1"))
                    .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("REPORT_VERSION_CONFLICT"));
            mvc.perform(delete("/api/v1/reports/" + foreign).param("version", "0")).andExpect(status().isNotFound());
        }
        mvc.perform(delete("/api/v1/reports/" + own).param("version", "2"))
                .andExpect(status().is(role == Role.ADMIN ? 204 : 403));
        if (role == Role.ADMIN) {
            mvc.perform(delete("/api/v1/reports/" + own).param("version", "3")).andExpect(status().isNotFound());
            mvc.perform(get("/api/v1/reports/" + own)).andExpect(status().isNotFound());
            assertThat(jdbc.queryForObject("select image_key from reports where id = ?", String.class, own))
                    .isEqualTo("synthetic/unavailable.png");
        }
    }

    @Test void correctionPreservesConfirmationAndRejectsStaleVersion() throws Exception {
        Long id = report(organization, user, false);
        jdbc.update("update reports set surface_type = 'UNKNOWN', confirmed_at = now() where id = ?", id);
        mvc.perform(patch("/api/v1/reports/" + id).contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0,\"latitude\":60,\"snowDepthCm\":20}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1))
                .andExpect(jsonPath("$.surfaceType").value("UNKNOWN"));
        mvc.perform(patch("/api/v1/reports/" + id).contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0,\"description\":null}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("REPORT_VERSION_CONFLICT"));
        for (String body : new String[] {"{}", "{\"version\":1}", "{\"version\":1,\"latitude\":null}"}) {
            mvc.perform(patch("/api/v1/reports/" + id).contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(delete("/api/v1/reports/" + id).param("version", "-1")).andExpect(status().isBadRequest());
        mvc.perform(put("/api/v1/reports/" + id + "/surface-confirmation").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":1,\"surfaceType\":null}")).andExpect(status().isBadRequest());
    }

    private MockMultipartHttpServletRequestBuilder replacement(Long id, String expected, byte[] bytes) {
        MockPart version = new MockPart("version", expected.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        version.getHeaders().setContentType(MediaType.TEXT_PLAIN);
        MockPart image = new MockPart("image", "snow.png", bytes);
        image.getHeaders().setContentType(MediaType.IMAGE_PNG);
        return multipart(org.springframework.http.HttpMethod.PUT, "/api/v1/reports/" + id + "/image").part(version, image);
    }

    @Test void replacementRejectsInvalidInputAndStaleVersionWithoutChangingReport() throws Exception {
        Long id = report(organization, user, false);
        mvc.perform(replacement(id, "-1", png)).andExpect(status().isBadRequest());
        mvc.perform(replacement(id, "0", new byte[] {1, 2, 3})).andExpect(status().isBadRequest());
        mvc.perform(replacement(id, "1", png)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("REPORT_VERSION_CONFLICT"));
        assertThat(jdbc.queryForObject("select version from reports where id = ?", Long.class, id)).isZero();
        verify(images, never()).store(any());
    }

    @Test void replacementCommitsNewImageAndClearsConfirmation() throws Exception {
        mvc.perform(upload()).andExpect(status().isCreated());
        Long id = jdbc.queryForObject("select id from reports where organization_id = ?", Long.class, organization);
        String old = jdbc.queryForObject("select image_key from reports where id = ?", String.class, id);
        jdbc.update("update reports set surface_type = 'UNKNOWN', confirmed_at = now() where id = ?", id);
        MockPart version = new MockPart("version", "0".getBytes());
        version.getHeaders().setContentType(MediaType.TEXT_PLAIN);
        MockPart image = new MockPart("image", "snow.png", png);
        image.getHeaders().setContentType(MediaType.IMAGE_PNG);
        doAnswer(call -> {
            assertThat(jdbc.queryForObject("select image_key from reports where id = ?", String.class, id)).isNotEqualTo(old);
            return call.callRealMethod();
        }).when(images).delete(old);
        mvc.perform(multipart(org.springframework.http.HttpMethod.PUT, "/api/v1/reports/" + id + "/image").part(version, image))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1))
                .andExpect(jsonPath("$.editedAt").isString())
                .andExpect(jsonPath("$.surfaceType").isEmpty()).andExpect(jsonPath("$.confirmedAt").isEmpty());
        verify(images).delete(old);
    }

    @ParameterizedTest @EnumSource(Role.class)
    void createsCommittedReportAndRetrievesPrivateImage(Role role) throws Exception {
        List<Boolean> transactions = new ArrayList<>();
        when(identities.requireCurrentUser()).thenAnswer(call -> {
            transactions.add(TransactionSynchronizationManager.isActualTransactionActive());
            return new CurrentUser(user, organization, role);
        });
        var result = mvc.perform(upload()).andExpect(status().isCreated())
                .andExpect(jsonPath("$.editedAt").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.userId").value(user)).andExpect(jsonPath("$.organizationId").value(organization))
                .andExpect(jsonPath("$.version").value(0))
                .andExpect(jsonPath("$.surfaceType").isEmpty())
                .andReturn();
        assertThat(transactions).containsExactly(false, true);
        String location = result.getResponse().getHeader("Location");
        Long id = jdbc.queryForObject("select id from reports where organization_id = ?", Long.class, organization);
        assertThat(location).isEqualTo("/api/v1/reports/" + id);
        assertThat(result.getResponse().getContentAsString()).doesNotContain("imageKey", "aiStatus");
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
