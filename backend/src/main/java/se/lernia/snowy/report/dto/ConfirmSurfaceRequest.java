package se.lernia.snowy.report.dto;

import jakarta.validation.constraints.*;
import se.lernia.snowy.api.validation.ApiLimits;
import se.lernia.snowy.report.SurfaceType;

public record ConfirmSurfaceRequest(
        @NotNull @Min(0) @Max(ApiLimits.MAX_SAFE_INTEGER) Long version,
        @NotNull SurfaceType surfaceType) {
}
