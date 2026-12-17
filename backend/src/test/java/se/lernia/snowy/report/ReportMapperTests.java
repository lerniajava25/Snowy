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
                report.getCreatedAt(), report.getUpdatedAt(), report.getEditedAt(), 4L));
    }

    @Test void metadataEditsIgnoreOmittedAndUnchangedValues() {
        Report report = persisted();
        assertThat(mapper.toResponse(report).editedAt()).isNull();
        UpdateReportRequest unchanged = new UpdateReportRequest();
        unchanged.setSnowDepthCm(new BigDecimal("12.34"));
        mapper.applyMetadata(unchanged, report);
        assertThat(report.getEditedAt()).isNull();
        UpdateReportRequest correction = new UpdateReportRequest();
        correction.setDescription(null);
        mapper.applyMetadata(correction, report);
        Instant edited = report.getEditedAt();
        assertThat(edited).isNotNull();
        assertThat(mapper.toResponse(report).editedAt()).isEqualTo(edited);
        mapper.applyMetadata(correction, report);
        assertThat(report.getEditedAt()).isEqualTo(edited);
        assertThat(report.getUpdatedAt()).isEqualTo(Instant.parse("2026-01-02T00:00:00Z"));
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
