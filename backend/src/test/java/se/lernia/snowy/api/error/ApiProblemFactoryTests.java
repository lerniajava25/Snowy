package se.lernia.snowy.api.error;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import static org.assertj.core.api.Assertions.*;

class ApiProblemFactoryTests {
    private final ApiProblemFactory factory = new ApiProblemFactory();

    @ParameterizedTest @EnumSource(ApiErrorCode.class)
    void supportsEveryApprovedCodeWithoutExtraProperties(ApiErrorCode code) {
        var problem = factory.create(code, "/api/v1/reports?token=secret#fragment");
        assertThat(problem.getStatus()).isEqualTo(code.status());
        assertThat(problem.getType().toString()).isEqualTo("about:blank");
        assertThat(problem.getInstance().toString()).isEqualTo("/api/v1/reports");
        assertThat(problem.getProperties()).containsOnlyKeys("code").containsEntry("code", code.name());
        assertThat(problem.getDetail()).isNotBlank().doesNotContain("secret");
    }

    @Test void providesOnlyApprovedCodes() {
        assertThat(ApiErrorCode.values()).extracting(Enum::name).containsExactlyInAnyOrder(
                "VALIDATION_FAILED", "INVALID_REQUEST", "INVALID_IMAGE", "UNAUTHENTICATED", "INVALID_CREDENTIALS",
                "ACCESS_DENIED", "RESOURCE_NOT_FOUND", "REPORT_VERSION_CONFLICT", "INVALID_STATE_TRANSITION",
                "RECIPIENT_NOT_ELIGIBLE", "EMAIL_UNAVAILABLE", "IMAGE_TOO_LARGE", "UNSUPPORTED_MEDIA_TYPE",
                "RATE_LIMITED", "INTERNAL_ERROR", "SERVICE_UNAVAILABLE");
    }

    @Test void sanitizesInvalidPathsAndCreatesDeterministicFieldErrors() {
        assertThat(factory.create(ApiErrorCode.INTERNAL_ERROR, "https://secret.invalid").getInstance().toString()).isEqualTo("/");
        assertThat(factory.create(ApiErrorCode.INTERNAL_ERROR, "/bad path").getInstance().toString()).isEqualTo("/");
        assertThat(factory.create(ApiErrorCode.INTERNAL_ERROR, null).getInstance().toString()).isEqualTo("/");
        var error = factory.fieldError("report.snowDepthCm", "DECIMAL_SCALE");
        assertThat(error).isEqualTo(new FieldError("report.snowDepthCm", "DECIMAL_SCALE", "Ange högst två decimaler."));
        assertThat(factory.create(ApiErrorCode.VALIDATION_FAILED, "/api/v1/reports", List.of(error)).getProperties())
                .containsOnlyKeys("code", "errors");
    }
}
