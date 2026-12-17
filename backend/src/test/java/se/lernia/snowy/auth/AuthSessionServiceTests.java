package se.lernia.snowy.auth;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.TransactionSystemException;
import org.springframework.transaction.annotation.EnableTransactionManagement;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import se.lernia.snowy.auth.AuthSessionService.Grant;
import se.lernia.snowy.auth.AuthSessionService.Unavailable;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.Base64;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

@Testcontainers
class AuthSessionServiceTests {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17");

    @EnableTransactionManagement
    static class Transactions {}

    private static AnnotationConfigApplicationContext context;
    private static JdbcTemplate jdbc;
    private static DataSourceTransactionManager manager;
    private static TransactionTemplate tx;
    private static AuthSessionService service;
    private static long user;
    private Grant initial;

    @BeforeAll
    static void start() {
        var source = new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        Flyway.configure().dataSource(source).load().migrate();
        jdbc = new JdbcTemplate(source);
        jdbc.update("INSERT INTO organizations (name) VALUES ('North')");
        user = jdbc.queryForObject("""
                INSERT INTO users (organization_id, email, password_hash, first_name, last_name, role)
                SELECT id, 'session@example.test', 'hash', 'Test', 'User', 'USER' FROM organizations
                RETURNING id
                """, Long.class);
        manager = new DataSourceTransactionManager(source);
        tx = new TransactionTemplate(manager);
        context = new AnnotationConfigApplicationContext();
        context.registerBean(DataSourceTransactionManager.class, () -> manager);
        context.registerBean(JdbcTemplate.class, () -> jdbc);
        context.register(Transactions.class, AuthSessionRepository.class, RefreshTokenService.class,
                AuthSessionService.class);
        context.refresh();
        service = context.getBean(AuthSessionService.class);
    }

    @AfterAll
    static void close() {
        if (context != null) context.close();
    }

    @BeforeEach
    void reset() {
        jdbc.update("DELETE FROM auth_sessions");
        jdbc.update("UPDATE organizations SET enabled = true");
        jdbc.update("UPDATE users SET enabled = true, deleted_at = NULL");
        initial = create();
    }

    private Grant create() {
        return tx.execute(status -> service.create(user, "hash"));
    }

