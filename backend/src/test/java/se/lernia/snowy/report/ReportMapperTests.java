package se.lernia.snowy.report;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.function.Consumer;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.test.util.ReflectionTestUtils;
import se.lernia.snowy.report.dto.*;
import static org.assertj.core.api.Assertions.*;

class ReportMapperTests {
    private final ReportMapper mapper = new ReportMapper();

    private Report persisted() {
        Report report = new Report(1L, 2L, 59.3, 18.1, new BigDecimal("12.34"), "private/key.jpg");
        ReflectionTestUtils.setField(report, "id", 3L);
        ReflectionTestUtils.setField(report, "version", 4L);
        ReflectionTestUtils.setField(report, "createdAt", Instant.parse("2026-01-01T00:00:00Z"));
        ReflectionTestUtils.setField(report, "updatedAt", Instant.parse("2026-01-02T00:00:00Z"));
        report.setDescription("  Original  ");
        report.setSurfaceType(SurfaceType.SLUSH);
        report.setConfirmedAt(Instant.parse("2026-01-03T00:00:00Z"));
        report.setAiStatus(AiStatus.COMPLETED);
        report.setAiSurfaceType(SurfaceType.ICE);
        report.setAiAnalysis("Suggestion");
        report.setAiModel("model");
        report.setAiAnalyzedAt(Instant.parse("2026-01-02T00:00:00Z"));
        return report;
    }

    @Test void mapsAllResponseFieldsWithoutConfusingAiAndHumanValues() {
        Report report = persisted();
        assertThat(mapper.toResponse(report)).isEqualTo(new ReportResponse(3L, 1L, 2L, 59.3, 18.1,
                new BigDecimal("12.34"), "  Original  ", SurfaceType.SLUSH, report.getConfirmedAt(),
                AiStatus.COMPLETED, SurfaceType.ICE, "Suggestion", "model", report.getAiAnalyzedAt(),
                report.getCreatedAt(), report.getUpdatedAt(), 4L));
    }

    @Test void createsOnlyFromMetadataAndExplicitTrustedArguments() {
        var request = new CreateReportRequest(0.0, 1.0, new BigDecimal("2.00"), "  ");
        var report = mapper.toNewReport(request, 5L, 6L, "server/key");
        assertThat(report.getOrganizationId()).isEqualTo(5);
        assertThat(report.getUserId()).isEqualTo(6);
        assertThat(report.getImageKey()).isEqualTo("server/key");
        assertThat(report.getLatitude()).isEqualTo(0);
        assertThat(report.getLongitude()).isEqualTo(1);
        assertThat(report.getSnowDepthCm()).isEqualTo(new BigDecimal("2.00"));
        assertThat(report.getDescription()).isEqualTo("  ");
        assertThat(report.getAiStatus()).isEqualTo(AiStatus.PENDING);
        assertThat(report.getId()).isNull();
        assertThat(report.getVersion()).isNull();
        assertThat(report.getSurfaceType()).isNull();
        assertThat(report.getAiSurfaceType()).isNull();
        assertThat(report.getCreatedAt()).isNull();
    }

    @Test void appliesOnlyPresentMetadataWithoutChangingServerFields() {
        Report report = persisted();
        ReportResponse before = mapper.toResponse(report);
        var patch = new UpdateReportRequest();
        patch.setVersion(999L);
        patch.setDescription(null);
        patch.setLatitude(60.0);
        mapper.applyMetadata(patch, report);
        assertThat(report.getDescription()).isNull();
        assertThat(report.getLatitude()).isEqualTo(60);
        assertThat(mapper.toResponse(report)).usingRecursiveComparison()
                .ignoringFields("description", "latitude").isEqualTo(before);
        assertThat(report.getImageKey()).isEqualTo("private/key.jpg");
        patch.setLongitude(-10.0);
        patch.setSnowDepthCm(BigDecimal.ZERO);
        mapper.applyMetadata(patch, report);
        assertThat(report.getLongitude()).isEqualTo(-10);
        assertThat(report.getSnowDepthCm()).isEqualTo(BigDecimal.ZERO);
        assertThat(report.getVersion()).isEqualTo(4);
    }

