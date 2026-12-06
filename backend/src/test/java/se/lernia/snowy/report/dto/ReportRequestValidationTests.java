package se.lernia.snowy.report.dto;

import java.math.BigDecimal;
import java.util.stream.Stream;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;
import se.lernia.snowy.report.SurfaceType;
import static org.assertj.core.api.Assertions.assertThat;

class ReportRequestValidationTests {
    private static ValidatorFactory factory;
    private static Validator validator;

    @BeforeAll static void setup() {
        factory = Validation.buildDefaultValidatorFactory();
        validator = factory.getValidator();
    }
    @AfterAll static void close() { factory.close(); }

    @ParameterizedTest
    @CsvSource({"-90,-180,0", "90,180,9999.99", "0,0,1.20", "59.3,18.1,1E+2", "0,0,1E-2"})
    void acceptsBoundaries(double latitude, double longitude, BigDecimal depth) {
        assertThat(validator.validate(new CreateReportRequest(latitude, longitude, depth, null))).isEmpty();
    }

    @ParameterizedTest @ValueSource(strings = {"0e4", "0e100", "0.00e6", "-0e4"})
    void acceptsExponentZeroWithoutNormalizingItsRepresentation(String text) {
        BigDecimal depth = new BigDecimal(text);
        var create = new CreateReportRequest(0.0, 0.0, depth, null);
        var patch = new UpdateReportRequest();
        patch.setVersion(0L);
        patch.setSnowDepthCm(depth);
        assertThat(validator.validate(create)).isEmpty();
        assertThat(validator.validate(patch)).isEmpty();
        assertThat(create.snowDepthCm()).isSameAs(depth);
        assertThat(patch.getSnowDepthCm()).isSameAs(depth);
    }

    @ParameterizedTest
    @CsvSource({"1.230,DecimalScale", "0.000,DecimalScale", "1e-3,DecimalScale",
            "-0.01,DecimalMin", "10000,DecimalMax"})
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
                new CreateReportRequest(-90.01, 0.0, BigDecimal.ZERO, null),
                new CreateReportRequest(90.01, 0.0, BigDecimal.ZERO, null),
                new CreateReportRequest(0.0, -180.01, BigDecimal.ZERO, null),
                new CreateReportRequest(0.0, 180.01, BigDecimal.ZERO, null),
                new CreateReportRequest(Double.NaN, 0.0, BigDecimal.ZERO, null),
                new CreateReportRequest(Double.POSITIVE_INFINITY, 0.0, BigDecimal.ZERO, null),
                new CreateReportRequest(0.0, Double.NEGATIVE_INFINITY, BigDecimal.ZERO, null),
                new CreateReportRequest(0.0, 0.0, new BigDecimal("-0.01"), null),
                new CreateReportRequest(0.0, 0.0, new BigDecimal("10000"), null),
                new CreateReportRequest(0.0, 0.0, new BigDecimal("1.230"), null),
                new CreateReportRequest(0.0, 0.0, new BigDecimal("1E-3"), null),
                new CreateReportRequest(0.0, 0.0, BigDecimal.ZERO, "x".repeat(1001)),
                new CreateReportRequest(0.0, 0.0, BigDecimal.ZERO, "❄️".repeat(501)));
    }

    @ParameterizedTest @MethodSource("invalidCreate")
    void rejectsInvalidMetadata(CreateReportRequest request) {
        assertThat(validator.validate(request)).isNotEmpty();
    }

    @ParameterizedTest @NullAndEmptySource @ValueSource(strings = {"   ", "\n\t", "Beskrivning"})
    void preservesNullableEmptyAndBlankDescriptions(String description) {
        var request = new CreateReportRequest(0.0, 0.0, BigDecimal.ZERO, description);
        assertThat(validator.validate(request)).isEmpty();
        assertThat(request.description()).isEqualTo(description);
    }

    @Test void countsUnicodeCodePoints() {
        assertThat(validator.validate(new CreateReportRequest(0.0, 0.0, BigDecimal.ZERO, "😀".repeat(1000)))).isEmpty();
        assertThat(validator.validate(new CreateReportRequest(0.0, 0.0, BigDecimal.ZERO, "😀".repeat(1001)))).isNotEmpty();
    }

    @ParameterizedTest @EnumSource(SurfaceType.class)
    void acceptsEveryClassification(SurfaceType surface) {
        assertThat(validator.validate(new ConfirmSurfaceRequest(0L, surface))).isEmpty();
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

    @Test void patchRequiresVersionAndAnEditableFieldAndRejectsNullNumbers() {
        UpdateReportRequest patch = new UpdateReportRequest();
        assertThat(validator.validate(patch)).hasSize(2);
        patch.setVersion(0L);
        assertThat(validator.validate(patch)).hasSize(1);
        patch.setDescription(null);
        assertThat(validator.validate(patch)).isEmpty();
        patch.setLatitude(null);
        patch.setLongitude(null);
        patch.setSnowDepthCm(null);
        assertThat(validator.validate(patch)).extracting(v -> v.getPropertyPath().toString())
                .containsExactlyInAnyOrder("latitude", "longitude", "snowDepthCm");
    }
}
