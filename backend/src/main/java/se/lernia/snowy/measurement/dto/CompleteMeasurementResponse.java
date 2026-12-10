package se.lernia.snowy.measurement.dto;

import se.lernia.snowy.report.dto.ReportResponse;
import se.lernia.snowy.measurement.MeasurementRequestStatus;
import static se.lernia.snowy.api.validation.ApiLimits.requireResponse;

public record CompleteMeasurementResponse(MeasurementRequestResponse measurementRequest, ReportResponse report) {
    public CompleteMeasurementResponse {
        requireResponse(measurementRequest != null && report != null);
        requireResponse(measurementRequest.status() == MeasurementRequestStatus.COMPLETED
                && report.id().equals(measurementRequest.resultReportId())
                && report.organizationId().equals(measurementRequest.organizationId())
                && report.userId().equals(measurementRequest.assignedTo()));
    }
}
