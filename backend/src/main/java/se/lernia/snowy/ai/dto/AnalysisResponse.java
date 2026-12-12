package se.lernia.snowy.ai.dto;

import java.time.Instant;
import com.fasterxml.jackson.annotation.JsonInclude;
import se.lernia.snowy.report.AiStatus;
import se.lernia.snowy.report.SurfaceType;
import static se.lernia.snowy.api.validation.ApiLimits.*;
import static se.lernia.snowy.api.validation.CodePointLengthValidator.validLength;

/** Shared transport contract; owned by Developer 3. */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record AnalysisResponse(Long reportId, Long version, AiStatus aiStatus,
        SurfaceType aiSurfaceType, String aiAnalysis, String aiModel, Instant aiAnalyzedAt) {
    public AnalysisResponse {
        requireResponse(validId(reportId) && validVersion(version) && aiStatus != null);
        requireResponse(validLength(aiModel, 100));
        requireResponse(aiStatus != AiStatus.COMPLETED || aiSurfaceType != null && aiAnalyzedAt != null);
    }
}
