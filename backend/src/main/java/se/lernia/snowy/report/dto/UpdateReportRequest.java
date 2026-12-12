package se.lernia.snowy.report.dto;

import java.math.BigDecimal;
import com.fasterxml.jackson.annotation.JsonAutoDetect;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.*;
import se.lernia.snowy.api.validation.*;
import se.lernia.snowy.report.validation.ValidReportPatch;
import se.lernia.snowy.api.json.CoordinateDeserializer;
import tools.jackson.databind.annotation.JsonDeserialize;

// Only explicitly annotated transport properties are visible to Jackson.
@JsonAutoDetect(fieldVisibility = JsonAutoDetect.Visibility.NONE,
        getterVisibility = JsonAutoDetect.Visibility.NONE, isGetterVisibility = JsonAutoDetect.Visibility.NONE,
        setterVisibility = JsonAutoDetect.Visibility.NONE)
@ValidReportPatch
public class UpdateReportRequest {
    @NotNull @Min(0) @Max(ApiLimits.MAX_SAFE_INTEGER)
    private Long version;
    @FiniteCoordinate(limit = 90)
    private Double latitude;
    @FiniteCoordinate(limit = 180)
    private Double longitude;
    @DecimalMin("0") @DecimalMax("9999.99") @DecimalScale(max = 2)
    private BigDecimal snowDepthCm;
    @CodePointLength(max = 1000)
    private String description;
    private boolean latitudePresent;
    private boolean longitudePresent;
    private boolean snowDepthCmPresent;
    private boolean descriptionPresent;

    @JsonProperty public Long getVersion() { return version; }
    @JsonProperty public void setVersion(Long value) { version = value; }
    @JsonProperty public Double getLatitude() { return latitude; }
    @JsonProperty @JsonDeserialize(using = CoordinateDeserializer.Latitude.class)
    public void setLatitude(Double value) { latitude = value; latitudePresent = true; }
    @JsonProperty public Double getLongitude() { return longitude; }
    @JsonProperty @JsonDeserialize(using = CoordinateDeserializer.Longitude.class)
    public void setLongitude(Double value) { longitude = value; longitudePresent = true; }
    @JsonProperty public BigDecimal getSnowDepthCm() { return snowDepthCm; }
    @JsonProperty public void setSnowDepthCm(BigDecimal value) { snowDepthCm = value; snowDepthCmPresent = true; }
    @JsonProperty public String getDescription() { return description; }
    @JsonProperty public void setDescription(String value) { description = value; descriptionPresent = true; }

    public boolean hasLatitude() { return latitudePresent; }
    public boolean hasLongitude() { return longitudePresent; }
    public boolean hasSnowDepthCm() { return snowDepthCmPresent; }
    public boolean hasDescription() { return descriptionPresent; }
}
