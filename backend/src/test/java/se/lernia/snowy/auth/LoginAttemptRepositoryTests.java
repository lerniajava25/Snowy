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
import org.springframework.scheduling.annotation.ScheduledAnnotationBeanPostProcessor;
import org.springframework.transaction.IllegalTransactionStateException;
import org.springframework.transaction.annotation.EnableTransactionManagement;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import se.lernia.snowy.auth.LoginAttemptRepository.Attempt;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

@Testcontainers
class LoginAttemptRepositoryTests {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17");
    private static final Instant NOW = Instant.parse("2026-01-15T10:00:00Z");
    private static final byte[] KEY = new byte[32];
    private static final Attempt EMPTY = new Attempt(0, null, null);
    private static final Attempt FIRST = new Attempt(1, NOW, null);
    private static AnnotationConfigApplicationContext first;
    private static AnnotationConfigApplicationContext second;
    private static JdbcTemplate jdbc;
    private static String originalUser;

    @EnableTransactionManagement
    static class Transactions {}

    private static AnnotationConfigApplicationContext instance() {
        var context = new AnnotationConfigApplicationContext();
        var source = new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        var manager = new DataSourceTransactionManager(source);
        context.registerBean(DataSourceTransactionManager.class, () -> manager);
        context.registerBean(TransactionTemplate.class, () -> new TransactionTemplate(manager));
        context.registerBean(JdbcTemplate.class, () -> new JdbcTemplate(source));
        context.registerBean(Clock.class, () -> Clock.fixed(NOW, ZoneOffset.UTC));
        context.register(Transactions.class, LoginAttemptRepository.class, LoginAttemptCleanup.class);
        context.refresh();
        return context;
    }

    @BeforeAll
    static void upgrade() {
        var source = new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        jdbc = new JdbcTemplate(source);
        Flyway.configure().dataSource(source).target("8").load().migrate();
        jdbc.update("INSERT INTO organizations (name) VALUES ('North')");
        jdbc.update("""
                INSERT INTO users (organization_id, email, password_hash, first_name, last_name, role)
                SELECT id, 'existing@example.test', 'hash', 'Test', 'User', 'USER' FROM organizations
                """);
        originalUser = userSnapshot();
        var flyway = Flyway.configure().dataSource(source).target("9").load();
        assertEquals(1, flyway.migrate().migrationsExecuted);
        flyway.validate();
        first = instance();
        second = instance();
    }

    private static String userSnapshot() {
        return jdbc.queryForObject("SELECT row_to_json(u)::text FROM users u", String.class);
    }

    @AfterAll
    static void closeInstances() {
        if (first != null) first.close();
        if (second != null) second.close();
    }

    @BeforeEach
    void clearCounters() {
        jdbc.update("DELETE FROM login_attempts");
    }

    private final LoginAttemptRepository a = first.getBean(LoginAttemptRepository.class);
    private final LoginAttemptRepository b = second.getBean(LoginAttemptRepository.class);
    private final TransactionTemplate txA = first.getBean(TransactionTemplate.class);
    private final TransactionTemplate txB = second.getBean(TransactionTemplate.class);

    private void store(Attempt value) {
        txA.executeWithoutResult(status -> {
            a.lockOrCreate(KEY);
            a.update(KEY, value);
        });
    }

