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

    @ParameterizedTest
    @EnumSource(SurfaceType.class)
    void mapsEverySurfaceTypeAsString(SurfaceType surface) {
        Report report = newReport();
        Instant timestamp = Instant.parse("2026-12-01T10:00:00Z");
        report.setSurfaceType(surface);
        report.setConfirmedAt(timestamp);
        report.setAiSurfaceType(surface);
        report.setAiAnalyzedAt(timestamp);
        report.setAiStatus(AiStatus.COMPLETED);
        report.setDescription("Synthetic description");
        report.setAiAnalysis("Synthetic analysis\n".repeat(200));
        report.setAiModel("synthetic-model");
        Report loaded = reload(report);
        assertThat(loaded.getSurfaceType()).isEqualTo(surface);
        assertThat(loaded.getAiSurfaceType()).isEqualTo(surface);
        assertThat(loaded.getConfirmedAt()).isEqualTo(timestamp);
        assertThat(loaded.getAiAnalyzedAt()).isEqualTo(timestamp);
        assertThat(loaded.getDescription()).isEqualTo(report.getDescription());
        assertThat(loaded.getAiAnalysis()).isEqualTo(report.getAiAnalysis());
        assertThat(loaded.getAiModel()).isEqualTo(report.getAiModel());
        assertThat(jdbc.queryForMap("select surface_type, ai_surface_type from reports where id = ?", report.getId()))
                .containsEntry("surface_type", surface.name()).containsEntry("ai_surface_type", surface.name());
    }

    @ParameterizedTest
    @EnumSource(AiStatus.class)
    void mapsEveryAiStatusAndAllowsIndependentHumanConfirmation(AiStatus status) {
        Report report = newReport();
        report.setAiStatus(status);
        report.setSurfaceType(SurfaceType.UNKNOWN);
        report.setConfirmedAt(Instant.now());
        if (status == AiStatus.COMPLETED) {
            report.setAiSurfaceType(SurfaceType.ICE);
            report.setAiAnalyzedAt(Instant.now());
        }
        assertThat(reload(report).getAiStatus()).isEqualTo(status);
        assertThat(jdbc.queryForObject("select ai_status from reports where id = ?", String.class, report.getId()))
                .isEqualTo(status.name());
    }

    @Test
    void scopesAllReadsAndExcludesSoftDeletedReports() {
        Report own = reports.save(newReport());
        Long colleagueId = createUser(organizationId);
        Report colleague = reports.save(new Report(organizationId, colleagueId, 0.0, 0.0,
                BigDecimal.ZERO, "synthetic/colleague.png"));
        Report foreign = reports.save(new Report(otherOrganizationId, otherUserId, 0.0, 0.0,
                BigDecimal.ZERO, "synthetic/foreign.webp"));
        Report deleted = newReport();
        deleted.setDeletedAt(Instant.parse("2026-12-01T10:00:00Z"));
        reports.save(deleted);
        entityManager.flush();
        entityManager.clear();
        assertThat(reports.findByIdAndOrganizationIdAndDeletedAtIsNull(foreign.getId(), organizationId)).isEmpty();
        assertThat(reports.findByIdAndOrganizationIdAndDeletedAtIsNull(deleted.getId(), organizationId)).isEmpty();
        assertThat(reports.findAllByOrganizationIdAndDeletedAtIsNull(organizationId))
                .extracting(Report::getId).containsExactlyInAnyOrder(own.getId(), colleague.getId());
        assertThat(reports.findAllByOrganizationIdAndUserIdAndDeletedAtIsNull(organizationId, userId))
                .extracting(Report::getId).containsExactly(own.getId());
        assertThat(reports.findAllByOrganizationIdAndUserIdAndDeletedAtIsNull(organizationId, otherUserId)).isEmpty();
        assertThat(entityManager.find(Report.class, deleted.getId()).getDeletedAt()).isEqualTo(deleted.getDeletedAt());
    }

    @Test
    void incrementsVersionAndRejectsStaleUpdate() {
        Report stale = reload(newReport());
        Instant createdAt = stale.getCreatedAt();
        entityManager.detach(stale);
        Report current = reports.findByIdAndOrganizationIdAndDeletedAtIsNull(stale.getId(), organizationId).orElseThrow();
        current.setDescription("Winning update");
        entityManager.flush();
        assertThat(current.getVersion()).isEqualTo(1L);
        assertThat(current.getCreatedAt()).isEqualTo(createdAt);
        assertThat(current.getUpdatedAt()).isAfterOrEqualTo(createdAt);
        entityManager.clear();
        stale.setDescription("Stale update");
        assertThatThrownBy(() -> {
            entityManager.merge(stale);
            entityManager.flush();
        }).isInstanceOf(OptimisticLockException.class);
        assertThat(jdbc.queryForObject("select description from reports where id = ?", String.class, stale.getId()))
                .isEqualTo("Winning update");
    }

    static Stream<Arguments> invalidUpdates() {
        Stream<Arguments> nulls = Stream.of("organization_id", "user_id", "latitude", "longitude",
                "snow_depth_cm", "image_key", "ai_status", "created_at", "updated_at", "version")
                .map(column -> Arguments.of(column + " = null", "23502", null, column));
        Stream<Arguments> checks = Stream.of(
                new String[]{"latitude = -91", "ck_reports_latitude"},
                new String[]{"latitude = 91", "ck_reports_latitude"},
                new String[]{"latitude = 'NaN'", "ck_reports_latitude"},
                new String[]{"latitude = 'Infinity'", "ck_reports_latitude"},
                new String[]{"longitude = -181", "ck_reports_longitude"},
                new String[]{"longitude = 181", "ck_reports_longitude"},
                new String[]{"longitude = 'NaN'", "ck_reports_longitude"},
                new String[]{"longitude = '-Infinity'", "ck_reports_longitude"},
                new String[]{"snow_depth_cm = -0.01", "ck_reports_snow_depth"},
                new String[]{"snow_depth_cm = 'NaN'", "ck_reports_snow_depth"},
                new String[]{"image_key = '   '", "ck_reports_image_key"},
                new String[]{"surface_type = 'INVALID', confirmed_at = current_timestamp", "ck_reports_surface_type"},
                new String[]{"ai_surface_type = 'INVALID'", "ck_reports_ai_surface_type"},
                new String[]{"ai_status = 'INVALID'", "ck_reports_ai_status"},
                new String[]{"surface_type = 'ICE'", "ck_reports_confirmation"},
                new String[]{"confirmed_at = current_timestamp", "ck_reports_confirmation"},
                new String[]{"ai_status = 'COMPLETED'", "ck_reports_ai_completion"},
                new String[]{"ai_status = 'COMPLETED', ai_surface_type = 'ICE'", "ck_reports_ai_completion"},
                new String[]{"ai_status = 'COMPLETED', ai_analyzed_at = current_timestamp", "ck_reports_ai_completion"},
                new String[]{"version = -1", "ck_reports_version"})
                .map(pair -> Arguments.of(pair[0], "23514", pair[1], null));
        Stream<Arguments> storage = Stream.of(
                Arguments.of("snow_depth_cm = 10000", "22003", null, null),
                Arguments.of("snow_depth_cm = 'Infinity'", "22003", null, null),
                Arguments.of("description = repeat('x', 1001)", "22001", null, null),
                Arguments.of("image_key = repeat('x', 501)", "22001", null, null),
                Arguments.of("ai_model = repeat('x', 101)", "22001", null, null),
                Arguments.of("user_id = -1", "23503", "fk_reports_organization_user", null));
        return Stream.concat(Stream.concat(nulls, checks), storage);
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
    void acceptsStorageBoundaries() {
        Report report = newReport();
        report.setLatitude(-90.0);
        report.setLongitude(-180.0);
        report.setSnowDepthCm(BigDecimal.ZERO.setScale(2));
        report = reload(report);
        assertThat(report.getSnowDepthCm()).isEqualTo(new BigDecimal("0.00"));
        report.setLatitude(90.0);
        report.setLongitude(180.0);
        report.setSnowDepthCm(new BigDecimal("9999.99"));
        report.setDescription("d".repeat(1000));
        report.setImageKey("i".repeat(500));
        report.setAiModel("m".repeat(100));
        Report loaded = reload(report);
        assertThat(loaded.getSnowDepthCm()).isEqualTo(new BigDecimal("9999.99"));
        assertThat(loaded.getLatitude()).isEqualTo(90.0);
        assertThat(loaded.getLongitude()).isEqualTo(180.0);
        assertThat(loaded.getDescription()).hasSize(1000);
        assertThat(loaded.getImageKey()).hasSize(500);
        assertThat(loaded.getAiModel()).hasSize(100);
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

    @Test
    void keepsAiAndHumanClassificationIndependentAndClearsOptionalFields() {
        Report report = newReport();
        report.setAiSurfaceType(SurfaceType.ICE);
        report.setAiAnalyzedAt(Instant.parse("2026-01-01T00:00:00Z"));
        report.setAiStatus(AiStatus.COMPLETED);
        report = reload(report);
        assertThat(report.getAiSurfaceType()).isEqualTo(SurfaceType.ICE);
        assertThat(report.getSurfaceType()).isNull();
        assertThat(report.getConfirmedAt()).isNull();

        report.setSurfaceType(SurfaceType.SLUSH);
        report.setConfirmedAt(Instant.parse("2026-01-02T00:00:00Z"));
        report.setDescription("Synthetic description");
        report.setAiAnalysis("Synthetic analysis");
        report.setAiModel("synthetic-model");
        report = reload(report);
        assertThat(report.getSurfaceType()).isEqualTo(SurfaceType.SLUSH);
        assertThat(report.getAiSurfaceType()).isEqualTo(SurfaceType.ICE);
        assertThat(report.getDescription()).isNotNull();
        assertThat(report.getAiAnalysis()).isNotNull();
        assertThat(report.getAiModel()).isNotNull();
        assertThat(report.getConfirmedAt()).isNotNull();
        assertThat(report.getAiAnalyzedAt()).isNotNull();
        report.setDeletedAt(Instant.parse("2026-01-03T00:00:00Z"));
        entityManager.flush();
        entityManager.clear();
        report = entityManager.find(Report.class, report.getId());
        assertThat(report.getDeletedAt()).isNotNull();

        // Persistence capability only; this does not introduce a restore operation.
        report.setDeletedAt(null);
        report.setSurfaceType(null);
        report.setConfirmedAt(null);
        report.setDescription(null);
        report.setAiSurfaceType(null);
        report.setAiAnalyzedAt(null);
        report.setAiAnalysis(null);
        report.setAiModel(null);
        report.setAiStatus(AiStatus.PENDING);
        report = reload(report);
        assertThat(report.getSurfaceType()).isNull();
        assertThat(report.getConfirmedAt()).isNull();
        assertThat(report.getDescription()).isNull();
        assertThat(report.getAiSurfaceType()).isNull();
        assertThat(report.getAiAnalyzedAt()).isNull();
        assertThat(report.getAiAnalysis()).isNull();
        assertThat(report.getAiModel()).isNull();
        assertThat(report.getDeletedAt()).isNull();
    }

    @Test
    void enumsContainExactlyTheApprovedValues() {
        assertThat(SurfaceType.values()).extracting(Enum::name).containsExactlyInAnyOrder(
                "LOOSE_SNOW", "PACKED_SNOW", "SLUSH", "ICE", "WET_ASPHALT", "DRY_ASPHALT", "UNKNOWN");
        assertThat(AiStatus.values()).extracting(Enum::name).containsExactlyInAnyOrder(
                "PENDING", "PROCESSING", "COMPLETED", "FAILED");
    }
}
