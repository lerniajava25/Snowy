package se.lernia.snowy.measurement.dto;

import java.time.Instant;
import java.util.Objects;
import com.fasterxml.jackson.annotation.JsonInclude;
import se.lernia.snowy.measurement.*;
import static se.lernia.snowy.api.validation.ApiLimits.*;
import static se.lernia.snowy.api.validation.CodePointLengthValidator.validLength;

@JsonInclude(JsonInclude.Include.ALWAYS)
public record MeasurementRequestResponse(
        Long id, Long organizationId, Long requestedBy, Long assignedTo, AssignmentType assignmentType,
        Long sourceReportId, Long resultReportId, Double latitude, Double longitude, String message,
        MeasurementRequestStatus status, Instant createdAt, Instant updatedAt, Instant completedAt) {
    public MeasurementRequestResponse {
        requireResponse(validId(id) && validId(organizationId) && validId(requestedBy));
        requireResponse(assignedTo == null || validId(assignedTo));
        requireResponse(sourceReportId == null || validId(sourceReportId));
        requireResponse(resultReportId == null || validId(resultReportId));
        requireResponse(latitude != null && Double.isFinite(latitude) && latitude >= -90 && latitude <= 90);
        requireResponse(longitude != null && Double.isFinite(longitude) && longitude >= -180 && longitude <= 180);
        requireResponse(message != null && !message.isBlank() && validLength(message, 1000));
        requireResponse(assignmentType != null && status != null && createdAt != null && updatedAt != null);
        requireResponse(assignmentType != AssignmentType.INDIVIDUAL || assignedTo != null);
        requireResponse(assignmentType != AssignmentType.BROADCAST || status != MeasurementRequestStatus.PENDING || assignedTo == null);
        requireResponse(status != MeasurementRequestStatus.IN_PROGRESS || assignedTo != null);
        requireResponse(status == MeasurementRequestStatus.COMPLETED
                ? assignedTo != null && resultReportId != null && completedAt != null
                : resultReportId == null && completedAt == null);
        requireResponse(resultReportId == null || !Objects.equals(sourceReportId, resultReportId));
    }
}
