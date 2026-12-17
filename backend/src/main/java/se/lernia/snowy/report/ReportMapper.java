package se.lernia.snowy.report;

import se.lernia.snowy.ai.dto.AnalysisResponse;

import org.springframework.stereotype.Component;
import se.lernia.snowy.report.dto.CreateReportRequest;
import se.lernia.snowy.report.dto.ReportResponse;
import se.lernia.snowy.report.dto.UpdateReportRequest;

@Component
public class ReportMapper {
    public AnalysisResponse toAnalysisResponse(Report report) {
        return new AnalysisResponse(report.getId(), report.getVersion(),
                report.getAiStatus(), report.getAiSurfaceType(), report.getAiAnalysis(),
                report.getAiModel(), report.getAiAnalyzedAt());
    }

    public ReportResponse toResponse(Report report) {
        return new ReportResponse(report.getId(), report.getOrganizationId(), report.getUserId(),
                report.getLatitude(), report.getLongitude(), report.getSnowDepthCm(), report.getDescription(),
                report.getSurfaceType(), report.getConfirmedAt(), report.getAiStatus(), report.getAiSurfaceType(),
                report.getAiAnalysis(), report.getAiModel(), report.getAiAnalyzedAt(), report.getCreatedAt(),
                report.getUpdatedAt(), report.getEditedAt(), report.getVersion());
    }

    /** Identity and image key must come from the trusted service context, never a request body. */
    public Report toNewReport(CreateReportRequest request, Long organizationId, Long userId, String imageKey) {
        Report report = new Report(organizationId, userId, request.latitude(), request.longitude(),
                request.snowDepthCm(), imageKey);
        report.setDescription(request.description());
        return report;
    }

    /** The caller validates, authorizes and checks the expected version before applying metadata. */
    public void applyMetadata(UpdateReportRequest request, Report report) {
        boolean changed = request.hasLatitude() && !java.util.Objects.equals(request.getLatitude(), report.getLatitude())
                || request.hasLongitude() && !java.util.Objects.equals(request.getLongitude(), report.getLongitude())
                || request.hasSnowDepthCm() && request.getSnowDepthCm().compareTo(report.getSnowDepthCm()) != 0
                || request.hasDescription() && !java.util.Objects.equals(request.getDescription(), report.getDescription());
        if (changed) report.markEdited();
        if (request.hasLatitude()) report.setLatitude(request.getLatitude());
        if (request.hasLongitude()) report.setLongitude(request.getLongitude());
        if (request.hasSnowDepthCm()) report.setSnowDepthCm(request.getSnowDepthCm());
        if (request.hasDescription()) report.setDescription(request.getDescription());
    }
}
