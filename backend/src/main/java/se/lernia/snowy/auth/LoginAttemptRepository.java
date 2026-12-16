package se.lernia.snowy.auth;

import org.springframework.dao.IncorrectUpdateSemanticsDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;

@Repository
public class LoginAttemptRepository {
    public static final Duration OBSERVATION_WINDOW = Duration.ofMinutes(15);
    public static final int CLEANUP_BATCH_SIZE = 1_000;

    public record Attempt(int failedAttempts, Instant windowStartedAt, Instant blockedUntil) {}

    private final JdbcTemplate jdbc;

    public LoginAttemptRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // Use the same database collation and case conversion as UserRepository.findByEmailIgnoreCase.
    public String normalizeEmail(String email) {
        return jdbc.queryForObject("SELECT lower(?)", String.class, email.trim());
    }

    // Keep the lock until the caller has persisted the authentication outcome.
    @Transactional(propagation = Propagation.MANDATORY)
    public Attempt lockOrCreate(byte[] key) {
        while (true) {
            jdbc.update("""
                    INSERT INTO login_attempts (attempt_key, failed_attempts) VALUES (?, 0)
                    ON CONFLICT (attempt_key) DO NOTHING
                    """, key);
            var rows = jdbc.query("""
                    SELECT failed_attempts, window_started_at, blocked_until
                    FROM login_attempts WHERE attempt_key = ? FOR UPDATE
                    """, (rs, row) -> new Attempt(rs.getInt("failed_attempts"),
                    instant(rs.getTimestamp("window_started_at")), instant(rs.getTimestamp("blocked_until"))), key);
            if (!rows.isEmpty()) return rows.getFirst();
            // A successful login or cleanup deleted the conflicting row before SELECT.
        }
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void update(byte[] key, Attempt attempt) {
        int changed = jdbc.update("""
                UPDATE login_attempts SET failed_attempts = ?, window_started_at = ?, blocked_until = ?
                WHERE attempt_key = ?
                """, attempt.failedAttempts(), timestamp(attempt.windowStartedAt()), timestamp(attempt.blockedUntil()), key);
        if (changed != 1) throw new IncorrectUpdateSemanticsDataAccessException("Missing login attempt row");
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void reset(byte[] key) {
        update(key, new Attempt(0, null, null));
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void delete(byte[] key) {
        int changed = jdbc.update("DELETE FROM login_attempts WHERE attempt_key = ?", key);
        if (changed != 1) throw new IncorrectUpdateSemanticsDataAccessException("Missing login attempt row");
    }

    @Transactional
    public int deleteExpired(Instant now) {
        Timestamp cutoff = Timestamp.from(now.minus(OBSERVATION_WINDOW));
        Timestamp current = Timestamp.from(now);
        return jdbc.update("""
                WITH expired AS (
                    SELECT attempt_key FROM login_attempts
                    WHERE (blocked_until IS NULL AND (window_started_at IS NULL OR window_started_at <= ?))
                       OR blocked_until <= ?
                    ORDER BY window_started_at NULLS FIRST, attempt_key
                    LIMIT ? FOR UPDATE SKIP LOCKED
                )
                DELETE FROM login_attempts a USING expired e
                WHERE a.attempt_key = e.attempt_key
                  AND ((a.blocked_until IS NULL AND (a.window_started_at IS NULL OR a.window_started_at <= ?))
                       OR a.blocked_until <= ?)
                """, cutoff, current, CLEANUP_BATCH_SIZE, cutoff, current);
    }

    private static Instant instant(Timestamp value) {
        return value == null ? null : value.toInstant();
    }

    private static Timestamp timestamp(Instant value) {
        return value == null ? null : Timestamp.from(value);
    }
}
