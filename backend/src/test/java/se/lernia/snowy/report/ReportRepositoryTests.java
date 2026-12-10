package se.lernia.snowy.report;

import java.math.BigDecimal;
import java.sql.Savepoint;
import java.time.Instant;
import java.util.UUID;
import java.util.stream.Stream;

import jakarta.persistence.EntityManager;
import jakarta.persistence.OptimisticLockException;

import org.hibernate.Session;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.Arguments;
import org.postgresql.util.PSQLException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.jdbc.core.JdbcTemplate;
import se.lernia.snowy.support.IsolatedPostgresTest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@IsolatedPostgresTest
class ReportRepositoryTests {

    @Autowired private ReportRepository reports;
    @Autowired private EntityManager entityManager;
    @Autowired private JdbcTemplate jdbc;

    private Long organizationId;
    private Long userId;
    private Long otherOrganizationId;
    private Long otherUserId;

    @BeforeEach
    void createFixtures() {
        assertThat(jdbc.queryForObject("select current_database()", String.class))
                .isEqualTo("snowy_report_test");
        organizationId = createOrganization();
        otherOrganizationId = createOrganization();
        userId = createUser(organizationId);
        otherUserId = createUser(otherOrganizationId);
    }

    private Long createOrganization() {
        return jdbc.queryForObject("insert into organizations (name) values (?) returning id",
                Long.class, "Synthetic report test");
    }

    private Long createUser(Long organization) {
        return jdbc.queryForObject("""
                insert into users (organization_id, email, password_hash, first_name, last_name, role)
                values (?, ?, 'not-a-real-password-hash', 'Synthetic', 'Fixture', 'USER') returning id
                """, Long.class, organization, UUID.randomUUID() + "@example.invalid");
    }

    private Report newReport() {
        return new Report(organizationId, userId, 59.3293, 18.0686,
                new BigDecimal("12.34"), "synthetic/report.jpg");
    }

    private Report reload(Report report) {
        reports.save(report);
        entityManager.flush();
        entityManager.clear();
        return reports.findByIdAndOrganizationIdAndDeletedAtIsNull(report.getId(), organizationId)
                .orElseThrow();
    }

    @Test
    void persistsRequiredFieldsAndNullOptionalFields() {
        Report report = reload(newReport());
        assertThat(report.getId()).isPositive();
        assertThat(report.getOrganizationId()).isEqualTo(organizationId);
        assertThat(report.getUserId()).isEqualTo(userId);
        assertThat(report.getLatitude()).isEqualTo(59.3293);
        assertThat(report.getLongitude()).isEqualTo(18.0686);
        assertThat(report.getSnowDepthCm()).isEqualTo(new BigDecimal("12.34"));
        assertThat(report.getImageKey()).isEqualTo("synthetic/report.jpg");
        assertThat(report.getAiStatus()).isEqualTo(AiStatus.PENDING);
        assertThat(report.getVersion()).isZero();
        assertThat(report.getCreatedAt()).isNotNull().isEqualTo(report.getUpdatedAt());
        assertThat(report.getDescription()).isNull();
        assertThat(report.getSurfaceType()).isNull();
        assertThat(report.getConfirmedAt()).isNull();
        assertThat(report.getAiSurfaceType()).isNull();
        assertThat(report.getAiAnalysis()).isNull();
        assertThat(report.getAiModel()).isNull();
        assertThat(report.getAiAnalyzedAt()).isNull();
        assertThat(report.getDeletedAt()).isNull();
    }

    static Stream<Arguments> invalidUpdates() {
        return Stream.of(
                Arguments.of("surface_type = 'ICE'", "23514", "ck_reports_confirmation", null),
                Arguments.of("ai_status = 'COMPLETED'", "23514", "ck_reports_ai_completion", null));
    }

    @ParameterizedTest
    @MethodSource("invalidUpdates")
    void databaseRejectsInvalidValues(String assignment, String state, String constraint, String column) {
        Report report = reload(newReport());
        assertRejected("update reports set " + assignment + " where id = " + report.getId(),
                state, constraint, column);
    }

    private void assertRejected(String sql, String state, String constraint, String column) {
        entityManager.unwrap(Session.class).doWork(connection -> {
            Savepoint savepoint = connection.setSavepoint();
            try (var statement = connection.createStatement()) {
                assertThatThrownBy(() -> statement.executeUpdate(sql))
                        .isInstanceOfSatisfying(PSQLException.class, exception -> {
                            assertThat(exception.getSQLState()).isEqualTo(state);
                            assertThat(exception.getServerErrorMessage()).isNotNull();
                            assertThat(exception.getServerErrorMessage().getConstraint()).isEqualTo(constraint);
                            assertThat(exception.getServerErrorMessage().getColumn()).isEqualTo(column);
                        });
            } finally {
                connection.rollback(savepoint);
                connection.releaseSavepoint(savepoint);
            }
        });
    }

    @Test
    void enforcesOrganizationUserForeignKeyAndRestrictiveDeletion() {
        Report report = reload(newReport());
        assertRejected("update reports set user_id = " + otherUserId + " where id = " + report.getId(),
                "23503", "fk_reports_organization_user", null);
        assertRejected("delete from users where id = " + userId,
                "23503", "fk_reports_organization_user", null);
        // Organization deletion can be rejected by users first. Inspect both report FKs directly.
        assertThat(jdbc.queryForMap("""
                select pg_get_constraintdef(oid) as definition, confdeltype::text as deletion
                from pg_constraint where conrelid = 'reports'::regclass
                and conname = 'fk_reports_organization'
                """))
                .containsEntry("definition", "FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE RESTRICT")
                .containsEntry("deletion", "r");
        assertThat(jdbc.queryForObject("""
                select pg_get_constraintdef(oid) from pg_constraint
                where conrelid = 'reports'::regclass and conname = 'fk_reports_organization_user'
                """, String.class))
                .isEqualTo("FOREIGN KEY (organization_id, user_id) REFERENCES users(organization_id, id) ON DELETE RESTRICT");
    }

    @Test
    void updatesTimestampInDatabaseWithoutChangingCreationTime() {
        Report report = reload(newReport());
        Instant old = Instant.parse("2000-01-01T00:00:00Z");
        jdbc.update("update reports set created_at = ?, updated_at = ? where id = ?",
                java.sql.Timestamp.from(old), java.sql.Timestamp.from(old), report.getId());
        entityManager.clear();
        report = reports.findByIdAndOrganizationIdAndDeletedAtIsNull(report.getId(), organizationId).orElseThrow();
        assertThat(report.getCreatedAt()).isEqualTo(old);
        assertThat(report.getUpdatedAt()).isEqualTo(old);
        report.setDescription("Timestamp update");
        Report loaded = reload(report);
        assertThat(loaded.getCreatedAt()).isEqualTo(old);
        assertThat(loaded.getUpdatedAt()).isNotEqualTo(old);
        assertThat(loaded.getVersion()).isEqualTo(1L);
    }

}
