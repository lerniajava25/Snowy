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

    Report save(Report report);

    Page<Report> findAllByOrganizationIdAndDeletedAtIsNull(Long organizationId, Pageable pageable);

    Page<Report> findAllByOrganizationIdAndUserIdAndDeletedAtIsNull(Long organizationId, Long userId, Pageable pageable);

    Optional<Report> findByIdAndOrganizationIdAndDeletedAtIsNull(Long id, Long organizationId);

    List<Report> findAllByOrganizationIdAndDeletedAtIsNull(Long organizationId);

    List<Report> findAllByOrganizationIdAndUserIdAndDeletedAtIsNull(Long organizationId, Long userId);
}
