package se.lernia.snowy.report;

import java.util.List;
import java.util.Optional;

import org.springframework.data.repository.Repository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

/**
 * Persistence boundary for reports. Callers must obtain organization and user IDs
 * from trusted identity and enforce permissions before saving.
 * Deliberately excludes unrestricted reads and physical deletion methods.
 */
public interface ReportRepository extends Repository<Report, Long>, FilteredReports {

    @org.springframework.data.jpa.repository.Modifying
    @org.springframework.data.jpa.repository.Query("""
            update Report r set r.aiStatus = :next, r.aiSurfaceType = :surface,
                r.aiAnalysis = :analysis, r.aiModel = :model, r.aiAnalyzedAt = :analyzedAt,
                r.updatedAt = :now, r.version = r.version + 1
            where r.id = :id and r.organizationId = :organizationId and r.version = :version
                and r.aiStatus = :expected and r.deletedAt is null and r.version < 9007199254740991
            """)
    int transitionAnalysis(Long id, Long organizationId, long version, AiStatus expected, AiStatus next,
            SurfaceType surface, String analysis, String model, java.time.Instant analyzedAt, java.time.Instant now);

    Report save(Report report);

    Page<Report> findAllByOrganizationIdAndDeletedAtIsNull(Long organizationId, Pageable pageable);

    Page<Report> findAllByOrganizationIdAndUserIdAndDeletedAtIsNull(Long organizationId, Long userId, Pageable pageable);

    Optional<Report> findByIdAndOrganizationIdAndDeletedAtIsNull(Long id, Long organizationId);

    List<Report> findAllByOrganizationIdAndDeletedAtIsNull(Long organizationId);

    List<Report> findAllByOrganizationIdAndUserIdAndDeletedAtIsNull(Long organizationId, Long userId);
}
