package se.lernia.snowy.report;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import se.lernia.snowy.security.CurrentUser;

public interface FilteredReports {
    Page<Report> findVisible(CurrentUser user, ReportFilters filters, Pageable pageable);
}