    @Test
    void migrationPreservesUsersAndRejectsInvalidRows() {
        assertEquals(originalUser, userSnapshot());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM login_attempts", Integer.class));
        for (byte[] key : new byte[][]{null, new byte[31], new byte[33]}) {
            assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
                    "INSERT INTO login_attempts (attempt_key, failed_attempts) VALUES (?, 0)", key));
        }
        for (String values : new String[]{"NULL, NULL, NULL", "-1, now(), NULL", "4, now(), NULL",
                "0, now(), NULL", "1, NULL, NULL", "2, now(), now() + interval '15 minutes'",
                "3, now(), NULL", "3, now(), now()", "3, now(), 'infinity'", "1, 'infinity', NULL"}) {
            assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
                    "INSERT INTO login_attempts VALUES (?, " + values + ")", KEY), values);
        }
        store(FIRST);
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
                "INSERT INTO login_attempts VALUES (?, 0, NULL, NULL)", KEY));
    }

    @Test
    void writesRequireTransactionsAndCommittedStateIsSharedAcrossInstances() {
        assertThrows(IllegalTransactionStateException.class, () -> a.lockOrCreate(KEY));
        store(FIRST);
        txB.executeWithoutResult(status -> {
            assertEquals(FIRST, b.lockOrCreate(KEY));
            b.reset(KEY);
            assertEquals(EMPTY, b.lockOrCreate(KEY));
            status.setRollbackOnly();
        });
        txA.executeWithoutResult(status -> {
            assertEquals(FIRST, a.lockOrCreate(KEY));
            a.reset(KEY);
        });
        txB.executeWithoutResult(status -> {
            assertEquals(EMPTY, b.lockOrCreate(KEY));
            b.delete(KEY);
        });
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM login_attempts", Integer.class));
        assertEquals(originalUser, userSnapshot());
    }

    @Test
    void concurrentFirstAttemptsSerializeAcrossInstances() throws Exception {
        var start = new CyclicBarrier(3);
        try (var pool = Executors.newFixedThreadPool(3)) {
            var one = pool.submit(() -> increment(start, txA, a));
            var two = pool.submit(() -> increment(start, txB, b));
            var three = pool.submit(() -> increment(start, txA, a));
            one.get(10, TimeUnit.SECONDS);
            two.get(10, TimeUnit.SECONDS);
            three.get(10, TimeUnit.SECONDS);
        }
        assertEquals(new Attempt(3, NOW, NOW.plusSeconds(900)), txB.execute(status -> b.lockOrCreate(KEY)));
    }

    private int increment(CyclicBarrier start, TransactionTemplate tx, LoginAttemptRepository repository)
            throws Exception {
        start.await(5, TimeUnit.SECONDS);
        return tx.execute(status -> {
            int count = repository.lockOrCreate(KEY).failedAttempts() + 1;
            repository.update(KEY, new Attempt(count, NOW, count == 3 ? NOW.plusSeconds(900) : null));
            return count;
        });
    }

    @Test
    void cleanupHonorsBlockPrecedenceAndExactExpiry() {
        store(new Attempt(3, NOW.minusSeconds(1200), NOW.plusSeconds(1)));
        assertEquals(0, b.deleteExpired(NOW));
        assertEquals(1, b.deleteExpired(NOW.plusSeconds(1)));
        store(new Attempt(2, NOW.minusSeconds(899), null));
        assertEquals(0, b.deleteExpired(NOW));
        assertEquals(1, b.deleteExpired(NOW.plusSeconds(1)));
        store(EMPTY);
        assertEquals(1, b.deleteExpired(NOW));
    }

    @Test
    void cleanupSkipsLockedExpiredCounterAndPreservesItsReplacement() {
        store(new Attempt(1, NOW.minusSeconds(900), null));
        txA.executeWithoutResult(status -> {
            a.lockOrCreate(KEY);
            txB.executeWithoutResult(other -> {
                second.getBean(JdbcTemplate.class).execute("SET LOCAL lock_timeout = '2s'");
                assertEquals(0, b.deleteExpired(NOW));
            });
            a.update(KEY, FIRST);
        });
        assertEquals(0, b.deleteExpired(NOW));
        assertEquals(FIRST, txB.execute(status -> b.lockOrCreate(KEY)));
    }

    @Test
    void scheduledCleanupDeletesAtMostOneThousandRowsPerRun() {
        assertEquals(1, first.getBean(ScheduledAnnotationBeanPostProcessor.class).getScheduledTasks().size());
        jdbc.update("""
                INSERT INTO login_attempts (attempt_key, failed_attempts, window_started_at)
                SELECT decode(lpad(to_hex(n), 64, '0'), 'hex'), 1, TIMESTAMPTZ '2026-01-15 09:45:00+00'
                FROM generate_series(1, 1001) AS n
                """);
        first.getBean(LoginAttemptCleanup.class).cleanUp();
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM login_attempts", Integer.class));
        assertEquals(1, b.deleteExpired(NOW));
    }
}
