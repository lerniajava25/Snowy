package se.lernia.snowy.report;

import java.math.BigDecimal;
import java.util.UUID;

import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.OptimisticLockException;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import se.lernia.snowy.support.IsolatedPostgresTest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@IsolatedPostgresTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class ReportConcurrencyTests {

    @Autowired private EntityManagerFactory factory;

    @Test
    void rejectsStaleIndependentTransactionAndPreservesCommittedWinner() {
        Long organizationId = null;
        Long reportId;
        try {
            try (EntityManager setup = factory.createEntityManager()) {
                setup.getTransaction().begin();
                try {
                    organizationId = ((Number) setup.createNativeQuery(
                            "insert into organizations (name) values ('Synthetic concurrency test') returning id")
                            .getSingleResult()).longValue();
                    Long userId = ((Number) setup.createNativeQuery("""
                            insert into users (organization_id, email, password_hash, first_name, last_name, role)
                            values (:organization, :email, 'synthetic-only', 'Synthetic', 'Concurrency', 'USER')
                            returning id
                            """).setParameter("organization", organizationId)
                            .setParameter("email", UUID.randomUUID() + "@example.invalid")
                            .getSingleResult()).longValue();
                    Report report = new Report(organizationId, userId, 0.0, 0.0,
                            BigDecimal.ZERO, "synthetic/concurrency.png");
                    setup.persist(report);
                    setup.getTransaction().commit();
                    reportId = report.getId();
                } finally {
                    rollbackIfActive(setup);
                }
            }

            try (EntityManager winner = factory.createEntityManager();
                    EntityManager stale = factory.createEntityManager()) {
                winner.getTransaction().begin();
                stale.getTransaction().begin();
                try {
                    Report winningReport = winner.find(Report.class, reportId);
                    Report staleReport = stale.find(Report.class, reportId);
                    assertThat(winningReport.getVersion()).isZero().isEqualTo(staleReport.getVersion());
                    winningReport.setDescription("Committed winner");
                    winner.getTransaction().commit();
                    staleReport.setDescription("Rejected stale writer");
                    assertThatThrownBy(stale::flush).isInstanceOf(OptimisticLockException.class);
                } finally {
                    rollbackIfActive(stale);
                    rollbackIfActive(winner);
                }
            }

            try (EntityManager reader = factory.createEntityManager()) {
                reader.getTransaction().begin();
                try {
                    Report committed = reader.find(Report.class, reportId);
                    assertThat(committed.getDescription()).isEqualTo("Committed winner");
                    assertThat(committed.getVersion()).isEqualTo(1L);
                    reader.getTransaction().commit();
                } finally {
                    rollbackIfActive(reader);
                }
            }
        } finally {
            if (organizationId != null) {
                // Only fixtures owned by this freshly generated organization are removed.
                try (EntityManager cleanup = factory.createEntityManager()) {
                    cleanup.getTransaction().begin();
                    try {
                        cleanup.createNativeQuery("delete from reports where organization_id = :id")
                                .setParameter("id", organizationId).executeUpdate();
                        cleanup.createNativeQuery("delete from users where organization_id = :id")
                                .setParameter("id", organizationId).executeUpdate();
                        cleanup.createNativeQuery("delete from organizations where id = :id")
                                .setParameter("id", organizationId).executeUpdate();
                        cleanup.getTransaction().commit();
                    } finally {
                        rollbackIfActive(cleanup);
                    }
                }
            }
        }
    }

    private static void rollbackIfActive(EntityManager manager) {
        if (manager.getTransaction().isActive()) {
            manager.getTransaction().rollback();
        }
    }
}
