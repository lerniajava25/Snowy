package se.lernia.snowy.measurement;

import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.*;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;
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
class MeasurementRequestEndpointTests {
    private static final String BASE = "/api/v1/measurement-requests";
    private static final String BROADCAST = """
            {"assignmentType":"BROADCAST","latitude":59,"longitude":18,"message":"Measure here"}
            """;
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @MockitoBean CurrentUserProvider identities;
    @MockitoBean AssigneeEligibility eligibility;
    @MockitoSpyBean MeasurementRequestMapper mapper;
    Long organization, foreignOrganization, user, colleague, foreignUser;

    @BeforeEach void setup() {
        assertThat(jdbc.queryForObject("select current_database()", String.class)).isEqualTo("snowy_report_test");
        organization = organization();
        foreignOrganization = organization();
        user = user(organization);
        colleague = user(organization);
        foreignUser = user(foreignOrganization);
        identity(user, Role.AGENT);
        when(eligibility.isEligible(anyLong(), anyLong())).thenAnswer(call -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isTrue();
            return organization.equals(call.getArgument(0)) && colleague.equals(call.getArgument(1));
        });
    }

    @AfterEach void cleanup() {
        for (Long org : List.of(organization, foreignOrganization)) {
            // Only fixtures belonging to these freshly generated test organizations.
            jdbc.update("delete from measurement_requests where organization_id = ?", org);
            jdbc.update("delete from reports where organization_id = ?", org);
            jdbc.update("delete from users where organization_id = ?", org);
            jdbc.update("delete from organizations where id = ?", org);
        }
    }

    private Long organization() {
        return jdbc.queryForObject("insert into organizations (name) values ('Synthetic Stage 7B') returning id", Long.class);
    }

    private Long user(Long org) {
        return jdbc.queryForObject("""
                insert into users (organization_id, email, password_hash, first_name, last_name, role)
                values (?, ?, 'synthetic', 'Test', 'User', 'USER') returning id
                """, Long.class, org, UUID.randomUUID() + "@example.invalid");
    }

    private void identity(Long id, Role role) {
        doAnswer(call -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isTrue();
            return new CurrentUser(id, organization, role);
        }).when(identities).requireCurrentUser();
    }

    private Long request(Long org, Long creator, Long assignee, String type) {
        return jdbc.queryForObject("""
                insert into measurement_requests (organization_id, requested_by, assigned_to, assignment_type,
                    latitude, longitude, message, status) values (?, ?, ?, ?, 59, 18, 'Measure', 'PENDING') returning id
                """, Long.class, org, creator, assignee, type);
    }

    private Long broadcast() { return request(organization, user, null, "BROADCAST"); }

    private Long report(Long org, Long author) {
        return jdbc.queryForObject("""
                insert into reports (organization_id, user_id, latitude, longitude, snow_depth_cm, image_key, ai_status)
                values (?, ?, 59, 18, 1, 'synthetic/image', 'PENDING') returning id
                """, Long.class, org, author);
    }

    private String individual(Long id) {
        return BROADCAST.replace("BROADCAST", "INDIVIDUAL").replace("\"latitude\"", "\"assignedTo\":" + id + ",\"latitude\"");
    }

    @ParameterizedTest @EnumSource(Role.class)
    void creationPermissionsAndServerOwnedValues(Role role) throws Exception {
        identity(user, role);
        var result = mvc.perform(post(BASE).contentType(MediaType.APPLICATION_JSON).content(BROADCAST))
                .andExpect(status().is(role == Role.USER ? 403 : 201));
        if (role != Role.USER) {
            result.andExpect(header().string("Location", org.hamcrest.Matchers.startsWith(BASE + "/")))
                    .andExpect(jsonPath("$.organizationId").value(organization))
                    .andExpect(jsonPath("$.requestedBy").value(user))
                    .andExpect(jsonPath("$.status").value("PENDING"))
                    .andExpect(jsonPath("$.assignedTo").value(org.hamcrest.Matchers.nullValue()))
                    .andExpect(jsonPath("$.completedAt").value(org.hamcrest.Matchers.nullValue()));
        }
    }

    @Test void eligibilityAndSourceValidationUseTrustedOrganization() throws Exception {
        Long source = report(organization, colleague);
        mvc.perform(post(BASE).contentType(MediaType.APPLICATION_JSON)
                .content(individual(colleague).replace("\"latitude\"", "\"sourceReportId\":" + source + ",\"latitude\"")))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.assignedTo").value(colleague))
                .andExpect(jsonPath("$.sourceReportId").value(source));
        verify(eligibility).isEligible(organization, colleague);
        for (Long invalid : List.of(foreignUser, 9007199254740991L)) {
            mvc.perform(post(BASE).contentType(MediaType.APPLICATION_JSON).content(individual(invalid)))
                    .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("RECIPIENT_NOT_ELIGIBLE"));
        }
        doReturn(false).when(eligibility).isEligible(organization, colleague);
        mvc.perform(post(BASE).contentType(MediaType.APPLICATION_JSON).content(individual(colleague)))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("RECIPIENT_NOT_ELIGIBLE"));
        Long foreign = report(foreignOrganization, foreignUser);
        jdbc.update("update reports set deleted_at = now() where id = ?", source);
        for (Long hidden : List.of(source, foreign, 9007199254740991L)) {
            mvc.perform(post(BASE).contentType(MediaType.APPLICATION_JSON)
                    .content(BROADCAST.replace("\"latitude\"", "\"sourceReportId\":" + hidden + ",\"latitude\"")))
                    .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
        }
        assertThat(jdbc.queryForObject("select count(*) from measurement_requests where organization_id = ?",
                Long.class, organization)).isEqualTo(1);
    }

    @ParameterizedTest @EnumSource(Role.class)
    void visibilityCountsAndActionAuthorization(Role role) throws Exception {
        Long own = request(organization, colleague, user, "INDIVIDUAL");
        Long hidden = request(organization, colleague, colleague, "INDIVIDUAL");
        Long available = broadcast();
        Long foreign = request(foreignOrganization, foreignUser, null, "BROADCAST");
        identity(user, role);
        mvc.perform(get(BASE).param("size", "1").param("sort", "id,asc"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.totalElements").value(role == Role.USER ? 2 : 3))
                .andExpect(jsonPath("$.items[0].id").value(own));
        mvc.perform(get(BASE + "/" + hidden)).andExpect(status().is(role == Role.USER ? 404 : 200));
        mvc.perform(get(BASE + "/" + available)).andExpect(status().isOk());
        mvc.perform(post(BASE + "/" + hidden + "/accept")).andExpect(status().is(role == Role.USER ? 404 : 403));
        mvc.perform(post(BASE + "/" + own + "/cancel")).andExpect(status().is(role == Role.ADMIN ? 200 : 403));
        for (String action : List.of("/accept", "/cancel")) {
            mvc.perform(post(BASE + "/" + foreign + action)).andExpect(status().isNotFound());
        }
        mvc.perform(get(BASE + "/" + foreign)).andExpect(status().isNotFound());
    }

    @Test void individualAcceptanceAndCreatorCancellationAfterRoleDowngrade() throws Exception {
        Long id = request(organization, user, colleague, "INDIVIDUAL");
        identity(colleague, Role.USER);
        mvc.perform(post(BASE + "/" + id + "/accept")).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("IN_PROGRESS"));
        mvc.perform(post(BASE + "/" + id + "/accept")).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INVALID_STATE_TRANSITION"));
        identity(user, Role.USER);
        mvc.perform(get(BASE + "/" + id)).andExpect(status().isNotFound());
        mvc.perform(post(BASE + "/" + id + "/cancel")).andExpect(status().isOk())
                .andExpect(jsonPath("$.assignedTo").value(colleague))
                .andExpect(jsonPath("$.status").value("CANCELLED"))
                .andExpect(jsonPath("$.resultReportId").value(org.hamcrest.Matchers.nullValue()));
        mvc.perform(post(BASE + "/" + id + "/cancel")).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INVALID_STATE_TRANSITION"));
        mvc.perform(get(BASE + "/" + id)).andExpect(status().isNotFound());
    }

    @Test void terminalStatesRejectTransitionsAndPreserveHistory() throws Exception {
        Long source = report(organization, user), result = report(organization, colleague);
        Long id = request(organization, user, colleague, "INDIVIDUAL");
        jdbc.update("update measurement_requests set status = 'COMPLETED', source_report_id = ?, "
                + "result_report_id = ?, completed_at = now() where id = ?", source, result, id);
        identity(colleague, Role.ADMIN);
        for (String action : List.of("/accept", "/cancel")) {
            mvc.perform(post(BASE + "/" + id + action)).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.code").value("INVALID_STATE_TRANSITION"));
        }
        jdbc.update("update reports set deleted_at = now() where id in (?, ?)", source, result);
        mvc.perform(get(BASE + "/" + id)).andExpect(status().isOk())
                .andExpect(jsonPath("$.sourceReportId").value(source)).andExpect(jsonPath("$.resultReportId").value(result));
        Long cancelled = broadcast();
        mvc.perform(post(BASE + "/" + cancelled + "/cancel")).andExpect(status().isOk());
        mvc.perform(post(BASE + "/" + cancelled + "/accept")).andExpect(status().isConflict());
    }

    @Test void strictJsonAndDtoValidationRejectInvalidDocuments() throws Exception {
        for (String body : List.of("{}", BROADCAST + "{}",
                BROADCAST.replace("\"message\":", "\"message\":\"duplicate\",\"message\":"),
                BROADCAST.replace("\"latitude\"", "\"organizationId\":1,\"latitude\""),
                BROADCAST.replace("\"BROADCAST\"", "0"),
                BROADCAST.replace("59", "\"59\""), BROADCAST.replace("59", "91"),
                BROADCAST.replace("59", "1e999"), BROADCAST.replace("\"Measure here\"", "12"),
                BROADCAST.replace("Measure here", " "), BROADCAST.replace("Measure here", "x".repeat(1001)),
                BROADCAST.replace("BROADCAST", "INDIVIDUAL"),
                BROADCAST.replace("\"latitude\"", "\"assignedTo\":1,\"latitude\""),
                individual(colleague).replace(colleague.toString(), "1.5"),
                individual(9007199254740992L))) {
            mvc.perform(post(BASE).contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest()).andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON));
        }
        mvc.perform(post(BASE).contentType(MediaType.TEXT_PLAIN).content(BROADCAST)).andExpect(status().isUnsupportedMediaType());
        verifyNoInteractions(eligibility);
    }

    @Test void queryBodyAndPathValidationAndPagination() throws Exception {
        Long id = broadcast();
        for (String path : List.of(BASE, BASE + "/" + id)) {
            mvc.perform(get(path).content("{}")).andExpect(status().isBadRequest());
            mvc.perform(get(path).param("unknown", "1")).andExpect(status().isBadRequest());
        }
        for (String action : List.of("/accept", "/cancel")) {
            mvc.perform(post(BASE + "/" + id + action).content("{}")).andExpect(status().isBadRequest());
            mvc.perform(post(BASE + "/" + id + action).param("assignedTo", user.toString())).andExpect(status().isBadRequest());
        }
        for (String invalid : List.of("0", "-1", "1.5", "9007199254740992")) {
            mvc.perform(get(BASE + "/" + invalid)).andExpect(status().isBadRequest());
        }
        for (String[] pair : new String[][]{{"page", "-1"}, {"page", "2147483648"}, {"size", "0"},
                {"size", "101"}, {"sort", "message,asc"}, {"status", "pending"}, {"assignmentType", "unknown"}}) {
            mvc.perform(get(BASE).param(pair[0], pair[1])).andExpect(status().isBadRequest());
        }
        mvc.perform(get(BASE).param("page", "2147483647").param("size", "2")).andExpect(status().isBadRequest());
        mvc.perform(get(BASE).param("page", "0", "1")).andExpect(status().isBadRequest());
        mvc.perform(get(BASE).param("page", "1").param("size", "1")).andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(0)).andExpect(jsonPath("$.totalElements").value(1));
        mvc.perform(get(BASE).param("status", "IN_PROGRESS").param("assignmentType", "BROADCAST"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(0))
                .andExpect(jsonPath("$.totalPages").value(0));
        mvc.perform(get(BASE)).andExpect(status().isOk()).andExpect(jsonPath("$.page").value(0))
                .andExpect(jsonPath("$.size").value(20));
    }

    @Test void inactiveIdentityFailsAllOperationsWithoutChanges() throws Exception {
        Long id = broadcast();
        doThrow(new ResponseStatusException(HttpStatus.UNAUTHORIZED)).when(identities).requireCurrentUser();
        mvc.perform(post(BASE).contentType(MediaType.APPLICATION_JSON).content(BROADCAST)).andExpect(status().isUnauthorized())
                .andExpect(header().string("WWW-Authenticate", "Bearer"));
        mvc.perform(get(BASE)).andExpect(status().isUnauthorized()).andExpect(header().string("WWW-Authenticate", "Bearer"));
        mvc.perform(get(BASE + "/" + id)).andExpect(status().isUnauthorized()).andExpect(header().string("WWW-Authenticate", "Bearer"));
        mvc.perform(post(BASE + "/" + id + "/accept")).andExpect(status().isUnauthorized()).andExpect(header().string("WWW-Authenticate", "Bearer"));
        mvc.perform(post(BASE + "/" + id + "/cancel")).andExpect(status().isUnauthorized()).andExpect(header().string("WWW-Authenticate", "Bearer"));
        assertThat(jdbc.queryForObject("select status from measurement_requests where id = ?", String.class, id)).isEqualTo("PENDING");
    }

    @Test void mappingFailureAfterFlushRollsBackCreationAndBothTransitions() throws Exception {
        Long id = broadcast();
        doThrow(new IllegalStateException("synthetic mapping failure")).when(mapper).toResponse(any());
        mvc.perform(post(BASE).contentType(MediaType.APPLICATION_JSON).content(BROADCAST)).andExpect(status().isInternalServerError());
        for (String action : List.of("/accept", "/cancel")) {
            mvc.perform(post(BASE + "/" + id + action)).andExpect(status().isInternalServerError());
            assertThat(jdbc.queryForObject("select status from measurement_requests where id = ?", String.class, id)).isEqualTo("PENDING");
            assertThat(jdbc.queryForObject("select assigned_to from measurement_requests where id = ?", Long.class, id)).isNull();
        }
        assertThat(jdbc.queryForObject("select count(*) from measurement_requests where organization_id = ?", Long.class, organization)).isEqualTo(1);
    }

    @Test void concurrentBroadcastAcceptanceHasExactlyOneWinnerAndHidesWinnerFromLosers() throws Exception {
        Long id = broadcast();
        List<Long> claimants = new ArrayList<>(List.of(user, colleague));
        for (int i = 0; i < 4; i++) claimants.add(user(organization));
        ThreadLocal<CurrentUser> caller = new ThreadLocal<>();
        doAnswer(call -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isTrue();
            return caller.get();
        }).when(identities).requireCurrentUser();
        var ready = new CountDownLatch(claimants.size());
        var start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(claimants.size())) {
            List<Future<Integer>> attempts = new ArrayList<>();
            for (Long claimant : claimants) attempts.add(pool.submit(() -> {
                caller.set(new CurrentUser(claimant, organization, Role.USER));
                try {
                    ready.countDown();
                    assertThat(start.await(10, TimeUnit.SECONDS)).isTrue();
                    var response = mvc.perform(post(BASE + "/" + id + "/accept")).andReturn().getResponse();
                    if (response.getStatus() == 409) {
                        assertThat(response.getContentAsString()).contains("INVALID_STATE_TRANSITION").doesNotContain("assignedTo");
                        mvc.perform(get(BASE + "/" + id)).andExpect(status().isNotFound());
                    }
                    return response.getStatus();
                } finally { caller.remove(); }
            }));
            assertThat(ready.await(10, TimeUnit.SECONDS)).isTrue();
            start.countDown();
            List<Integer> statuses = new ArrayList<>();
            for (var attempt : attempts) statuses.add(attempt.get(20, TimeUnit.SECONDS));
            assertThat(statuses).containsOnly(200, 409);
            assertThat(statuses.stream().filter(s -> s == 200).count()).isEqualTo(1);
        }
        assertThat(jdbc.queryForObject("select status from measurement_requests where id = ?", String.class, id)).isEqualTo("IN_PROGRESS");
        assertThat(jdbc.queryForObject("select assigned_to from measurement_requests where id = ?", Long.class, id)).isIn(claimants);
    }

    @Test void concurrentAcceptanceAndCancellationSerializeAndDoubleCancellationConflicts() throws Exception {
        Long id = broadcast();
        var start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var accept = pool.submit(() -> { start.await(); return mvc.perform(post(BASE + "/" + id + "/accept")).andReturn().getResponse().getStatus(); });
            var cancel = pool.submit(() -> { start.await(); return mvc.perform(post(BASE + "/" + id + "/cancel")).andReturn().getResponse().getStatus(); });
            start.countDown();
            assertThat(accept.get(10, TimeUnit.SECONDS)).isIn(200, 409);
            assertThat(cancel.get(10, TimeUnit.SECONDS)).isEqualTo(200);
        }
        assertThat(jdbc.queryForObject("select status from measurement_requests where id = ?", String.class, id)).isEqualTo("CANCELLED");
        Long second = broadcast();
        var gate = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Callable<Integer> attempt = () -> { gate.await(); return mvc.perform(post(BASE + "/" + second + "/cancel")).andReturn().getResponse().getStatus(); };
            var a = pool.submit(attempt);
            var b = pool.submit(attempt);
            gate.countDown();
            assertThat(List.of(a.get(10, TimeUnit.SECONDS), b.get(10, TimeUnit.SECONDS))).containsExactlyInAnyOrder(200, 409);
        }
    }
}
