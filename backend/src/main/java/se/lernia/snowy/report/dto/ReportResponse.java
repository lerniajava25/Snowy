package se.lernia.snowy.report.dto;

import java.math.BigDecimal;
import java.time.Instant;
import com.fasterxml.jackson.annotation.JsonInclude;
import se.lernia.snowy.report.AiStatus;
import se.lernia.snowy.report.SurfaceType;
import static se.lernia.snowy.api.validation.ApiLimits.*;
import static se.lernia.snowy.api.validation.CodePointLengthValidator.validLength;

@JsonInclude(JsonInclude.Include.ALWAYS)
public record ReportResponse(
        Long id, Long organizationId, Long userId, Double latitude, Double longitude,
        BigDecimal snowDepthCm, String description, SurfaceType surfaceType, Instant confirmedAt,
        AiStatus aiStatus, SurfaceType aiSurfaceType, String aiAnalysis, String aiModel,
        Instant aiAnalyzedAt, Instant createdAt, Instant updatedAt, Instant editedAt, Long version) {

    // Fail before serialization; invalid stored/server data is never a client validation error.
    public ReportResponse {
        requireResponse(validId(id) && validId(organizationId) && validId(userId) && validVersion(version));
        requireResponse(latitude != null && Double.isFinite(latitude) && latitude >= -90 && latitude <= 90);
        requireResponse(longitude != null && Double.isFinite(longitude) && longitude >= -180 && longitude <= 180);
        requireResponse(snowDepthCm != null && snowDepthCm.signum() >= 0
                && snowDepthCm.compareTo(new BigDecimal("9999.99")) <= 0 && snowDepthCm.scale() <= 2);
        requireResponse(validLength(description, 1000) && validLength(aiModel, 100));
        requireResponse(aiStatus != null && createdAt != null && updatedAt != null);
        requireResponse((surfaceType == null) == (confirmedAt == null));
        requireResponse(aiStatus != AiStatus.COMPLETED || aiSurfaceType != null && aiAnalyzedAt != null);
    }
}
