package se.lernia.snowy.measurement.dto;

import jakarta.validation.constraints.*;
import tools.jackson.databind.annotation.JsonDeserialize;
import se.lernia.snowy.api.json.ExactLongDeserializer;
import se.lernia.snowy.api.json.CoordinateDeserializer;
import se.lernia.snowy.api.validation.*;
import se.lernia.snowy.measurement.AssignmentType;
import se.lernia.snowy.measurement.validation.ValidAssignment;

@ValidAssignment
public record CreateMeasurementRequest(
        @NotNull AssignmentType assignmentType,
        @Min(1) @Max(ApiLimits.MAX_SAFE_INTEGER) @JsonDeserialize(using = ExactLongDeserializer.class) Long assignedTo,
        @Min(1) @Max(ApiLimits.MAX_SAFE_INTEGER) @JsonDeserialize(using = ExactLongDeserializer.class) Long sourceReportId,
        @NotNull @FiniteCoordinate(limit = 90) @JsonDeserialize(using = CoordinateDeserializer.Latitude.class) Double latitude,
        @NotNull @FiniteCoordinate(limit = 180) @JsonDeserialize(using = CoordinateDeserializer.Longitude.class) Double longitude,
        @NotBlank @CodePointLength(max = 1000) String message) {}
