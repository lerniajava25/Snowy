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
    @MockitoBean ReportAnalysisScheduler scheduler;
    @Autowired ReportAnalysisPersistence analysis;
    @Autowired ReportService reportService;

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
        var updated = jdbc.queryForObject("select updated_at from reports where id = ?", java.sql.Timestamp.class, id);
        AnalysisWork work = analysis.claim(id, organization, 3).orElseThrow();
        assertThat(analysis.fail(work)).isTrue();
        reportService.retryAnalysis(id, new se.lernia.snowy.report.dto.RetryAnalysisRequest(5L));
        assertThat(analysis.complete(analysis.claim(id, organization, 6).orElseThrow(),
                new se.lernia.snowy.ai.ImageAnalysisResult(SurfaceType.ICE, null, null))).isTrue();
        assertThat(jdbc.queryForObject("select edited_at from reports where id = ?", java.sql.Timestamp.class, id)).isEqualTo(edited);
        assertThat(jdbc.queryForObject("select updated_at from reports where id = ?", java.sql.Timestamp.class, id)).isAfter(updated);
        mvc.perform(put(path + "/surface-confirmation").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":8,\"surfaceType\":\"SLUSH\"}"))
                .andExpect(status().isOk());
        assertThat(jdbc.queryForObject("select edited_at from reports where id = ?", java.sql.Timestamp.class, id)).isAfter(edited);
    }

    @Test void simultaneousRetriesAcceptExactlyOneVersion() throws Exception {
        Long id = report(organization, user, false);
        jdbc.update("update reports set ai_status = 'FAILED' where id = ?", id);
        var start = new java.util.concurrent.CountDownLatch(1);
        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            java.util.concurrent.Callable<Boolean> attempt = () -> {
                start.await();
                try {
                    reportService.retryAnalysis(id, new se.lernia.snowy.report.dto.RetryAnalysisRequest(0L));
                    return true;
                } catch (jakarta.persistence.OptimisticLockException
                        | org.springframework.dao.OptimisticLockingFailureException expected) {
                    return false;
                }
            };
            var first = pool.submit(attempt);
            var second = pool.submit(attempt);
            start.countDown();
            assertThat(List.of(first.get(10, java.util.concurrent.TimeUnit.SECONDS),
                    second.get(10, java.util.concurrent.TimeUnit.SECONDS))).containsExactlyInAnyOrder(true, false);
        }
        verify(scheduler, times(1)).schedule(id, organization, 1);
        assertThat(jdbc.queryForObject("select version from reports where id = ?", Long.class, id)).isEqualTo(1);
    }

    @ParameterizedTest @EnumSource(Role.class)
    void analysisVisibilityAndRetryPermissions(Role role) throws Exception {
        Long own = report(organization, user, false);
        Long other = report(organization, colleague, false);
        Long foreign = report(foreignOrganization, foreignUser, false);
        Long deleted = report(organization, user, true);
        jdbc.update("update reports set ai_status = 'FAILED' where organization_id = ?", organization);
        when(identities.requireCurrentUser()).thenReturn(new CurrentUser(user, organization, role));
        mvc.perform(get("/api/v1/reports/" + own + "/analysis"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.aiStatus").value("FAILED"))
                .andExpect(jsonPath("$.reportId").value(own)).andExpect(jsonPath("$.version").value(0))
                .andExpect(jsonPath("$.aiSurfaceType").value(org.hamcrest.Matchers.nullValue()));
        mvc.perform(get("/api/v1/reports/" + other + "/analysis"))
                .andExpect(status().is(role == Role.USER ? 404 : 200));
        mvc.perform(post("/api/v1/reports/" + other + "/analysis")
                .contentType(MediaType.APPLICATION_JSON).content("{\"version\":0}"))
                .andExpect(status().is(role == Role.ADMIN ? 202 : role == Role.USER ? 404 : 403));
        for (Long hidden : List.of(foreign, deleted)) {
            mvc.perform(get("/api/v1/reports/" + hidden + "/analysis")).andExpect(status().isNotFound());
            mvc.perform(post("/api/v1/reports/" + hidden + "/analysis")
                    .contentType(MediaType.APPLICATION_JSON).content("{\"version\":0}"))
                    .andExpect(status().isNotFound());
        }
        mvc.perform(post("/api/v1/reports/" + own + "/analysis")
                .contentType(MediaType.APPLICATION_JSON).content("{\"version\":0}"))
                .andExpect(status().isAccepted()).andExpect(jsonPath("$.version").value(1));
    }

    @Test void retryPreservesConfirmationAndChecksVersionAndState() throws Exception {
        Long id = report(organization, user, false);
        jdbc.update("update reports set ai_status = 'FAILED', surface_type = 'ICE', confirmed_at = now(), "
                + "ai_surface_type = 'LOOSE_SNOW', ai_analysis = 'old', ai_model = 'old', ai_analyzed_at = now() where id = ?", id);
        var confirmed = jdbc.queryForObject("select confirmed_at from reports where id = ?", java.sql.Timestamp.class, id);
        doAnswer(call -> {
            // Independent connection proves the callback sees committed state.
            try (var connection = jdbc.getDataSource().getConnection();
                    var statement = connection.prepareStatement("select version from reports where id = ?")) {
                statement.setLong(1, id);
                try (var rows = statement.executeQuery()) {
                    assertThat(rows.next()).isTrue();
                    assertThat(rows.getLong(1)).isEqualTo(1);
                }
            }
            throw new IllegalStateException("synthetic dispatch rejection");
        }).when(scheduler).schedule(id, organization, 1);
        mvc.perform(post("/api/v1/reports/" + id + "/analysis").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0}"))
                .andExpect(status().isAccepted()).andExpect(jsonPath("$.aiStatus").value("PENDING"))
                .andExpect(jsonPath("$.aiAnalysis").value(org.hamcrest.Matchers.nullValue()));
        assertThat(jdbc.queryForObject("select confirmed_at from reports where id = ?", java.sql.Timestamp.class, id))
                .isEqualTo(confirmed);
        mvc.perform(post("/api/v1/reports/" + id + "/analysis").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("REPORT_VERSION_CONFLICT"));
        for (String state : List.of("PENDING", "PROCESSING", "COMPLETED")) {
            jdbc.update("update reports set ai_status = ?, ai_surface_type = 'ICE', ai_analyzed_at = now() where id = ?", state, id);
            mvc.perform(post("/api/v1/reports/" + id + "/analysis").contentType(MediaType.APPLICATION_JSON)
                    .content("{\"version\":1}"))
                    .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("INVALID_STATE_TRANSITION"));
        }
        verify(scheduler, times(1)).schedule(id, organization, 1);
    }

    @Test void analysisTransportAndInactiveIdentityAreRejected() throws Exception {
        Long id = report(organization, user, false);
        String path = "/api/v1/reports/" + id + "/analysis";
        for (String body : List.of("{}", "{\"version\":-1}", "{\"version\":0.5}",
                "{\"version\":9007199254740992}", "{\"version\":0,\"organizationId\":1}")) {
            mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isBadRequest());
        }
        mvc.perform(get(path).content("{}")).andExpect(status().isBadRequest());
        mvc.perform(get(path).param("version", "0")).andExpect(status().isBadRequest());
        mvc.perform(post(path).param("version", "0").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0}")).andExpect(status().isBadRequest());
        when(identities.requireCurrentUser()).thenThrow(new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        mvc.perform(get(path)).andExpect(status().isUnauthorized());
        mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content("{\"version\":0}"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(scheduler);
    }

    @Test void conditionalPersistencePreservesHumansAndRejectsDuplicateForeignAndDeletedWork() {
        Long id = report(organization, user, false);
        jdbc.update("update reports set surface_type = 'ICE', confirmed_at = now() where id = ?", id);
        var confirmed = jdbc.queryForObject("select confirmed_at from reports where id = ?", java.sql.Timestamp.class, id);
        assertThat(analysis.claim(id, foreignOrganization, 0)).isEmpty();
        AnalysisWork work = analysis.claim(id, organization, 0).orElseThrow();
        assertThat(work.processingVersion()).isEqualTo(1);
        assertThat(work.imageKey()).isEqualTo("synthetic/unavailable.png");
        assertThat(analysis.claim(id, organization, 0)).isEmpty();
        var result = new se.lernia.snowy.ai.ImageAnalysisResult(SurfaceType.UNKNOWN, null, null);
        assertThat(analysis.complete(new AnalysisWork(id, foreignOrganization, 1, work.imageKey()), result)).isFalse();
        assertThat(analysis.complete(work, result)).isTrue();
        assertThat(analysis.fail(work)).isFalse();
        assertThat(analysis.complete(work, result)).isFalse();
        var row = jdbc.queryForMap("select * from reports where id = ?", id);
        assertThat(row.get("version")).isEqualTo(2L);
        assertThat(row.get("ai_status")).isEqualTo("COMPLETED");
        assertThat(row.get("ai_analyzed_at")).isNotNull();
        assertThat(row.get("surface_type")).isEqualTo("ICE");
        assertThat(row.get("confirmed_at")).isEqualTo(confirmed);
        Long deleted = report(organization, user, true);
        assertThat(analysis.claim(deleted, organization, 0)).isEmpty();
        Long failure = report(organization, user, false);
        assertThat(analysis.fail(analysis.claim(failure, organization, 0).orElseThrow())).isTrue();
        assertThat(jdbc.queryForObject("select ai_status from reports where id = ?", String.class, failure)).isEqualTo("FAILED");
        assertThatThrownBy(() -> new se.lernia.snowy.ai.ImageAnalysisResult(null, null, null)).isInstanceOf(NullPointerException.class);
        assertThatThrownBy(() -> new se.lernia.snowy.ai.ImageAnalysisResult(SurfaceType.ICE, null, "x".repeat(101)))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test void editsReplacementAndDeletionRejectOldResultsWithoutTouchingNewState() throws Exception {
        Long id = report(organization, user, false);
        AnalysisWork work = analysis.claim(id, organization, 0).orElseThrow();
        mvc.perform(put("/api/v1/reports/" + id + "/surface-confirmation").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":1,\"surfaceType\":\"ICE\"}")).andExpect(status().isOk());
        var before = jdbc.queryForMap("select * from reports where id = ?", id);
        assertThat(analysis.fail(work)).isFalse();
        assertThat(analysis.complete(work, new se.lernia.snowy.ai.ImageAnalysisResult(SurfaceType.LOOSE_SNOW, "old", null))).isFalse();
        assertThat(jdbc.queryForMap("select * from reports where id = ?", id)).isEqualTo(before);
        mvc.perform(replacement(id, "2", png)).andExpect(status().isOk()).andExpect(jsonPath("$.aiStatus").value("PENDING"));
        verify(scheduler).schedule(id, organization, 3);
        AnalysisWork replacement = analysis.claim(id, organization, 3).orElseThrow();
        assertThat(analysis.fail(work)).isFalse();
        when(identities.requireCurrentUser()).thenReturn(new CurrentUser(user, organization, Role.ADMIN));
        mvc.perform(delete("/api/v1/reports/" + id).param("version", "4")).andExpect(status().isNoContent());
        before = jdbc.queryForMap("select * from reports where id = ?", id);
        assertThat(analysis.fail(replacement)).isFalse();
        assertThat(jdbc.queryForMap("select * from reports where id = ?", id)).isEqualTo(before);
    }

    @Test void simultaneousClaimsHaveExactlyOneWinner() throws Exception {
        Long id = report(organization, user, false);
        var start = new java.util.concurrent.CountDownLatch(1);
        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            java.util.concurrent.Callable<Boolean> attempt = () -> {
                start.await();
                return analysis.claim(id, organization, 0).isPresent();
            };
            var first = pool.submit(attempt);
            var second = pool.submit(attempt);
            start.countDown();
            assertThat(List.of(first.get(10, java.util.concurrent.TimeUnit.SECONDS),
                    second.get(10, java.util.concurrent.TimeUnit.SECONDS))).containsExactlyInAnyOrder(true, false);
        }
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

    @Test void correctionPreservesAnalysisAndConfirmationAndRejectsStaleVersion() throws Exception {
        Long id = report(organization, user, false);
        jdbc.update("update reports set ai_status = 'COMPLETED', ai_surface_type = 'ICE', ai_analyzed_at = now(), "
                + "surface_type = 'UNKNOWN', confirmed_at = now() where id = ?", id);
        mvc.perform(patch("/api/v1/reports/" + id).contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0,\"latitude\":60,\"snowDepthCm\":20}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1))
                .andExpect(jsonPath("$.aiStatus").value("COMPLETED"))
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

    @Test void replacementCommitsNewImageAndInvalidatesAllResults() throws Exception {
        mvc.perform(upload()).andExpect(status().isCreated());
        Long id = jdbc.queryForObject("select id from reports where organization_id = ?", Long.class, organization);
        verify(scheduler).schedule(id, organization, 0);
        String old = jdbc.queryForObject("select image_key from reports where id = ?", String.class, id);
        jdbc.update("update reports set ai_status = 'COMPLETED', ai_surface_type = 'ICE', ai_analysis = 'old', "
                + "ai_model = 'old', ai_analyzed_at = now(), surface_type = 'UNKNOWN', confirmed_at = now() where id = ?", id);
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
                .andExpect(jsonPath("$.aiStatus").value("PENDING"))
                .andExpect(jsonPath("$.editedAt").isString())
                .andExpect(jsonPath("$.aiSurfaceType").isEmpty()).andExpect(jsonPath("$.aiAnalysis").isEmpty())
                .andExpect(jsonPath("$.aiModel").isEmpty()).andExpect(jsonPath("$.aiAnalyzedAt").isEmpty())
                .andExpect(jsonPath("$.surfaceType").isEmpty()).andExpect(jsonPath("$.confirmedAt").isEmpty());
        verify(images).delete(old);
    }

    @ParameterizedTest @EnumSource(Role.class)
    void createsCommittedPendingReportAndRetrievesPrivateImage(Role role) throws Exception {
        List<Boolean> transactions = new ArrayList<>();
        when(identities.requireCurrentUser()).thenAnswer(call -> {
            transactions.add(TransactionSynchronizationManager.isActualTransactionActive());
            return new CurrentUser(user, organization, role);
        });
        var result = mvc.perform(upload()).andExpect(status().isCreated())
                .andExpect(jsonPath("$.editedAt").value(org.hamcrest.Matchers.nullValue()))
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
