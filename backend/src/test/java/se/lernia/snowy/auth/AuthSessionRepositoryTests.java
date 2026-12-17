package se.lernia.snowy.auth;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.IllegalTransactionStateException;
import org.springframework.transaction.annotation.EnableTransactionManagement;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

@Testcontainers
class AuthSessionRepositoryTests {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17");
    private static final UUID ID = UUID.randomUUID();
    private static final byte[] FIRST = new byte[32];
    private static final byte[] SECOND = new byte[32];
    private static final byte[] THIRD = new byte[32];
    private static final byte[] FOURTH = new byte[32];
    private static AnnotationConfigApplicationContext context;
    private static JdbcTemplate jdbc;
    private static TransactionTemplate tx;
    private static AuthSessionRepository sessions;
    private static long user;

    @EnableTransactionManagement
    static class Transactions {}

    @BeforeAll
    static void upgrade() {
        SECOND[0] = 1;
        THIRD[0] = 2;
        FOURTH[0] = 3;
        var source = new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        jdbc = new JdbcTemplate(source);
        Flyway.configure().dataSource(source).target("9").load().migrate();
        jdbc.update("INSERT INTO organizations (name) VALUES ('North')");
        user = jdbc.queryForObject("""
                INSERT INTO users (organization_id, email, password_hash, first_name, last_name, role)
                SELECT id, 'existing@example.test', 'hash', 'Test', 'User', 'USER' FROM organizations
                RETURNING id
                """, Long.class);
        String snapshot = jdbc.queryForObject("SELECT row_to_json(u)::text FROM users u", String.class);
        var upgrade = Flyway.configure().dataSource(source).target("12").load().migrate();
        assertEquals(3, upgrade.migrationsExecuted);
        assertEquals(List.of("V10__add_report_edited_at.sql", "V11__remove_report_image_analysis.sql",
                        "V12__create_auth_sessions.sql"),
                jdbc.queryForList("""
                        SELECT script FROM flyway_schema_history
                        WHERE version IN ('10', '11', '12') AND success
                        ORDER BY installed_rank
                        """, String.class));
        assertEquals(snapshot, jdbc.queryForObject("SELECT row_to_json(u)::text FROM users u", String.class));

        var manager = new DataSourceTransactionManager(source);
        tx = new TransactionTemplate(manager);
        context = new AnnotationConfigApplicationContext();
        context.registerBean(DataSourceTransactionManager.class, () -> manager);
        context.registerBean(JdbcTemplate.class, () -> jdbc);
        context.register(Transactions.class, AuthSessionRepository.class);
        context.refresh();
        sessions = context.getBean(AuthSessionRepository.class);
    }

    @AfterAll
    static void close() {
        if (context != null) context.close();
    }

    @BeforeEach
    void seed() {
        jdbc.update("DELETE FROM auth_sessions");
        tx.executeWithoutResult(status -> sessions.create(ID, user, FIRST));
    }

