package se.lernia.snowy.report;

import java.math.BigDecimal;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import se.lernia.snowy.security.CurrentUser;

public interface FilteredReports {
    Page<Report> findVisible(CurrentUser user, ReportFilters filters, Pageable pageable);

    SnowDepthTotals sumVisibleSnowDepth(CurrentUser user, ReportFilters filters);

    record SnowDepthTotals(BigDecimal sum, long count) { }
}
