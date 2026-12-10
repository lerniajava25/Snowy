package se.lernia.snowy.measurement;

import java.time.Instant;
import jakarta.validation.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;
import se.lernia.snowy.measurement.dto.*;
import se.lernia.snowy.security.*;
import tools.jackson.databind.json.JsonMapper;
import static org.assertj.core.api.Assertions.*;
import static se.lernia.snowy.measurement.AssignmentType.*;

class MeasurementRequestDtoTests {
    private static ValidatorFactory factory;
    private static Validator validator;
    @BeforeAll static void setup() {
        factory = Validation.buildDefaultValidatorFactory();
        validator = factory.getValidator();
    }
    @AfterAll static void close() { factory.close(); }

    @Test void validatesAssignmentAndReportsFieldPath() {
        assertThat(validator.validate(new CreateMeasurementRequest(INDIVIDUAL, 1L, null, 90.0, -180.0, "Mät"))).isEmpty();
        assertThat(validator.validate(new CreateMeasurementRequest(BROADCAST, null, 1L, -90.0, 180.0, "😀".repeat(1000)))).isEmpty();
        for (var request : new CreateMeasurementRequest[]{
                new CreateMeasurementRequest(INDIVIDUAL, null, null, 0.0, 0.0, "Mät"),
                new CreateMeasurementRequest(BROADCAST, 1L, null, 0.0, 0.0, "Mät")}) {
            assertThat(validator.validate(request)).singleElement()
                    .satisfies(v -> assertThat(v.getPropertyPath().toString()).isEqualTo("assignedTo"));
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

    @ParameterizedTest @ValueSource(strings = {"1.5", "\"1\"", "9223372036854775808"})
    void rejectsLossyIdParsing(String id) {
        assertThatThrownBy(() -> JsonMapper.builder().build().readValue(
                "{\"assignmentType\":\"INDIVIDUAL\",\"assignedTo\":" + id + "}", CreateMeasurementRequest.class))
                .isInstanceOf(RuntimeException.class);
    }

    @Test void mapsTrustedIdentityAndInitialState() {
        var entity = new MeasurementRequestMapper().toNewRequest(
                new CreateMeasurementRequest(INDIVIDUAL, 3L, 4L, 59.0, 18.0, "Mät"),
                new CurrentUser(1L, 2L, Role.AGENT));
        assertThat(entity.getOrganizationId()).isEqualTo(2L);
        assertThat(entity.getRequestedBy()).isEqualTo(1L);
        assertThat(entity.getAssignedTo()).isEqualTo(3L);
        assertThat(entity.getSourceReportId()).isEqualTo(4L);
        assertThat(entity.getStatus()).isEqualTo(MeasurementRequestStatus.PENDING);
        assertThat(entity.getResultReportId()).isNull();
        assertThat(entity.getCompletedAt()).isNull();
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
