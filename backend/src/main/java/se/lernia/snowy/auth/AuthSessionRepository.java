package se.lernia.snowy.auth;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

@Repository
@Transactional(propagation = Propagation.MANDATORY)
public class AuthSessionRepository {
    public static final int CLEANUP_BATCH_SIZE = 1_000;

    public record Session(UUID id, long userId, Instant createdAt, Instant expiresAt,
                          Instant lastRefreshedAt, Instant revokedAt) {}

    private static final RowMapper<Session> SESSION = (rs, row) -> new Session(
            rs.getObject("id", UUID.class), rs.getLong("user_id"),
            rs.getTimestamp("created_at").toInstant(), rs.getTimestamp("expires_at").toInstant(),
            instant(rs.getTimestamp("last_refreshed_at")), instant(rs.getTimestamp("revoked_at")));

    private final JdbcTemplate jdbc;

    public AuthSessionRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static Instant instant(Timestamp value) {
        return value == null ? null : value.toInstant();
    }

    // Sample after lock acquisition, never at transaction start.
    public Instant databaseTime() {
        return jdbc.queryForObject("SELECT clock_timestamp()", Timestamp.class).toInstant();
    }

    // Take these locks after any login counter or admin guard. Read fresh values even
    // if the enclosing transaction already has a managed User from before BCrypt.
    public boolean lockOwner(long userId, String verifiedPasswordHash) {
        var organizations = jdbc.query("""
                SELECT id, enabled FROM organizations
                WHERE id = (SELECT organization_id FROM users WHERE id = ?) FOR SHARE
                """, (rs, row) -> new OrganizationState(rs.getLong("id"), rs.getBoolean("enabled")), userId);
        if (organizations.isEmpty()) return false;
        var organization = organizations.getFirst();
        return jdbc.query("""
                SELECT enabled, deleted_at, password_hash FROM users
                WHERE id = ? AND organization_id = ? FOR UPDATE
                """, (rs, row) -> organization.enabled() && rs.getBoolean("enabled")
                && rs.getTimestamp("deleted_at") == null
                && (verifiedPasswordHash == null || verifiedPasswordHash.equals(rs.getString("password_hash"))),
                userId, organization.id()).stream().findFirst().orElse(false);
    }

    private record OrganizationState(long id, boolean enabled) {}

    // Callers acquire the applicable guard, organization and user locks before session writes.
    public Session create(UUID id, long userId, byte[] hash) {
        return jdbc.queryForObject("""
                WITH t AS (SELECT clock_timestamp() AS ts)
                INSERT INTO auth_sessions (id, user_id, refresh_token_hash, created_at, expires_at)
                SELECT ?, ?, ?, ts, ts + INTERVAL '120 hours' FROM t
                RETURNING *
                """, SESSION, id, userId, hash);
    }

    @Transactional(readOnly = true)
    public boolean permits(UUID id, long userId, Instant tokenExpiry) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT FROM auth_sessions
                    WHERE id = ? AND user_id = ? AND revoked_at IS NULL
                      AND clock_timestamp() < LEAST(expires_at, CAST(? AS timestamptz)))
                """, Boolean.class, id, userId, Timestamp.from(tokenExpiry)));
    }

    public Optional<Session> find(UUID id) {
        return jdbc.query("SELECT * FROM auth_sessions WHERE id = ?", SESSION, id).stream().findFirst();
    }

    // Preliminary lookup only. Repeat under the session lock to detect concurrent rotation.
    public Optional<Session> findCurrent(byte[] hash) {
        return jdbc.query("SELECT * FROM auth_sessions WHERE refresh_token_hash = ?", SESSION, hash)
                .stream().findFirst();
    }

    public Optional<Session> findUsed(byte[] hash) {
        return jdbc.query("""
                SELECT s.* FROM used_refresh_tokens u JOIN auth_sessions s ON s.id = u.session_id
                WHERE u.token_hash = ?
                """, SESSION, hash).stream().findFirst();
    }

    public Optional<Session> lock(long userId, UUID id) {
        return jdbc.query("SELECT * FROM auth_sessions WHERE user_id = ? AND id = ? FOR UPDATE",
                SESSION, userId, id).stream().findFirst();
    }

    public Optional<Session> lockForRevokingOthers(long userId, UUID retainedId) {
        return jdbc.query("""
                SELECT * FROM auth_sessions WHERE user_id = ? AND revoked_at IS NULL
                ORDER BY id FOR UPDATE
                """, SESSION, userId).stream().filter(row -> row.id().equals(retainedId)).findFirst();
    }

    public boolean rotate(long userId, UUID id, byte[] expectedHash, byte[] nextHash) {
        if (lock(userId, id).isEmpty()) return false;
        return jdbc.update("""
                WITH t AS (SELECT clock_timestamp() AS ts), rotated AS (
                    UPDATE auth_sessions SET refresh_token_hash = ?, last_refreshed_at = t.ts FROM t
                    WHERE id = ? AND refresh_token_hash = ? AND refresh_token_hash <> ?
                      AND revoked_at IS NULL AND expires_at > t.ts
                      AND NOT EXISTS (SELECT FROM used_refresh_tokens WHERE token_hash = ?)
                    RETURNING id, last_refreshed_at
                )
                INSERT INTO used_refresh_tokens (token_hash, session_id, used_at)
                SELECT ?, id, last_refreshed_at FROM rotated
                """, nextHash, id, expectedHash, nextHash, nextHash, expectedHash) == 1;
    }

    public boolean revoke(long userId, UUID id) {
        if (lock(userId, id).isEmpty()) return false;
        return jdbc.update("""
                UPDATE auth_sessions SET revoked_at = clock_timestamp()
                WHERE id = ? AND revoked_at IS NULL
                """, id) == 1;
    }

    public int revokeAll(long userId) {
        return revokeAllExcept(userId, null);
    }

    public int revokeAllExcept(long userId, UUID retainedId) {
        return jdbc.update("""
                WITH locked AS MATERIALIZED (
                    SELECT id FROM auth_sessions
                    WHERE user_id = ? AND revoked_at IS NULL AND id IS DISTINCT FROM CAST(? AS uuid)
                    ORDER BY id FOR UPDATE
                )
                UPDATE auth_sessions SET revoked_at = clock_timestamp()
                WHERE id IN (SELECT id FROM locked)
                """, userId, retainedId);
    }

    @Transactional
    public int deleteExpired() {
        return jdbc.update("""
                WITH cutoff AS (SELECT clock_timestamp() AS ts), expired AS (
                    SELECT id FROM auth_sessions WHERE expires_at <= (SELECT ts FROM cutoff)
                    ORDER BY expires_at, id LIMIT ? FOR UPDATE SKIP LOCKED
                )
                DELETE FROM auth_sessions s USING expired e
                WHERE s.id = e.id AND s.expires_at <= clock_timestamp()
                """, CLEANUP_BATCH_SIZE);
    }
}
