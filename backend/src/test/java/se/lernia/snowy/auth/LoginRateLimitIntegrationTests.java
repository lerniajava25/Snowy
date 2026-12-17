package se.lernia.snowy.auth;

import com.jayway.jsonpath.JsonPath;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.servlet.http.Cookie;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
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
    private static final String REFRESH = "/api/v1/auth/refresh";
    private static final String SESSION_HEADER = "X-Snowy-Session-Id";
    private static final String LOGOUT = "/api/v1/auth/logout";
    private static final String ORIGIN = "http://localhost:5173";
    private static final String COOKIE = "SnowyRefresh";
    @Autowired private JwtEncoder jwtEncoder;
    @Autowired private JwtDecoder jwtDecoder;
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
        return auth(LOGIN).contentType("application/json")
                .with(req -> { req.setRemoteAddr(ip); return req; })
                .content("""
                        {"email":"%s","password":"%s"}
                        """.formatted(address, password));
    }

    private MockHttpServletRequestBuilder auth(String path) {
        return post(path).header("Origin", ORIGIN).header("X-Snowy-CSRF", "1");
    }

    private MockHttpServletRequestBuilder sessionRequest(String path, String sid) {
        return auth(path).header(SESSION_HEADER, sid);
    }

    private ResultActions profile(String token) throws Exception {
        return mvc.perform(get("/api/v1/users/me").header("Authorization", "Bearer " + token));
    }

    private String signed(String sid, Instant expiry) {
        var claims = JwtClaimsSet.builder().issuer("test-issuer").audience(List.of("test-audience"))
                .subject(user.getId().toString()).issuedAt(expiry.minusSeconds(60)).expiresAt(expiry);
        if (sid != null) claims.claim("sid", sid);
        return jwtEncoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(),
                claims.build())).getTokenValue();
    }

    @Test
    void requiresExactOriginAndCsrfHeaderAndAllowsCredentialedPreflight() throws Exception {
        for (String path : List.of(LOGIN, REFRESH, LOGOUT)) {
            mvc.perform(post(path).header("Origin", ORIGIN)).andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
            mvc.perform(post(path).header("X-Snowy-CSRF", "1")).andExpect(status().isForbidden());
            mvc.perform(auth(path).header("X-Snowy-CSRF", "2")).andExpect(status().isForbidden());
            mvc.perform(post(path).header("Origin", ORIGIN + ".invalid").header("X-Snowy-CSRF", "1"))
                    .andExpect(status().isForbidden()).andExpect(header().doesNotExist("Set-Cookie"));
            mvc.perform(options(path).header("Origin", ORIGIN).header("Access-Control-Request-Method", "POST")
                            .header("Access-Control-Request-Headers", "X-Snowy-CSRF,Content-Type,X-Snowy-Session-Id"))
                    .andExpect(status().isOk()).andExpect(header().string("Access-Control-Allow-Origin", ORIGIN))
                    .andExpect(header().string("Access-Control-Allow-Credentials", "true"))
                    .andExpect(header().string("Access-Control-Allow-Headers", org.hamcrest.Matchers.containsString(SESSION_HEADER)));
        }
        verify(encoder, never()).matches(any(), any());
    }

    @Test
    void refreshAndLogoutIgnoreExpiredBearerAndLogoutInvalidatesBothAccessTokens() throws Exception {
        var login = login(PASSWORD).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("Access-Control-Allow-Credentials", "true"))
                .andExpect(jsonPath("$.refreshToken").doesNotExist())
                .andExpect(jsonPath("$.sessionExpiresAt").exists()).andReturn().getResponse();
        Cookie first = login.getCookie(COOKIE);
        assertNotNull(first);
        assertTrue(first.isHttpOnly() && first.getSecure());
        assertEquals("/api/v1/auth", first.getPath());
        assertNull(first.getDomain());
        assertEquals(432000, first.getMaxAge());
        assertTrue(login.getHeader("Set-Cookie").contains("SameSite=Strict"));
        assertFalse(login.getContentAsString().contains(first.getValue()));
        String old = JsonPath.read(login.getContentAsString(), "$.accessToken");
        var jwt = jwtDecoder.decode(old);
        assertEquals(900, jwt.getExpiresAt().getEpochSecond() - jwt.getIssuedAt().getEpochSecond());
        String sid = jwt.getClaimAsString("sid");
        assertNotNull(sid);
        assertEquals(sid, (String) JsonPath.read(login.getContentAsString(), "$.sessionId"));
        String expired = signed(sid, now.minusSeconds(120));
        profile(expired).andExpect(status().isUnauthorized());
        profile(signed(null, now.plusSeconds(600))).andExpect(status().isUnauthorized());
        profile(signed(UUID.randomUUID().toString(), now.plusSeconds(600))).andExpect(status().isUnauthorized());
        var refreshed = mvc.perform(sessionRequest(REFRESH, sid).cookie(first).header("Authorization", "Bearer " + expired))
                .andExpect(status().isOk()).andExpect(jsonPath("$.refreshToken").doesNotExist())
                .andExpect(jsonPath("$.sessionExpiresAt").value((String) JsonPath.read(
                        login.getContentAsString(), "$.sessionExpiresAt"))).andReturn().getResponse();
        assertEquals(sid, (String) JsonPath.read(refreshed.getContentAsString(), "$.sessionId"));
        Cookie next = refreshed.getCookie(COOKIE);
        assertNotNull(next);
        assertTrue(next.getMaxAge() < first.getMaxAge());
        assertFalse(first.getValue().equals(next.getValue()));
        String current = JsonPath.read(refreshed.getContentAsString(), "$.accessToken");
        assertEquals(sid, jwtDecoder.decode(current).getClaimAsString("sid"));
        profile(old).andExpect(status().isOk());
        profile(current).andExpect(status().isOk());
        mvc.perform(sessionRequest(LOGOUT, sid).cookie(next).header("Authorization", "Bearer " + expired))
                .andExpect(status().isNoContent()).andExpect(cookie().maxAge(COOKIE, 0));
        profile(old).andExpect(status().isUnauthorized());
        profile(current).andExpect(status().isUnauthorized());
        mvc.perform(sessionRequest(REFRESH, sid).cookie(next)).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
        mvc.perform(sessionRequest(LOGOUT, sid).cookie(next)).andExpect(status().isNoContent());
    }

    @Test
    void sessionIdAloneCannotRefreshOrConfirmLogout() throws Exception {
        var response = login(PASSWORD).andExpect(status().isOk()).andReturn().getResponse();
        String sid = JsonPath.read(response.getContentAsString(), "$.sessionId");
        for (String path : List.of(REFRESH, LOGOUT)) {
            deniedSession(sessionRequest(path, sid));
            deniedSession(sessionRequest(path, sid).cookie(new Cookie(COOKIE, new RefreshTokenService().generate())));
            deniedSession(sessionRequest(path, sid).cookie(new Cookie(COOKIE, "invalid")));
        }
        mvc.perform(sessionRequest(REFRESH, sid).cookie(response.getCookie(COOKIE)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sessionId").value(sid));
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void currentCookieCannotSwitchSessionsAndReplayOnlyRevokesItsOwner(boolean sameUser) throws Exception {
        String secondEmail = email;
        if (!sameUser) {
            secondEmail = UUID.randomUUID() + "@example.test";
            users.saveAndFlush(User.create(user.getOrganization(), secondEmail, encoder.encode(PASSWORD),
                    "Second", "User", Role.USER, true, now));
        }
        var a = login(PASSWORD).andExpect(status().isOk()).andReturn().getResponse();
        var b = mvc.perform(request(secondEmail, PASSWORD, IP)).andExpect(status().isOk()).andReturn().getResponse();
        String sidA = JsonPath.read(a.getContentAsString(), "$.sessionId");
        String sidB = JsonPath.read(b.getContentAsString(), "$.sessionId");
        assertNotEquals(sidA, sidB);
        Cookie cookieB = b.getCookie(COOKIE);
        deniedSession(sessionRequest(REFRESH, sidA).cookie(cookieB));
        deniedSession(sessionRequest(LOGOUT, sidA).cookie(cookieB));

        // Both original credentials must still work, even for two sessions of the same account.
        var nextA = mvc.perform(sessionRequest(REFRESH, sidA).cookie(a.getCookie(COOKIE)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sessionId").value(sidA)).andReturn().getResponse();
        var nextB = mvc.perform(sessionRequest(REFRESH, sidB).cookie(cookieB))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sessionId").value(sidB)).andReturn().getResponse();
        String accessA = JsonPath.read(nextA.getContentAsString(), "$.accessToken");
        String accessB = JsonPath.read(nextB.getContentAsString(), "$.accessToken");
        deniedSession(sessionRequest(LOGOUT, sidA).cookie(cookieB));
        profile(accessB).andExpect(status().isOk());
        deniedSession(sessionRequest(REFRESH, sidA).cookie(cookieB));
        profile(accessB).andExpect(status().isUnauthorized());
        profile(accessA).andExpect(status().isOk());
        deniedSession(sessionRequest(REFRESH, sidB).cookie(nextB.getCookie(COOKIE)));
    }

    private void deniedSession(MockHttpServletRequestBuilder request) throws Exception {
        mvc.perform(request).andExpect(status().isUnauthorized())
                .andExpect(content().contentTypeCompatibleWith("application/problem+json"))
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"))
                .andExpect(jsonPath("$.accessToken").doesNotExist())
                .andExpect(header().doesNotExist("WWW-Authenticate"))
                .andExpect(header().doesNotExist("Set-Cookie"));
    }

    @Test
    void refreshCapsLifetimeAndReplayRevokesJwtWithoutTouchingLoginCounters() throws Exception {
        unauthorized(login("wrong"));
        var tokens = new RefreshTokenService();
        String sid = UUID.randomUUID().toString();
        String token = tokens.generate();
        jdbc.update("""
                INSERT INTO auth_sessions(id,user_id,refresh_token_hash,created_at,expires_at)
                VALUES (?,?,?,now()-interval '119 hours 55 minutes',now()+interval '5 minutes')
                """, UUID.fromString(sid), user.getId(), tokens.digest(token));
        Cookie original = new Cookie(COOKIE, token);
        var response = mvc.perform(sessionRequest(REFRESH, sid).cookie(original)).andExpect(status().isOk())
                .andReturn().getResponse();
        String access = JsonPath.read(response.getContentAsString(), "$.accessToken");
        var jwt = jwtDecoder.decode(access);
        assertTrue(jwt.getExpiresAt().getEpochSecond() - jwt.getIssuedAt().getEpochSecond() <= 300);
        profile(access).andExpect(status().isOk());
        mvc.perform(sessionRequest(REFRESH, sid).cookie(original)).andExpect(status().isUnauthorized())
                .andExpect(header().doesNotExist("Set-Cookie"));
        profile(access).andExpect(status().isUnauthorized());
        assertEquals(1, jdbc.queryForObject("SELECT failed_attempts FROM login_attempts", Integer.class));
    }

    @Test
    void bearerAndRefreshCheckCurrentIdentity() throws Exception {
        var response = login(PASSWORD).andExpect(status().isOk()).andReturn().getResponse();
        String access = JsonPath.read(response.getContentAsString(), "$.accessToken");
        String sid = JsonPath.read(response.getContentAsString(), "$.sessionId");
        Cookie cookie = response.getCookie(COOKIE);
        jdbc.update("UPDATE users SET role = 'AGENT' WHERE id = ?", user.getId());
        profile(access).andExpect(status().isOk()).andExpect(jsonPath("$.role").value("AGENT"));
        jdbc.update("UPDATE organizations SET enabled = false WHERE id = ?", user.getOrganization().getId());
        profile(access).andExpect(status().isUnauthorized());
        mvc.perform(sessionRequest(REFRESH, sid).cookie(cookie)).andExpect(status().isUnauthorized());
        jdbc.update("UPDATE organizations SET enabled = true WHERE id = ?", user.getOrganization().getId());
        jdbc.update("UPDATE users SET enabled = false WHERE id = ?", user.getId());
        profile(access).andExpect(status().isUnauthorized());
        mvc.perform(sessionRequest(REFRESH, sid).cookie(cookie)).andExpect(status().isUnauthorized());
    }

    @Test
    void uncommittedRotationNeverPublishesCredentials() throws Exception {
        var login = login(PASSWORD).andReturn().getResponse();
        String sid = JsonPath.read(login.getContentAsString(), "$.sessionId");
        Cookie original = login.getCookie(COOKIE);
        jdbc.execute("""
                CREATE TABLE refresh_commit_guard (
                    digest bytea REFERENCES auth_sessions(refresh_token_hash) DEFERRABLE INITIALLY DEFERRED
                )
                """);
        jdbc.update("INSERT INTO refresh_commit_guard SELECT refresh_token_hash FROM auth_sessions WHERE user_id = ?",
                user.getId());
        try {
            mvc.perform(sessionRequest(REFRESH, sid).cookie(original)).andExpect(status().isServiceUnavailable())
                    .andExpect(jsonPath("$.code").value("SERVICE_UNAVAILABLE"))
                    .andExpect(jsonPath("$.accessToken").doesNotExist())
                    .andExpect(header().doesNotExist("Set-Cookie"));
        } finally {
            jdbc.update("DELETE FROM refresh_commit_guard");
        }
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
        blocked(mvc.perform(request(email, "wrong", IP))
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
                    .andExpect(header().doesNotExist("Set-Cookie"))
                    .andExpect(content().contentTypeCompatibleWith("application/problem+json"))
                    .andExpect(jsonPath("$.code").value("SERVICE_UNAVAILABLE"))
                    .andExpect(jsonPath("$.accessToken").doesNotExist());
            assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM auth_sessions WHERE user_id = ?",
                    Integer.class, user.getId()));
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