    @Test void rejectsInvalidServerDataBeforeReturningAResponse() {
        Report report = persisted();
        report.setAiSurfaceType(null);
        Report invalidAnalysis = report;
        assertThatIllegalStateException().isThrownBy(() -> mapper.toResponse(invalidAnalysis));
        report = persisted();
        report.setConfirmedAt(null);
        Report invalidConfirmation = report;
        assertThatIllegalStateException().isThrownBy(() -> mapper.toResponse(invalidConfirmation));
        Report unsafe = persisted();
        ReflectionTestUtils.setField(unsafe, "id", 9007199254740992L);
        assertThatIllegalStateException().isThrownBy(() -> mapper.toResponse(unsafe));
        Report unsaved = new Report(1L, 2L, 0.0, 0.0, BigDecimal.ZERO, "key");
        assertThatIllegalStateException().isThrownBy(() -> mapper.toResponse(unsaved));
    }

    static Stream<Consumer<Report>> invalidServerValues() {
        return Stream.of(
                report -> ReflectionTestUtils.setField(report, "id", 0L),
                report -> ReflectionTestUtils.setField(report, "organizationId", 9007199254740992L),
                report -> ReflectionTestUtils.setField(report, "userId", -1L),
                report -> ReflectionTestUtils.setField(report, "version", -1L),
                report -> ReflectionTestUtils.setField(report, "version", 9007199254740992L),
                report -> ReflectionTestUtils.setField(report, "createdAt", null),
                report -> ReflectionTestUtils.setField(report, "updatedAt", null),
                report -> report.setLatitude(null),
                report -> report.setLatitude(Double.NaN),
                report -> report.setLatitude(-90.01),
                report -> report.setLongitude(null),
                report -> report.setLongitude(Double.POSITIVE_INFINITY),
                report -> report.setLongitude(180.01),
                report -> report.setSnowDepthCm(null),
                report -> report.setSnowDepthCm(new BigDecimal("-0.01")),
                report -> report.setSnowDepthCm(new BigDecimal("10000")),
                report -> report.setSnowDepthCm(new BigDecimal("1.230")),
                report -> report.setDescription("😀".repeat(1001)),
                report -> report.setAiModel("😀".repeat(101)),
                report -> report.setAiStatus(null),
                report -> report.setAiAnalyzedAt(null),
                report -> report.setSurfaceType(null));
    }

    @ParameterizedTest @MethodSource("invalidServerValues")
    void preventsInvalidResponseValues(Consumer<Report> mutation) {
        Report report = persisted();
        mutation.accept(report);
        assertThatIllegalStateException().isThrownBy(() -> mapper.toResponse(report));
    }

    @Test void acceptsResponseBoundariesAndIndependentHumanConfirmationInEveryAiStatus() {
        Report report = persisted();
        ReflectionTestUtils.setField(report, "id", 9007199254740991L);
        ReflectionTestUtils.setField(report, "organizationId", 9007199254740991L);
        ReflectionTestUtils.setField(report, "userId", 9007199254740991L);
        ReflectionTestUtils.setField(report, "version", 9007199254740991L);
        report.setDescription("😀".repeat(1000));
        report.setAiModel("😀".repeat(100));
        report.setLatitude(-90.0);
        report.setLongitude(180.0);
        report.setSnowDepthCm(new BigDecimal("9999.99"));
        for (AiStatus status : AiStatus.values()) {
            report.setAiStatus(status);
            assertThat(mapper.toResponse(report).surfaceType()).isEqualTo(SurfaceType.SLUSH);
        }
        report.setSurfaceType(null);
        report.setConfirmedAt(null);
        assertThat(mapper.toResponse(report).surfaceType()).isNull();
        assertThat(mapper.toResponse(report).aiSurfaceType()).isEqualTo(SurfaceType.ICE);
    }
}
