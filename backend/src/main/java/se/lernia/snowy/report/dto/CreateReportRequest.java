package se.lernia.snowy.report.dto;

import java.math.BigDecimal;
import jakarta.validation.constraints.*;
import se.lernia.snowy.api.validation.CodePointLength;
import se.lernia.snowy.api.validation.FiniteCoordinate;
import se.lernia.snowy.api.validation.DecimalScale;
import se.lernia.snowy.api.json.CoordinateDeserializer;
import tools.jackson.databind.annotation.JsonDeserialize;

public record CreateReportRequest(
        @NotNull @FiniteCoordinate(limit = 90) @JsonDeserialize(using = CoordinateDeserializer.Latitude.class) Double latitude,
        @NotNull @FiniteCoordinate(limit = 180) @JsonDeserialize(using = CoordinateDeserializer.Longitude.class) Double longitude,
        @NotNull @DecimalMin("0") @DecimalMax("9999.99") @DecimalScale(max = 2)
        BigDecimal snowDepthCm,
        @CodePointLength(max = 1000) String description) {
}
