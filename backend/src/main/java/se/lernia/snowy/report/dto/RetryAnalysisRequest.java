package se.lernia.snowy.report.dto;

import jakarta.validation.constraints.*;
import se.lernia.snowy.api.validation.ApiLimits;

public record RetryAnalysisRequest(@NotNull @Min(0) @Max(ApiLimits.MAX_SAFE_INTEGER) Long version) {
}
