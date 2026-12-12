package se.lernia.snowy.report;

import java.time.Instant;
import java.util.Optional;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import se.lernia.snowy.ai.ImageAnalysisResult;

/** Internal D3 boundary, not a user-facing authorization API. Every attempt owns a short transaction. */
@Service
public class ReportAnalysisPersistence {
    private final ReportRepository reports;
    private final TransactionTemplate writes;

    public ReportAnalysisPersistence(ReportRepository reports, PlatformTransactionManager transactions) {
        this.reports = reports;
        writes = new TransactionTemplate(transactions);
        // afterCommit callbacks can still have the completed transaction's resources bound.
        writes.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    public Optional<AnalysisWork> claim(Long reportId, Long organizationId, long pendingVersion) {
        return writes.execute(status -> {
            if (reports.transitionAnalysis(reportId, organizationId, pendingVersion, AiStatus.PENDING,
                    AiStatus.PROCESSING, null, null, null, null, Instant.now()) != 1) return Optional.empty();
            Report report = reports.findByIdAndOrganizationIdAndDeletedAtIsNull(reportId, organizationId).orElseThrow();
            return Optional.of(new AnalysisWork(reportId, organizationId, report.getVersion(), report.getImageKey()));
        });
    }

    public boolean complete(AnalysisWork work, ImageAnalysisResult result) {
        Instant now = Instant.now();
        return writes.execute(status -> reports.transitionAnalysis(work.reportId(), work.organizationId(),
                work.processingVersion(), AiStatus.PROCESSING, AiStatus.COMPLETED, result.surfaceType(),
                result.analysis(), result.model(), now, now) == 1);
    }

    public boolean fail(AnalysisWork work) {
        return writes.execute(status -> reports.transitionAnalysis(work.reportId(), work.organizationId(),
                work.processingVersion(), AiStatus.PROCESSING, AiStatus.FAILED,
                null, null, null, null, Instant.now()) == 1);
    }
}
