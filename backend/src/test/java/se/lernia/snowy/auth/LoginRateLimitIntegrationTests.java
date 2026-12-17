package se.lernia.snowy.auth;

import com.jayway.jsonpath.JsonPath;
import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.organization.OrganizationRepository;
import se.lernia.snowy.support.LocalImageStorageTestInitializer;
import se.lernia.snowy.user.Role;
import se.lernia.snowy.user.User;
import se.lernia.snowy.user.UserRepository;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@Testcontainers
@SpringBootTest(properties = {"app.jwt.secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        "app.jwt.issuer=test-issuer", "app.jwt.audience=test-audience",
        "app.frontend-url=http://localhost:5173", "management.endpoints.web.cors.allowed-origins=http://localhost:5173",
        "spring.datasource.hikari.maximum-pool-size=3"})
@AutoConfigureMockMvc
@ContextConfiguration(initializers = LocalImageStorageTestInitializer.class)
class LoginRateLimitIntegrationTests {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }

    private static final String LOGIN = "/api/v1/auth/login";
    private static final String IP = "192.0.2.1";
    private static final String PASSWORD = "test-only-password";
    @Autowired private MockMvc mvc;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private HikariDataSource dataSource;
    @Autowired private OrganizationRepository organizations;
    @Autowired private UserRepository users;
    @MockitoBean private Clock clock;
    @MockitoSpyBean private PasswordEncoder encoder;
    private final Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
    private final String email = UUID.randomUUID() + "@example.test";
    private User user;

    @BeforeEach
    void setUp() {
        when(clock.instant()).thenReturn(now);
        jdbc.update("DELETE FROM login_attempts");
        Organization org = organizations.save(new Organization("North", now));
        user = users.saveAndFlush(User.create(org, email, encoder.encode(PASSWORD), "Sam", "Test", Role.USER, true, now));
    }

    private MockHttpServletRequestBuilder request(String address, String password, String ip) {
        return post(LOGIN).contentType("application/json")
                .with(req -> { req.setRemoteAddr(ip); return req; })
                .content("""
                        {"email":"%s","password":"%s"}
                        """.formatted(address, password));
    }

    private ResultActions login(String password) throws Exception {
        return mvc.perform(request(email, password, IP));
    }

    private void unauthorized(ResultActions result) throws Exception {
        result.andExpect(status().isUnauthorized())
                .andExpect(header().string("WWW-Authenticate", "Bearer"))
                .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"))
                .andExpect(header().doesNotExist("Retry-After"));
    }

    private void blocked(ResultActions result, int seconds) throws Exception {
        result.andExpect(status().isTooManyRequests())
                .andExpect(content().contentTypeCompatibleWith("application/problem+json"))
                .andExpect(header().string("Retry-After", Integer.toString(seconds)))
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"))
                .andExpect(jsonPath("$.detail").value("För många inloggningsförsök. Försök igen senare."))
                .andExpect(jsonPath("$.accessToken").doesNotExist());
    }

    @Test
    void validatesBeforeCountingAndResetsAfterSuccess() throws Exception {
        login("a".repeat(73)).andExpect(status().isBadRequest());
        login("").andExpect(status().isBadRequest());
        mvc.perform(request("invalid", "wrong", IP)).andExpect(status().isBadRequest());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM login_attempts", Integer.class));
        verify(encoder, never()).matches(any(), any());
        unauthorized(login("wrong"));
        unauthorized(login("wrong"));
        login(PASSWORD).andExpect(status().isOk());
        unauthorized(login("wrong"));
        assertEquals(1, jdbc.queryForObject("SELECT failed_attempts FROM login_attempts", Integer.class));
    }

    @Test
    void forwardedHeadersCannotBypassBlockAndExistingBearerStillWorks() throws Exception {
        String body = login(PASSWORD).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String token = JsonPath.read(body, "$.accessToken");
        unauthorized(mvc.perform(request(" " + email.toUpperCase(java.util.Locale.ROOT) + " ", "wrong", IP)
                .header("X-Forwarded-For", "192.0.2.2")));
        unauthorized(mvc.perform(request(email, "wrong", IP).header("Forwarded", "for=192.0.2.3")));
        blocked(mvc.perform(request(email, "wrong", IP).header("Origin", "http://localhost:5173"))
                .andExpect(header().string("Access-Control-Expose-Headers", "Retry-After")), 900);
        clearInvocations(encoder);
        when(clock.instant()).thenReturn(now.plusMillis(123_500));
        blocked(login(PASSWORD), 777);
        when(clock.instant()).thenReturn(now.plusMillis(899_999));
        blocked(login("wrong"), 1);
        verify(encoder, never()).matches(any(), any());
        mvc.perform(get("/api/v1/users/me").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk()).andExpect(jsonPath("$.email").value(email));
        mvc.perform(request(email, PASSWORD, "192.0.2.2")).andExpect(status().isOk());
        when(clock.instant()).thenReturn(now.plusSeconds(900));
        login(PASSWORD).andExpect(status().isOk());
    }

    @Test
    void unknownDeletedDisabledAndInactiveOrganizationFollowTheSameSequence() throws Exception {
        var org = user.getOrganization();
        var disabled = users.saveAndFlush(User.create(org, "disabled@example.test", user.getPasswordHash(),
                "Sam", "Test", Role.USER, false, now));
        var deleted = users.saveAndFlush(User.create(org, "deleted@example.test", user.getPasswordHash(),
                "Sam", "Test", Role.USER, true, now));
        deleted.softDelete(now, users::existsByEmailIgnoreCase);
        users.saveAndFlush(deleted);
        var other = organizations.save(new Organization("Disabled", now));
        users.saveAndFlush(User.create(other, "inactive@example.test", user.getPasswordHash(),
                "Sam", "Test", Role.USER, true, now));
        jdbc.update("UPDATE organizations SET enabled = false WHERE id = ?", other.getId());
        for (String address : List.of("unknown@example.test", deleted.getEmail(), disabled.getEmail(),
                "inactive@example.test")) {
            unauthorized(mvc.perform(request(address, PASSWORD, IP)));
            unauthorized(mvc.perform(request(address, PASSWORD, IP)));
            blocked(mvc.perform(request(address, PASSWORD, IP)), 900);
        }
    }

    @Test
    void unavailableClientAddressDoesNotAuthenticate() throws Exception {
        mvc.perform(request(email, PASSWORD, "invalid-address"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("SERVICE_UNAVAILABLE"))
                .andExpect(jsonPath("$.accessToken").doesNotExist());
        verify(encoder, never()).matches(any(), any());
    }

    @Test
    void deferredDatabaseFailureAtCommitCannotReturnTokenOrClearCounter() throws Exception {
        unauthorized(login("wrong"));
        // A deferred reference allows the successful login's DELETE but rejects its commit.
        jdbc.execute("""
                CREATE TABLE login_commit_guard (
                    attempt_key bytea REFERENCES login_attempts(attempt_key) DEFERRABLE INITIALLY DEFERRED
                )
                """);
        jdbc.update("INSERT INTO login_commit_guard SELECT attempt_key FROM login_attempts");
        try {
            login(PASSWORD).andExpect(status().isServiceUnavailable())
                    .andExpect(content().contentTypeCompatibleWith("application/problem+json"))
                    .andExpect(jsonPath("$.code").value("SERVICE_UNAVAILABLE"))
                    .andExpect(jsonPath("$.accessToken").doesNotExist());
            verify(encoder).matches(PASSWORD, user.getPasswordHash());
            assertEquals(1, jdbc.queryForObject("SELECT failed_attempts FROM login_attempts", Integer.class));
        } finally {
            jdbc.update("DELETE FROM login_commit_guard");
        }
    }

    @Test
    void concurrentRequestsCanOccupyThePoolButOnlyThreeReachBcrypt() throws Exception {
        var checking = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        doAnswer(call -> {
            checking.countDown();
            assertTrue(release.await(15, TimeUnit.SECONDS));
            return call.callRealMethod();
        }).when(encoder).matches(eq("wrong"), anyString());
        var pool = dataSource.getHikariPoolMXBean();
        try (var executor = Executors.newFixedThreadPool(4)) {
            var requests = new ArrayList<Future<Integer>>();
            try {
                for (int i = 0; i < 4; i++) {
                    requests.add(executor.submit(() -> login("wrong").andReturn().getResponse().getStatus()));
                }
                assertTrue(checking.await(10, TimeUnit.SECONDS));
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
                while (pool.getThreadsAwaitingConnection() == 0 && System.nanoTime() < deadline) {
                    Thread.sleep(10);
                }
                assertEquals(3, pool.getActiveConnections());
                assertTrue(pool.getThreadsAwaitingConnection() > 0);
            } finally {
                release.countDown();
            }
            var statuses = new ArrayList<Integer>();
            for (var result : requests) statuses.add(result.get(20, TimeUnit.SECONDS));
            assertEquals(List.of(401, 401, 429, 429), statuses.stream().sorted().toList());
        }
        verify(encoder, times(3)).matches(eq("wrong"), anyString());
    }
}