    @Test
    void usesDatabaseTimeAndAnImmutableDeadline() {
        assertThrows(IllegalTransactionStateException.class, () -> sessions.lock(user, ID));
        tx.executeWithoutResult(status -> {
            var start = sessions.databaseTime();
            var row = sessions.create(UUID.randomUUID(), user, SECOND);
            assertFalse(row.createdAt().isBefore(start));
            assertFalse(row.createdAt().isAfter(sessions.databaseTime()));
            assertEquals(Duration.ofHours(120), Duration.between(row.createdAt(), row.expiresAt()));
            assertTrue(sessions.lock(user + 1, ID).isEmpty());
        });
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update("""
                UPDATE auth_sessions SET created_at = created_at + interval '1 hour',
                    expires_at = expires_at + interval '1 hour'
                """));
    }

    @Test
    void enforcesKeysLengthsAndLifetime() {
        for (byte[] invalid : new byte[][] {FIRST, new byte[31], new byte[33]}) {
            assertThrows(DataIntegrityViolationException.class, () ->
                    tx.executeWithoutResult(status -> sessions.create(UUID.randomUUID(), user, invalid)));
        }
        assertThrows(DataIntegrityViolationException.class, () ->
                tx.executeWithoutResult(status -> sessions.create(UUID.randomUUID(), user + 1, SECOND)));
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update("""
                INSERT INTO auth_sessions (id,user_id,refresh_token_hash,created_at,expires_at)
                VALUES (gen_random_uuid(),?,?,now(),now()+interval '121 hours')
                """, user, SECOND));
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
                "INSERT INTO used_refresh_tokens VALUES (?, ?, now())", new byte[31], ID));
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
                "INSERT INTO used_refresh_tokens VALUES (?, ?, now())", SECOND, UUID.randomUUID()));
    }

    @Test
    void rotationPreservesHistoryAndExpiry() {
        tx.executeWithoutResult(status -> {
            var original = sessions.find(ID).orElseThrow();
            assertTrue(sessions.rotate(user, ID, FIRST, SECOND));
            assertFalse(sessions.rotate(user, ID, SECOND, FIRST));
            assertTrue(sessions.rotate(user, ID, SECOND, THIRD));
            assertTrue(sessions.findCurrent(FIRST).isEmpty());
            assertEquals(ID, sessions.findUsed(FIRST).orElseThrow().id());
            assertEquals(ID, sessions.findUsed(SECOND).orElseThrow().id());
            var current = sessions.findCurrent(THIRD).orElseThrow();
            assertNotNull(current.lastRefreshedAt());
            assertEquals(original.expiresAt(), current.expiresAt());
        });
    }

    @Test
    void rollbackRestoresTokenAndHistory() {
        tx.executeWithoutResult(status -> {
            assertTrue(sessions.rotate(user, ID, FIRST, SECOND));
            assertTrue(sessions.revoke(user, ID));
            status.setRollbackOnly();
        });
        tx.executeWithoutResult(status -> {
            assertNull(sessions.findCurrent(FIRST).orElseThrow().revokedAt());
            assertTrue(sessions.findUsed(FIRST).isEmpty());
        });
    }

    @Test
    void onlyOneConcurrentRotationSucceeds() throws Exception {
        try (var pool = Executors.newFixedThreadPool(2)) {
            var first = pool.submit(() -> tx.execute(status -> sessions.rotate(user, ID, FIRST, SECOND)));
            var second = pool.submit(() -> tx.execute(status -> sessions.rotate(user, ID, FIRST, THIRD)));
            assertNotEquals(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS));
        }
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM used_refresh_tokens", Integer.class));
    }

    @Test
    void supportsIndividualAndUserWideRevocation() {
        tx.executeWithoutResult(status -> {
            UUID other = UUID.randomUUID();
            sessions.create(other, user, SECOND);
            sessions.create(UUID.randomUUID(), user, THIRD);
            assertTrue(sessions.revoke(user, other));
            assertFalse(sessions.revoke(user, other));
            assertFalse(sessions.rotate(user, other, SECOND, FIRST));
            assertEquals(1, sessions.revokeAllExcept(user, ID));
            assertNull(sessions.find(ID).orElseThrow().revokedAt());
            assertEquals(1, sessions.revokeAll(user));
            assertFalse(sessions.rotate(user, ID, FIRST, FOURTH));
            assertNotNull(sessions.find(ID).orElseThrow().revokedAt());
        });
    }

    @Test
    void cleanupSkipsLockedRowsBoundsBatchAndCascadesOnlyExpiredHistory() throws Exception {
        jdbc.update("""
                INSERT INTO auth_sessions (id,user_id,refresh_token_hash,created_at,expires_at)
                SELECT gen_random_uuid(), ?, sha256(int4send(i)), now()-interval '121 hours', now()-interval '1 hour'
                FROM generate_series(1,1002) AS i
                """, user);
        UUID expired = jdbc.queryForObject(
                "SELECT id FROM auth_sessions WHERE expires_at < now() ORDER BY id LIMIT 1", UUID.class);
        jdbc.update("INSERT INTO used_refresh_tokens VALUES (?, ?, now()-interval '2 hours')", THIRD, expired);
        tx.executeWithoutResult(status -> {
            assertTrue(sessions.rotate(user, ID, FIRST, SECOND));
            assertFalse(sessions.rotate(user, expired, jdbc.queryForObject(
                    "SELECT refresh_token_hash FROM auth_sessions WHERE id = ?", byte[].class, expired), FOURTH));
        });
        try (var pool = Executors.newSingleThreadExecutor()) {
            var cleanup = tx.execute(status -> {
                sessions.lock(user, expired).orElseThrow();
                var result = pool.submit(sessions::deleteExpired);
                try {
                    assertEquals(1000, result.get(10, TimeUnit.SECONDS).intValue());
                } catch (Exception e) {
                    throw new AssertionError(e);
                }
                assertTrue(sessions.findUsed(THIRD).isPresent());
                return sessions.find(ID).isPresent();
            });
            assertEquals(Boolean.TRUE, cleanup);
        }
        new AuthSessionCleanup(sessions).cleanUp();
        tx.executeWithoutResult(status -> {
            assertTrue(sessions.findUsed(THIRD).isEmpty());
            assertTrue(sessions.findUsed(FIRST).isPresent());
            assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM auth_sessions", Integer.class));
        });
    }
}
