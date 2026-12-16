package se.lernia.snowy.api;

import java.time.Instant;
import se.lernia.snowy.report.dto.*;
import se.lernia.snowy.measurement.*;
import se.lernia.snowy.measurement.dto.*;
import tools.jackson.databind.json.JsonMapper;
import static se.lernia.snowy.measurement.AssignmentType.*;

import java.math.BigDecimal;
import java.util.stream.Stream;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;
import se.lernia.snowy.report.SurfaceType;
import static org.assertj.core.api.Assertions.*;

class RequestValidationTests {
    private static ValidatorFactory factory;
    private static Validator validator;

    @BeforeAll static void setup() {
        factory = Validation.buildDefaultValidatorFactory();
        validator = factory.getValidator();
    }
    @AfterAll static void close() { factory.close(); }

    @ParameterizedTest @CsvSource({"-90,-180,0", "90,180,9999.99"})
    void acceptsBoundaries(double latitude, double longitude, BigDecimal depth) {
        assertThat(validator.validate(new CreateReportRequest(latitude, longitude, depth, null))).isEmpty();
    }

    @ParameterizedTest @CsvSource({"1.230,DecimalScale", "-0.01,DecimalMin", "10000,DecimalMax"})
    void reportsScaleAndRangeIndependently(String text, String constraint) {
        BigDecimal depth = new BigDecimal(text);
        var patch = new UpdateReportRequest();
        patch.setVersion(0L);
        patch.setSnowDepthCm(depth);
        for (Object request : new Object[]{new CreateReportRequest(0.0, 0.0, depth, null), patch}) {
            var violations = validator.validate(request);
            assertThat(violations).hasSize(1);
            var violation = violations.iterator().next();
            assertThat(violation.getPropertyPath().toString()).isEqualTo("snowDepthCm");
            assertThat(violation.getConstraintDescriptor().getAnnotation().annotationType().getSimpleName()).isEqualTo(constraint);
        }
    }

    static Stream<CreateReportRequest> invalidCreate() {
        return Stream.of(
                new CreateReportRequest(null, 0.0, BigDecimal.ZERO, null),
                new CreateReportRequest(0.0, null, BigDecimal.ZERO, null),
                new CreateReportRequest(0.0, 0.0, null, null),
                new CreateReportRequest(90.01, 0.0, BigDecimal.ZERO, null),
                new CreateReportRequest(0.0, -180.01, BigDecimal.ZERO, null),
                new CreateReportRequest(Double.NaN, 0.0, BigDecimal.ZERO, null),
                new CreateReportRequest(0.0, Double.POSITIVE_INFINITY, BigDecimal.ZERO, null));
    }

    @ParameterizedTest @MethodSource("invalidCreate")
    void rejectsInvalidMetadata(CreateReportRequest request) {
        assertThat(validator.validate(request)).isNotEmpty();
    }

    @Test void countsUnicodeCodePoints() {
        assertThat(validator.validate(new CreateReportRequest(0.0, 0.0, BigDecimal.ZERO, "😀".repeat(1000)))).isEmpty();
        assertThat(validator.validate(new CreateReportRequest(0.0, 0.0, BigDecimal.ZERO, "😀".repeat(1001)))).isNotEmpty();
    }

    @Test void checksVersionLimitsAndRequiredClassification() {
        for (Long version : new Long[]{null, -1L, 9007199254740992L, Long.MAX_VALUE}) {
            assertThat(validator.validate(new RetryAnalysisRequest(version))).isNotEmpty();
            assertThat(validator.validate(new ConfirmSurfaceRequest(version, SurfaceType.UNKNOWN))).isNotEmpty();
        }
        for (long version : new long[]{0, 9007199254740991L}) {
            assertThat(validator.validate(new RetryAnalysisRequest(version))).isEmpty();
        }
        assertThat(validator.validate(new ConfirmSurfaceRequest(0L, null))).isNotEmpty();
    }

    @Test void validatesAssignmentAndReportsFieldPath() {
        assertThat(validator.validate(new CreateMeasurementRequest(BROADCAST, null, null, 90.0, -180.0, "Mät"))).isEmpty();
        assertThat(validator.validate(new CreateMeasurementRequest(BROADCAST, null, 1L, -90.0, 180.0, "😀".repeat(1000)))).isEmpty();
        for (var request : new CreateMeasurementRequest[]{
                new CreateMeasurementRequest(INDIVIDUAL, null, null, 0.0, 0.0, "Mät"),
                new CreateMeasurementRequest(BROADCAST, 1L, null, 0.0, 0.0, "Mät")}) {
            assertThat(validator.validate(request)).singleElement()
                    .satisfies(v -> assertThat(v.getPropertyPath().toString()).isEqualTo(request.assignmentType() == INDIVIDUAL ? "assignmentType" : "assignedTo"));
        }
    }

    @Test void rejectsInvalidFields() {
        for (var request : new CreateMeasurementRequest[]{
                new CreateMeasurementRequest(null, null, null, 0.0, 0.0, "Mät"),
                new CreateMeasurementRequest(INDIVIDUAL, 0L, null, 0.0, 0.0, "Mät"),
                new CreateMeasurementRequest(BROADCAST, null, 9007199254740992L, 0.0, 0.0, "Mät"),
                new CreateMeasurementRequest(BROADCAST, null, null, null, 0.0, "Mät"),
                new CreateMeasurementRequest(BROADCAST, null, null, Double.NaN, 0.0, "Mät"),
                new CreateMeasurementRequest(BROADCAST, null, null, 0.0, Double.POSITIVE_INFINITY, "Mät"),
                new CreateMeasurementRequest(BROADCAST, null, null, 90.1, 180.1, "Mät"),
                new CreateMeasurementRequest(BROADCAST, null, null, 0.0, 0.0, " "),
                new CreateMeasurementRequest(BROADCAST, null, null, 0.0, 0.0, null),
                new CreateMeasurementRequest(BROADCAST, null, null, 0.0, 0.0, "😀".repeat(1001))}) {
            assertThat(validator.validate(request)).isNotEmpty();
        }
    }

    @Test void serializesExplicitNullReferencesAndRejectsInvalidResponseState() {
        var now = Instant.now();
        var response = new MeasurementRequestResponse(1L, 2L, 3L, null, BROADCAST, null, null,
                0.0, 0.0, "Mät", MeasurementRequestStatus.PENDING, now, now, null);
        var json = JsonMapper.builder().build().readTree(JsonMapper.builder().build().writeValueAsString(response));
        for (String field : new String[]{"assignedTo", "sourceReportId", "resultReportId", "completedAt"}) {
            assertThat(json.has(field)).isTrue();
            assertThat(json.get(field).isNull()).isTrue();
        }
        assertThatThrownBy(() -> new MeasurementRequestResponse(1L, 2L, 3L, 3L, INDIVIDUAL, 4L, 4L,
                0.0, 0.0, "Mät", MeasurementRequestStatus.COMPLETED, now, now, now))
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new CompleteMeasurementResponse(response, null)).isInstanceOf(IllegalStateException.class);
    }
}
