package se.lernia.snowy.user;

import jakarta.persistence.EntityManager;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.sql.SQLException;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.*;

@Testcontainers
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class UserSoftDeleteMigrationTests {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        var source = new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        Flyway.configure().dataSource(source).target("7").load().migrate();
        var jdbc = new JdbcTemplate(source);
        jdbc.update("INSERT INTO organizations (name) VALUES ('North'), ('South')");
        jdbc.update("""
                INSERT INTO users (organization_id, email, password_hash, first_name, last_name, role, enabled)
                VALUES (1, 'sam@example.test', 'hash', 'Sam', 'Test', 'USER', true),
                       (2, 'DELETED-1@deleted.invalid', 'hash', 'Test', 'User', 'USER', false),
                       (2, 'deleted-1-1@deleted.invalid', 'hash', 'Other', 'User', 'USER', true)
                """);
        jdbc.update("""
                INSERT INTO reports (organization_id, user_id, latitude, longitude, snow_depth_cm, image_key, ai_status)
                VALUES (1, 1, 60, 15, 5, 'report.jpg', 'PENDING')
                """);
        jdbc.update("""
                INSERT INTO measurement_requests (organization_id, requested_by, assigned_to, assignment_type,
                    source_report_id, latitude, longitude, message, status)
                VALUES (1, 1, 1, 'INDIVIDUAL', 1, 60, 15, 'Test', 'PENDING')
                """);
        jdbc.update("""
                INSERT INTO notifications (organization_id, user_id, measurement_request_id, title, message)
                VALUES (1, 1, 1, 'Test', 'Test')
                """);

        // Spring applies the remaining migrations to the populated V7 database.
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @Autowired private JdbcTemplate jdbc;
    @Autowired private UserRepository users;
    @Autowired private EntityManager entityManager;

    @Test
    void upgradeKeepsExistingAccountsAndAddsNullableTimestampWithTimeZone() {
        assertEquals("timestamp with time zone", jdbc.queryForObject("""
                SELECT data_type FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'users'
                  AND column_name = 'deleted_at' AND is_nullable = 'YES'
                """, String.class));
        assertEquals(3, jdbc.queryForObject("SELECT count(*) FROM users WHERE deleted_at IS NULL", Integer.class));
        assertTrue(users.findById(1L).orElseThrow().isEnabled());
        assertFalse(users.findById(2L).orElseThrow().isEnabled());
    }

    @Test
    void databaseRejectsActiveDeletedAccount() {
        jdbc.update("UPDATE users SET deleted_at = CURRENT_TIMESTAMP WHERE id = 2");
        var error = assertThrows(DataIntegrityViolationException.class, () ->
                jdbc.update("UPDATE users SET enabled = true WHERE id = 2"));
        SQLException cause = assertInstanceOf(SQLException.class, error.getCause());
        assertEquals("23514", cause.getSQLState());
        assertTrue(cause.getMessage().contains("ck_users_deleted_disabled"));
    }

    @Test
    void deletionAvoidsExistingAddressesReleasesEmailAndPreservesHistory() {
        User user = users.findById(1L).orElseThrow();
        user.updateAvatar("avatar.jpg", Instant.now());
        users.flush();
        Instant deleted = Instant.parse("2026-12-16T12:00:00Z");
        user.softDelete(deleted, users::existsByEmailIgnoreCase);
        users.flush();
        entityManager.clear();

        User stored = users.findById(1L).orElseThrow();
        assertEquals("deleted-1-2@deleted.invalid", stored.getEmail());
        assertEquals("DELETED-1@deleted.invalid", users.findById(2L).orElseThrow().getEmail());
        assertEquals(deleted, stored.getDeletedAt());
        assertEquals(deleted, stored.getUpdatedAt());
        assertFalse(stored.isEnabled());
        assertNull(stored.getAvatarKey());
        assertNull(stored.getAvatarUpdatedAt());
        User replacement = users.saveAndFlush(User.create(stored.getOrganization(), "SAM@example.test",
                "hash", "New", "User", Role.USER, true, deleted));
        assertNotEquals(stored.getId(), replacement.getId());
        assertNull(replacement.getDeletedAt());
        assertEquals(1, jdbc.queryForObject("""
                SELECT count(*) FROM users u
                JOIN reports r ON r.user_id = u.id AND r.organization_id = u.organization_id
                JOIN measurement_requests m ON m.source_report_id = r.id
                    AND m.requested_by = u.id AND m.assigned_to = u.id
                JOIN notifications n ON n.user_id = u.id AND n.measurement_request_id = m.id
                WHERE u.id = 1 AND u.organization_id = 1 AND r.image_key = 'report.jpg'
                """, Integer.class));
    }
}
