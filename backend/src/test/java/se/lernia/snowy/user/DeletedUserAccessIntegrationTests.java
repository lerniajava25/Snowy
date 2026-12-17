package se.lernia.snowy.user;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import se.lernia.snowy.auth.AuthService;
import se.lernia.snowy.auth.LoginRequest;
import se.lernia.snowy.auth.LoginResponse;
import se.lernia.snowy.security.JwtCurrentUserConverter;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.organization.OrganizationRepository;
import se.lernia.snowy.support.LocalImageStorageTestInitializer;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@Testcontainers
@SpringBootTest(properties = {"app.jwt.secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        "app.jwt.issuer=test-issuer", "app.jwt.audience=test-audience",
        "app.frontend-url=http://localhost:5173", "management.endpoints.web.cors.allowed-origins=http://localhost:5173"})
@AutoConfigureMockMvc
@ContextConfiguration(initializers = LocalImageStorageTestInitializer.class)
class DeletedUserAccessIntegrationTests {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }

    private static final String PASSWORD = "test-only-password";
    @Autowired private MockMvc mvc;
    @Autowired private UserRepository users;
    @Autowired private OrganizationRepository organizations;
    @Autowired private AuthService auth;
    @Autowired private UserService userService;
    @Autowired private JwtDecoder decoder;
    @Autowired private JwtCurrentUserConverter identities;
    @Autowired private PasswordEncoder encoder;
    @Autowired private TransactionTemplate transactions;
    @Autowired private JdbcTemplate jdbc;

    private Organization own;
    private User admin;
    private String bearer;
    private String hash;

    @BeforeEach
    void setUp() {
        hash = encoder.encode(PASSWORD);
        own = organizations.save(new Organization("North", Instant.now()));
        admin = account(own, Role.ADMIN, true);
        bearer = login(admin);
    }

    private User account(Organization organization, Role role, boolean enabled) {
        return users.saveAndFlush(User.create(organization, UUID.randomUUID() + "@example.test",
                hash, "Sam", "Test", role, enabled, Instant.now()));
    }

    private String login(User user) {
        return "Bearer " + session(user).body().accessToken();
    }

    private LoginResponse session(User user) {
        return auth.login(new LoginRequest(user.getEmail(), PASSWORD), "127.0.0.1");
    }

    private int remaining(User user) {
        return jdbc.queryForObject("SELECT count(*) FROM auth_sessions WHERE user_id = ? AND revoked_at IS NULL",
                Integer.class, user.getId());
    }

    private void update(User target, String json) throws Exception {
        mvc.perform(patch("/api/v1/users/{id}", target.getId()).header("Authorization", bearer)
                        .contentType("application/json").content(json))
                .andExpect(status().isOk());
    }

    private void denied(LoginResponse previous) throws Exception {
        mvc.perform(get("/api/v1/users/me").header("Authorization", "Bearer " + previous.body().accessToken()))
                .andExpect(status().isUnauthorized());
        assertThrows(BadCredentialsException.class, () -> auth.refresh(previous.refreshToken(), previous.body().sessionId()));
    }

    @Test
    void roleChangesPreserveSessionsButReactivationRequiresFreshLogin() throws Exception {
        User target = account(own, Role.USER, true);
        var first = session(target);
        var second = session(target);
        update(target, "{\"role\":\"AGENT\"}");
        mvc.perform(get("/api/v1/users/me").header("Authorization", "Bearer " + first.body().accessToken()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("AGENT"));
        var rotated = auth.refresh(second.refreshToken(), second.body().sessionId());
        assertEquals(2, remaining(target));
        update(target, "{\"enabled\":false}");
        assertEquals(0, remaining(target));
        update(target, "{\"enabled\":true}");
        denied(first);
        denied(rotated);
        mvc.perform(get("/api/v1/users/me").header("Authorization", login(target))).andExpect(status().isOk());
        assertEquals(1, remaining(target));
    }

    @Test
    void passwordChangePreservesOnlyTheCallingSessionAndItsDeadline() throws Exception {
        User target = account(own, Role.USER, true);
        var current = session(target);
        var other = session(target);
        String header = "Bearer " + current.body().accessToken();
        mvc.perform(put("/api/v1/users/me/password").header("Authorization", header)
                        .contentType("application/json").content("""
                                {"currentPassword":"test-only-password","newPassword":"changed-password"}
                                """)).andExpect(status().isNoContent());
        denied(other);
        assertEquals(1, remaining(target));
        mvc.perform(get("/api/v1/users/me").header("Authorization", header)).andExpect(status().isOk());
        var rotated = auth.refresh(current.refreshToken(), current.body().sessionId());
        assertEquals(current.body().sessionExpiresAt(), rotated.body().sessionExpiresAt());
        assertEquals(1, remaining(admin));
        assertThrows(BadCredentialsException.class, () -> session(target));
    }

    @Test
    void logoutAfterBearerValidationPreventsPasswordMutation() {
        User target = account(own, Role.AGENT, true);
        var current = session(target);
        var accepted = identities.convert(decoder.decode(current.body().accessToken()));
        auth.logout(current.refreshToken(), current.body().sessionId());
        SecurityContextHolder.getContext().setAuthentication(accepted);
        try {
            var failure = assertThrows(ResponseStatusException.class, () ->
                    userService.changeOwnPassword(new ChangeOwnPasswordRequest(PASSWORD, "changed-password")));
            assertEquals(401, failure.getStatusCode().value());
            assertEquals(hash, users.findById(target.getId()).orElseThrow().getPasswordHash());
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    @Test
    void rollbackRestoresBothPasswordAndOtherSessions() {
        User target = account(own, Role.USER, true);
        var current = session(target);
        var other = session(target);
        SecurityContextHolder.getContext().setAuthentication(identities.convert(decoder.decode(current.body().accessToken())));
        try {
            transactions.executeWithoutResult(status -> {
                userService.changeOwnPassword(new ChangeOwnPasswordRequest(PASSWORD, "changed-password"));
                assertEquals(1, remaining(target));
                status.setRollbackOnly();
            });
        } finally {
            SecurityContextHolder.clearContext();
        }
        assertEquals(2, remaining(target));
        assertEquals(hash, users.findById(target.getId()).orElseThrow().getPasswordHash());
        auth.refresh(other.refreshToken(), other.body().sessionId());
    }

    @Test
    void loginAndRotationRacingDeactivationLeaveNoUsableSession() throws Exception {
        User target = account(own, Role.USER, true);
        var original = session(target);
        var start = new CyclicBarrier(3);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var login = pool.submit(() -> {
                start.await(15, TimeUnit.SECONDS);
                try {
                    return session(target);
                } catch (BadCredentialsException inactive) {
                    return null;
                }
            });
            var refresh = pool.submit(() -> {
                start.await(15, TimeUnit.SECONDS);
                try {
                    return auth.refresh(original.refreshToken(), original.body().sessionId());
                } catch (BadCredentialsException inactive) {
                    return null;
                }
            });
            start.await(15, TimeUnit.SECONDS);
            update(target, "{\"enabled\":false}");
            var loggedIn = login.get(30, TimeUnit.SECONDS);
            var rotated = refresh.get(30, TimeUnit.SECONDS);
            assertEquals(0, remaining(target));
            update(target, "{\"enabled\":true}");
            if (loggedIn != null) denied(loggedIn);
            denied(rotated == null ? original : rotated);
        }
    }

    private void softDelete(User user) throws Exception {
        mvc.perform(delete("/api/v1/users/{id}", user.getId()).header("Authorization", bearer))
                .andExpect(status().isNoContent()).andExpect(content().string(""));
    }

    @Test
    void selfDeletionIsForbiddenAndForeignAndMissingAccountsAreHidden() throws Exception {
        mvc.perform(delete("/api/v1/users/{id}", admin.getId()).header("Authorization", bearer))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
        User foreign = account(organizations.save(new Organization("Other", Instant.now())), Role.USER, true);
        for (Long id : List.of(foreign.getId(), 9007199254740991L)) {
            mvc.perform(delete("/api/v1/users/{id}", id).header("Authorization", bearer))
                    .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
        }
        assertTrue(users.findById(foreign.getId()).orElseThrow().isEnabled());
        assertTrue(users.findById(admin.getId()).orElseThrow().isEnabled());
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void deletesOnceAndKeepsHistoricalLinksWhenEmailIsReused(boolean enabled) throws Exception {
        User target = account(own, Role.USER, enabled);
        Long id = target.getId();
        Long report = jdbc.queryForObject("""
                insert into reports(organization_id,user_id,latitude,longitude,snow_depth_cm,image_key,ai_status)
                values (?,?,60,15,4,'retained.jpg','PENDING') returning id
                """, Long.class, own.getId(), id);
        Long request = jdbc.queryForObject("""
                insert into measurement_requests(organization_id,requested_by,assigned_to,assignment_type,
                    source_report_id,latitude,longitude,message,status)
                values (?,?,?,'INDIVIDUAL',?,60,15,'Test','PENDING') returning id
                """, Long.class, own.getId(), admin.getId(), id, report);
        jdbc.update("""
                insert into notifications(organization_id,user_id,measurement_request_id,title,message)
                values (?,?,?,'Test','Test')
                """, own.getId(), id, request);
        softDelete(target);
        mvc.perform(delete("/api/v1/users/{id}", id).header("Authorization", bearer))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
        User stored = users.findById(id).orElseThrow();
        assertFalse(stored.isEnabled());
        assertNotNull(stored.getDeletedAt());
        assertEquals("Borttagen", stored.getFirstName());
        assertEquals("användare", stored.getLastName());
        assertEquals("!", stored.getPasswordHash());
        assertEquals("deleted-" + id + "@deleted.invalid", stored.getEmail());
        User replacement = users.saveAndFlush(User.create(own, target.getEmail(), hash,
                "New", "User", Role.USER, true, Instant.now()));
        assertNotEquals(id, replacement.getId());
        assertEquals(1, jdbc.queryForObject("""
                select count(*) from reports r
                join measurement_requests m on m.source_report_id = r.id and m.assigned_to = r.user_id
                join notifications n on n.measurement_request_id = m.id and n.user_id = r.user_id
                where r.user_id = ? and r.image_key = 'retained.jpg' and m.id = ?
                """, Integer.class, id, request));
    }

    @Test
    void simultaneousDeletesAndPatchCannotRestoreDeletedUser() throws Exception {
        User target = account(own, Role.USER, true);
        String path = "/api/v1/users/" + target.getId();
        var start = new CyclicBarrier(3);
        Callable<Integer> remove = () -> {
            start.await(15, TimeUnit.SECONDS);
            return mvc.perform(delete(path).header("Authorization", bearer)).andReturn().getResponse().getStatus();
        };
        try (var pool = Executors.newFixedThreadPool(3)) {
            var first = pool.submit(remove);
            var second = pool.submit(remove);
            var update = pool.submit(() -> {
                start.await(15, TimeUnit.SECONDS);
                return mvc.perform(patch(path).header("Authorization", bearer)
                                .contentType("application/json").content("{\"enabled\":true}"))
                        .andReturn().getResponse().getStatus();
            });
            var statuses = List.of(first.get(30, TimeUnit.SECONDS), second.get(30, TimeUnit.SECONDS));
            assertTrue(statuses.containsAll(List.of(204, 404)), statuses.toString());
            assertTrue(List.of(200, 404).contains(update.get(30, TimeUnit.SECONDS)));
        }
        User stored = users.findById(target.getId()).orElseThrow();
        assertNotNull(stored.getDeletedAt());
        assertFalse(stored.isEnabled());
    }

    @Test
    void twoAdminsCannotDeleteEachOtherConcurrently() throws Exception {
        User other = account(own, Role.ADMIN, true);
        String otherToken = login(other);
        var start = new CyclicBarrier(2);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var first = pool.submit(() -> {
                start.await(15, TimeUnit.SECONDS);
                return mvc.perform(delete("/api/v1/users/{id}", other.getId()).header("Authorization", bearer))
                        .andReturn().getResponse().getStatus();
            });
            var second = pool.submit(() -> {
                start.await(15, TimeUnit.SECONDS);
                return mvc.perform(delete("/api/v1/users/{id}", admin.getId()).header("Authorization", otherToken))
                        .andReturn().getResponse().getStatus();
            });
            var statuses = List.of(first.get(30, TimeUnit.SECONDS), second.get(30, TimeUnit.SECONDS));
            assertTrue(statuses.contains(204), statuses.toString());
            // The losing request is rejected either at JWT authentication or under the administrator lock.
            assertTrue(statuses.contains(401) || statuses.contains(403), statuses.toString());
        }
        assertNotEquals(users.findById(admin.getId()).orElseThrow().isEnabled(),
                users.findById(other.getId()).orElseThrow().isEnabled());
    }

    @Test
    void retriesInFreshTransactionWhenConcurrentInsertWinsEmailIndex() throws Exception {
        User target = account(own, Role.USER, true);
        String candidate = "deleted-" + target.getId() + "@deleted.invalid";
        try (var pool = Executors.newSingleThreadExecutor();
             var connection = POSTGRES.createConnection("")) {
            connection.setAutoCommit(false);
            try (var insert = connection.prepareStatement("""
                    insert into users(organization_id,email,password_hash,first_name,last_name,role)
                    values (?,?,'hash','Concurrent','User','USER')
                    """)) {
                insert.setLong(1, own.getId());
                insert.setString(2, candidate);
                insert.executeUpdate();
            }
            // The uncommitted insert is invisible to the pre-check but blocks the unique index write.
            int pid = connection.unwrap(org.postgresql.PGConnection.class).getBackendPID();
            var deletion = pool.submit(() -> {
                softDelete(target);
                return true;
            });
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20);
            while (!jdbc.queryForObject("""
                    select exists(select 1 from pg_stat_activity where ? = any(pg_blocking_pids(pid)))
                    """, Boolean.class, pid)) {
                if (deletion.isDone() || System.nanoTime() >= deadline) {
                    fail("Expected the unique index write to wait for the other transaction");
                }
                Thread.sleep(25);
            }
            connection.commit();
            assertTrue(deletion.get(30, TimeUnit.SECONDS));
        }
        assertEquals("deleted-" + target.getId() + "-1@deleted.invalid",
                users.findById(target.getId()).orElseThrow().getEmail());
        assertTrue(users.findByEmailIgnoreCase(candidate).isPresent());
    }

    @Test
    void excludesDeletedAccountsBeforePaginationAndCounting() throws Exception {
        softDelete(account(own, Role.USER, true));
        User inactive = account(own, Role.USER, false);
        softDelete(account(own, Role.ADMIN, false));
        User active = account(own, Role.AGENT, true);
        account(organizations.save(new Organization("South", Instant.now())), Role.USER, false);

        assertPage("", 0, 3, admin);
        assertPage("", 1, 3, inactive);
        assertPage("", 2, 3, active);
        assertPage("&enabled=false", 0, 1, inactive);
        assertPage("&enabled=true", 0, 2, admin);
        assertPage("&enabled=true", 1, 2, active);
    }

    private void assertPage(String filter, int page, int total, User expected) throws Exception {
        mvc.perform(get("/api/v1/users?size=1&sort=id,asc&page=" + page + filter)
                        .header("Authorization", bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(expected.getId()))
                .andExpect(jsonPath("$.totalElements").value(total))
                .andExpect(jsonPath("$.totalPages").value(total));
    }

    @Test
    void getAndPatchHideDeletedAndForeignAccountsButAllowReactivation() throws Exception {
        User deleted = account(own, Role.USER, true);
        softDelete(deleted);
        User foreign = account(organizations.save(new Organization("South", Instant.now())), Role.USER, false);
        for (User hidden : new User[]{deleted, foreign}) {
            mvc.perform(get("/api/v1/users/{id}", hidden.getId()).header("Authorization", bearer))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
            mvc.perform(patch("/api/v1/users/{id}", hidden.getId()).header("Authorization", bearer)
                            .contentType("application/json").content("{\"enabled\":true}"))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
            assertFalse(users.findById(hidden.getId()).orElseThrow().isEnabled());
        }

        User inactive = account(own, Role.USER, false);
        mvc.perform(get("/api/v1/users/{id}", inactive.getId()).header("Authorization", bearer))
                .andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(false));
        mvc.perform(patch("/api/v1/users/{id}", inactive.getId()).header("Authorization", bearer)
                        .contentType("application/json").content("{\"enabled\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(true));
        assertTrue(users.findById(inactive.getId()).orElseThrow().isEnabled());
    }

    @Test
    void deletionRejectsLoginAndPreviouslyValidTokenIncludingProfileWrites() throws Exception {
        User target = account(own, Role.ADMIN, true);
        String original = target.getEmail();
        String targetBearer = login(target);
        var secondSession = session(target);
        mvc.perform(get("/api/v1/users/me").header("Authorization", targetBearer)).andExpect(status().isOk());
        long before = users.countActiveByRole(Role.ADMIN);
        softDelete(target);
        assertEquals(0, remaining(target));
        denied(secondSession);
        assertEquals(0, remaining(target));
        User deleted = users.findById(target.getId()).orElseThrow();
        assertEquals(before - 1, users.countActiveByRole(Role.ADMIN));
        assertTrue(users.existsByEmailIgnoreCase(deleted.getEmail()));
        assertTrue(users.findByEmailIgnoreCase(deleted.getEmail()).isEmpty());
        assertTrue(users.findWithOrganizationById(target.getId()).isEmpty());
        transactions.executeWithoutResult(status -> assertTrue(users.findByIdForUpdate(target.getId()).isEmpty()));

        for (String email : new String[]{original, deleted.getEmail()}) {
            mvc.perform(post("/api/v1/auth/login").header("Origin", "http://localhost:5173")
                    .header("X-Snowy-CSRF", "1").contentType("application/json")
                            .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));
        }
        mvc.perform(get("/api/v1/users/me").header("Authorization", targetBearer))
                .andExpect(status().isUnauthorized());
        mvc.perform(put("/api/v1/users/me/password").header("Authorization", targetBearer)
                        .contentType("application/json")
                        .content("{\"currentPassword\":\"test-only-password\",\"newPassword\":\"changed-password\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(multipart(HttpMethod.PUT, "/api/v1/users/me/avatar")
                        .file("image", new byte[]{1}).header("Authorization", targetBearer))
                .andExpect(status().isUnauthorized());
        User retained = users.findById(target.getId()).orElseThrow();
        assertNotNull(retained.getDeletedAt());
        assertNull(retained.getAvatarKey());
        assertEquals(deleted.getPasswordHash(), retained.getPasswordHash());
    }
}