    private boolean revoked(Grant grant) {
        return Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT revoked_at IS NOT NULL FROM auth_sessions WHERE id = ?",
                Boolean.class, grant.session().id()));
    }

    @Test
    void generatesOpaqueTokensAndOnlyPersistsSha256() throws Exception {
        String token = initial.refreshToken();
        assertEquals(32, Base64.getUrlDecoder().decode(token).length);
        assertFalse(initial.toString().contains(token));
        assertArrayEquals(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.US_ASCII)),
                jdbc.queryForObject("SELECT refresh_token_hash FROM auth_sessions", byte[].class));
        assertEquals(Duration.ofHours(120), Duration.between(initial.session().createdAt(), initial.session().expiresAt()));
        Grant next = service.rotate(token, initial.session().id());
        assertFalse(token.equals(next.refreshToken()));
        assertEquals(initial.session().expiresAt(), next.session().expiresAt());
        assertEquals(initial.session().id(), next.session().id());
        assertArrayEquals(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.US_ASCII)),
                jdbc.queryForObject("SELECT token_hash FROM used_refresh_tokens", byte[].class));
    }

    @Test
    void replayAfterMultipleRotationsCommitsRevocationBeforeFailure() {
        Grant other = create();
        Grant next = service.rotate(initial.refreshToken(), initial.session().id());
        Grant current = service.rotate(next.refreshToken(), next.session().id());
        assertThrows(BadCredentialsException.class, () -> service.rotate(initial.refreshToken(), initial.session().id()));
        assertTrue(revoked(current));
        assertThrows(BadCredentialsException.class, () -> service.rotate(current.refreshToken(), current.session().id()));
        assertFalse(revoked(other));
    }

    @Test
    void concurrentRotationIssuesOneSuccessorThenRevokesIt() throws Exception {
        var barrier = new CyclicBarrier(2);
        Callable<Integer> rotate = () -> {
            barrier.await(10, TimeUnit.SECONDS);
            try {
                service.rotate(initial.refreshToken(), initial.session().id());
                return 1;
            } catch (BadCredentialsException denied) {
                return 0;
            }
        };
        try (var pool = Executors.newFixedThreadPool(2)) {
            var a = pool.submit(rotate);
            var b = pool.submit(rotate);
            assertEquals(1, a.get(15, TimeUnit.SECONDS) + b.get(15, TimeUnit.SECONDS));
        }
        assertTrue(revoked(initial));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM used_refresh_tokens", Integer.class));
    }

    @Test
    void rejectsExpiredUnknownAndMalformedTokens() {
        var tokens = new RefreshTokenService();
        UUID expiredId = UUID.randomUUID();
        String expired = tokens.generate();
        jdbc.update("""
                INSERT INTO auth_sessions (id, user_id, refresh_token_hash, created_at, expires_at)
                VALUES (?, ?, ?, now() - interval '120 hours', now())
                """, expiredId, user, tokens.digest(expired));
        for (String token : new String[] {null, "", "invalid", tokens.generate(), expired}) {
            assertThrows(BadCredentialsException.class, () -> service.rotate(token, expiredId));
        }
        assertFalse(revoked(initial));
    }

    @Test
    void checksCurrentCredentialsAccountAndOrganization() {
        assertThrows(BadCredentialsException.class, () ->
                tx.execute(status -> service.create(user, "previous-hash")));
        jdbc.update("UPDATE organizations SET enabled = false");
        assertThrows(BadCredentialsException.class, this::create);
        assertThrows(BadCredentialsException.class, () -> service.rotate(initial.refreshToken(), initial.session().id()));
        jdbc.update("UPDATE organizations SET enabled = true");
        jdbc.update("UPDATE users SET enabled = false");
        assertThrows(BadCredentialsException.class, this::create);
        assertThrows(BadCredentialsException.class, () -> service.rotate(initial.refreshToken(), initial.session().id()));
        jdbc.update("UPDATE users SET deleted_at = now()");
        assertThrows(BadCredentialsException.class, this::create);
        assertThrows(BadCredentialsException.class, () -> service.rotate(initial.refreshToken(), initial.session().id()));
    }

    @Test
    void logoutBySpentOrCurrentTokenIsIdempotent() {
        Grant other = create();
        service.rotate(initial.refreshToken(), initial.session().id());
        service.revokeCurrent(initial.refreshToken(), initial.session().id());
        service.revokeCurrent(initial.refreshToken(), initial.session().id());
        assertTrue(revoked(initial));
        assertFalse(revoked(other));
        service.revokeCurrent(other.refreshToken(), other.session().id());
        assertTrue(revoked(other));
    }

    @Test
    void keepsOnlyLiveOwnedSessionAndSupportsBulkRevocation() {
        Grant other = create();
        assertThrows(BadCredentialsException.class, () ->
                tx.execute(status -> service.revokeOthers(user, UUID.randomUUID())));
        assertFalse(revoked(other));
        tx.executeWithoutResult(status -> assertEquals(1, service.revokeOthers(user, initial.session().id())));
        assertFalse(revoked(initial));
        assertTrue(revoked(other));
        tx.executeWithoutResult(status -> {
            context.getBean(AuthSessionRepository.class).lockOwner(user, null);
            assertEquals(1, service.revokeAll(user));
        });
        assertTrue(revoked(initial));
    }

    @Test
    void creationRollsBackWithCaller() {
        tx.executeWithoutResult(status -> {
            service.create(user, "hash");
            status.setRollbackOnly();
        });
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM auth_sessions", Integer.class));
    }

    @Test
    void distinguishesConfirmedRollbackFromLostCommitAcknowledgementWithoutRetry() {
        var rollback = failingCommit(false);
        var unknown = failingCommit(true);
        assertTrue(assertThrows(Unavailable.class, () -> rollback.rotate(initial.refreshToken(), initial.session().id())).rollbackConfirmed());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM used_refresh_tokens", Integer.class));
        assertFalse(assertThrows(Unavailable.class, () -> unknown.rotate(initial.refreshToken(), initial.session().id())).rollbackConfirmed());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM used_refresh_tokens", Integer.class));
        assertFalse(revoked(initial));
        assertThrows(Unavailable.class, () -> rollback.rotate(initial.refreshToken(), initial.session().id()));
        assertFalse(revoked(initial));
    }

    @Test
    void logoutRequiresCommitConfirmationAndMatchingCredentialOnRetry() {
        UUID id = initial.session().id();
        String token = initial.refreshToken();
        assertTrue(assertThrows(Unavailable.class,
                () -> failingCommit(false).revokeCurrent(token, id)).rollbackConfirmed());
        assertFalse(revoked(initial));
        assertFalse(assertThrows(Unavailable.class,
                () -> failingCommit(true).revokeCurrent(token, id)).rollbackConfirmed());
        assertTrue(revoked(initial));
        assertThrows(BadCredentialsException.class, () -> service.revokeCurrent(null, id));
        assertThrows(BadCredentialsException.class, () -> service.revokeCurrent(token, UUID.randomUUID()));
        service.revokeCurrent(token, id);
    }

    private AuthSessionService failingCommit(boolean persist) {
        return new AuthSessionService(context.getBean(AuthSessionRepository.class), new RefreshTokenService(),
                new PlatformTransactionManager() {
                    @Override
                    public TransactionStatus getTransaction(TransactionDefinition definition) {
                        return manager.getTransaction(definition);
                    }

                    @Override
                    public void commit(TransactionStatus status) {
                        if (persist) manager.commit(status);
                        else manager.rollback(status);
                        throw new TransactionSystemException("Simulated storage failure");
                    }

                    @Override
                    public void rollback(TransactionStatus status) {
                        manager.rollback(status);
                    }
                });
    }
}
