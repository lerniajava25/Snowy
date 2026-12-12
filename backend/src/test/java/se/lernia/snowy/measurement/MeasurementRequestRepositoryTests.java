package se.lernia.snowy.measurement;

import java.util.UUID;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.jdbc.core.JdbcTemplate;
import se.lernia.snowy.support.IsolatedPostgresTest;
import se.lernia.snowy.security.*;
import se.lernia.snowy.user.Role;
import static org.assertj.core.api.Assertions.*;
import static se.lernia.snowy.measurement.AssignmentType.*;

@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@IsolatedPostgresTest
class MeasurementRequestRepositoryTests {
    @Autowired MeasurementRequestRepository requests;
    @Autowired EntityManager em;
    @Autowired JdbcTemplate jdbc;
    Long organization, otherOrganization, user, otherUser, foreignUser;
    CurrentUser identity;

    @BeforeEach void setup() {
        assertThat(jdbc.queryForObject("select current_database()", String.class)).isEqualTo("snowy_report_test");
        organization = organization();
        otherOrganization = organization();
        user = user(organization);
        otherUser = user(organization);
        foreignUser = user(otherOrganization);
        identity = new CurrentUser(user, organization, Role.USER);
    }

    Long organization() {
        return jdbc.queryForObject("insert into organizations (name) values ('Synthetic measurement test') returning id", Long.class);
    }
    Long user(Long org) {
        return jdbc.queryForObject("""
                insert into users (organization_id, email, password_hash, first_name, last_name, role)
                values (?, ?, 'synthetic', 'Test', 'User', 'USER') returning id
                """, Long.class, org, UUID.randomUUID() + "@example.invalid");
    }
    MeasurementRequest create(Long org, Long requester, Long assignee, AssignmentType type) {
        var request = requests.save(new MeasurementRequest(org, requester, assignee, type, null, 59.0, 18.0, "Mät"));
        em.flush();
        return request;
    }
    Long report(Long org, Long author) {
        return jdbc.queryForObject("""
                insert into reports (organization_id, user_id, latitude, longitude, snow_depth_cm, image_key, ai_status)
                values (?, ?, 59, 18, 1, 'synthetic/image', 'PENDING') returning id
                """, Long.class, org, author);
    }

    @Test void persistsAndMapsAllFieldsIncludingDeletedReportReferences() {
        Long source = report(organization, user), result = report(organization, user);
        var request = requests.save(new MeasurementRequest(organization, otherUser, user, INDIVIDUAL, source, 59.0, 18.0, "Mät"));
        em.flush();
        jdbc.update("""
                update measurement_requests set status = 'COMPLETED', result_report_id = ?, completed_at = current_timestamp
                where id = ?
                """, result, request.getId());
        jdbc.update("update reports set deleted_at = current_timestamp where id in (?, ?)", source, result);
        em.clear();
        var loaded = requests.findVisibleById(identity, request.getId()).orElseThrow();
        var dto = new MeasurementRequestMapper().toResponse(loaded);
        assertThat(dto.id()).isEqualTo(request.getId());
        assertThat(dto.organizationId()).isEqualTo(organization);
        assertThat(dto.requestedBy()).isEqualTo(otherUser);
        assertThat(dto.assignedTo()).isEqualTo(user);
        assertThat(dto.assignmentType()).isEqualTo(INDIVIDUAL);
        assertThat(dto.sourceReportId()).isEqualTo(source);
        assertThat(dto.resultReportId()).isEqualTo(result);
        assertThat(dto.status()).isEqualTo(MeasurementRequestStatus.COMPLETED);
        assertThat(dto.latitude()).isEqualTo(59.0);
        assertThat(dto.longitude()).isEqualTo(18.0);
        assertThat(dto.message()).isEqualTo("Mät");
        assertThat(dto.createdAt()).isNotNull();
        assertThat(dto.updatedAt()).isNotNull();
        assertThat(dto.completedAt()).isNotNull();
    }

    @Test void databaseRejectsCrossOrganizationReferences() {
        var request = create(organization, user, null, BROADCAST);
        Long foreignReport = report(otherOrganization, foreignUser);
        for (String column : new String[]{"requested_by", "assigned_to", "source_report_id", "result_report_id"}) {
            Long reference = column.endsWith("report_id") ? foreignReport : foreignUser;
            // Each failed statement is isolated so all FK checks run in the test transaction.
            em.unwrap(org.hibernate.Session.class).doWork(connection -> {
                var savepoint = connection.setSavepoint();
                try (var statement = connection.prepareStatement("update measurement_requests set " + column + " = ?"
                        + (column.equals("assigned_to") ? ", status = 'IN_PROGRESS'" : "")
                        + (column.equals("result_report_id") ? ", status = 'COMPLETED', assigned_to = " + user + ", completed_at = current_timestamp" : "")
                        + " where id = ?")) {
                    statement.setLong(1, reference);
                    statement.setLong(2, request.getId());
                    assertThatThrownBy(statement::executeUpdate).isInstanceOf(java.sql.SQLException.class)
                            .satisfies(e -> assertThat(((java.sql.SQLException) e).getSQLState()).isEqualTo("23503"));
                } finally {
                    connection.rollback(savepoint);
                    connection.releaseSavepoint(savepoint);
                }
            });
        }
    }

    @Test void databaseEnforcesAssignmentCompletionAndCoordinateConstraints() {
        var request = create(organization, user, null, BROADCAST);
        for (String change : new String[]{
                "assignment_type = 'INDIVIDUAL'",
                "assigned_to = " + user,
                "status = 'IN_PROGRESS'",
                "status = 'COMPLETED'",
                "completed_at = current_timestamp",
                "latitude = 'NaN'::double precision",
                "longitude = 'Infinity'::double precision"}) {
            em.unwrap(org.hibernate.Session.class).doWork(connection -> {
                var savepoint = connection.setSavepoint();
                try (var statement = connection.prepareStatement("update measurement_requests set " + change + " where id = ?")) {
                    statement.setLong(1, request.getId());
                    assertThatThrownBy(statement::executeUpdate).isInstanceOf(java.sql.SQLException.class)
                            .satisfies(e -> assertThat(((java.sql.SQLException) e).getSQLState()).isEqualTo("23514"));
                } finally {
                    connection.rollback(savepoint);
                    connection.releaseSavepoint(savepoint);
                }
            });
        }
    }
}
