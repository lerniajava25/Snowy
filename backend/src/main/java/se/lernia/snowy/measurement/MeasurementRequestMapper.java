package se.lernia.snowy.measurement;

import org.springframework.stereotype.Component;
import se.lernia.snowy.measurement.dto.*;
import se.lernia.snowy.security.CurrentUser;
import se.lernia.snowy.api.PageResponse;
import org.springframework.data.domain.Page;

@Component
public class MeasurementRequestMapper {
    /** Caller validates and authorizes references; identity is supplied by the server. */
    public MeasurementRequest toNewRequest(CreateMeasurementRequest request, CurrentUser user) {
        return new MeasurementRequest(user.organizationId(), user.userId(), request.assignedTo(),
                request.assignmentType(), request.sourceReportId(), request.latitude(), request.longitude(), request.message());
    }

    public MeasurementRequestResponse toResponse(MeasurementRequest request) {
        return new MeasurementRequestResponse(request.getId(),
                request.getOrganizationId(),
                request.getRequestedBy(),
                request.getAssignedTo(),
                request.getAssignmentType(),
                request.getSourceReportId(),
                request.getResultReportId(),
                request.getLatitude(),
                request.getLongitude(),
                request.getMessage(),
                request.getStatus(),
                request.getCreatedAt(),
                request.getUpdatedAt(),
                request.getCompletedAt());
    }

    public PageResponse<MeasurementRequestResponse> toPage(Page<MeasurementRequest> page) {
        return PageResponse.of(page.getContent().stream().map(this::toResponse).toList(),
                page.getNumber(), page.getSize(), page.getTotalElements());
    }
}
