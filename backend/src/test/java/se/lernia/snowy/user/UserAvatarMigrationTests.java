package se.lernia.snowy.user;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import java.sql.SQLException;

import static org.junit.jupiter.api.Assertions.*;

@Testcontainers
class UserAvatarMigrationTests {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17");
    private static JdbcTemplate jdbc;

    @BeforeAll
    static void migrateExistingUser() {
        var source = new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        jdbc = new JdbcTemplate(source);
        Flyway.configure().dataSource(source).target("6").load().migrate();
        jdbc.update("INSERT INTO organizations (name) VALUES ('Test')");
        insertUser("existing@example.test");
        Flyway.configure().dataSource(source).target("7").load().migrate();
    }

    private static void insertUser(String email) {
        jdbc.update("""
                INSERT INTO users (organization_id, email, password_hash, first_name, last_name, role)
                SELECT id, ?, 'hash', 'Test', 'User', 'USER' FROM organizations
                """, email);
    }

    @Test
    void existingAndNewUsersCanHaveNoAvatar() {
        insertUser("new@example.test");
        assertEquals(2, jdbc.queryForObject("""
                SELECT count(*) FROM users WHERE email IN ('existing@example.test', 'new@example.test')
                AND avatar_key IS NULL AND avatar_updated_at IS NULL
                """, Integer.class));
    }

    @Test
    void acceptsKeyAndTimestampTogether() {
        insertUser("avatar@example.test");
        assertEquals(1, jdbc.update("""
                UPDATE users SET avatar_key = 'avatar.jpg', avatar_updated_at = CURRENT_TIMESTAMP
                WHERE email = 'avatar@example.test'
                """));
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   ", "\t"})
    void rejectsTimestampWithoutNonBlankKey(String key) {
        assertAvatarConstraintViolation("avatar_updated_at = CURRENT_TIMESTAMP", key);
    }

    @Test
    void rejectsKeyWithoutTimestamp() {
        assertAvatarConstraintViolation("avatar_updated_at = NULL", "avatar.jpg");
    }

    private static void assertAvatarConstraintViolation(String timestampAssignment, String key) {
        var error = assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
                "UPDATE users SET avatar_key = ?, " + timestampAssignment + " WHERE email = 'existing@example.test'",
                key));
        SQLException cause = assertInstanceOf(SQLException.class, error.getCause());
        assertEquals("23514", cause.getSQLState());
        assertTrue(cause.getMessage().contains("ck_users_avatar"));
    }
}
