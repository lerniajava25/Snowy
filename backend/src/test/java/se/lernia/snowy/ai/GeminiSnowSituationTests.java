package se.lernia.snowy.ai;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.ai.model.chat.client.autoconfigure.ChatClientAutoConfiguration;
import org.springframework.ai.model.google.genai.autoconfigure.chat.GoogleGenAiChatAutoConfiguration;
import org.springframework.ai.model.tool.autoconfigure.ToolCallingAutoConfiguration;
import org.springframework.ai.retry.autoconfigure.SpringAiRetryAutoConfiguration;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.ImportAutoConfiguration;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.junit.jupiter.SpringJUnitConfig;
import se.lernia.snowy.ai.SnowSituationService.Evidence;
import se.lernia.snowy.ai.SnowSituationService.ForecastEvidence;
import se.lernia.snowy.ai.SnowSituationService.ReportEvidence;
import se.lernia.snowy.report.SurfaceType;
import se.lernia.snowy.weather.WeatherService;

import static org.assertj.core.api.Assertions.assertThat;

@EnabledIfEnvironmentVariable(named = "SNOWY_TEST_AGENT", matches = "true")
@ActiveProfiles("gemini")
@SpringJUnitConfig(classes = {SnowSituationService.class, WeatherService.class},
        initializers = ConfigDataApplicationContextInitializer.class)
@ImportAutoConfiguration({GoogleGenAiChatAutoConfiguration.class, ChatClientAutoConfiguration.class,
        ToolCallingAutoConfiguration.class, SpringAiRetryAutoConfiguration.class})
class GeminiSnowSituationTests {

    private static final OffsetDateTime MORNING_MEASUREMENT = OffsetDateTime.parse("2026-12-04T09:00:00+01:00");
    private static final Evidence EXAMPLE = new Evidence("Bergsviken", MORNING_MEASUREMENT.plusHours(1), List.of(
            new ReportEvidence("Busshållplatsen", MORNING_MEASUREMENT, BigDecimal.valueOf(7),
                    "Snöslask i körbanan vid hållplatsen.", SurfaceType.SLUSH,
                    new ImageAnalysisResult(SurfaceType.WET_ASPHALT, "Blank vägyta syns.")),
            new ReportEvidence("Sidovägen", MORNING_MEASUREMENT.plusMinutes(20), BigDecimal.valueOf(9),
                    "Snö i körbanan.", null,
                    new ImageAnalysisResult(SurfaceType.LOOSE_SNOW, "Drivor syns längs vägkanten."))
    ), new ForecastEvidence("Bergsviken", MORNING_MEASUREMENT.plusHours(6), "Fortsatt snöfall under eftermiddagen.",
            null, null, null));

    @Test
    void summarizesExample(@Autowired SnowSituationService service) {
        String summary = service.summarize(EXAMPLE);

        assertThat(summary).contains("7", "9", "SMHI");
        System.out.println("Lägesbild\n" + summary);
    }

    @Test
    void answersExplicitAdviceQuestion(@Autowired SnowSituationService service) {
        String answer = service.advise("Bör vi skicka ut en plogsväng?", EXAMPLE);

        assertThat(answer).isNotBlank();
        System.out.println("Svar på frågan om plogning\n" + answer);
    }

    @Test
    @EnabledIfEnvironmentVariable(named = "SNOWY_TEST_SMHI", matches = "true")
    void summarizesReportsWithLiveSmhiForecast(@Autowired SnowSituationService service) {
        OffsetDateTime now = OffsetDateTime.now(ZoneId.of("Europe/Stockholm"));
        List<ReportEvidence> reports = EXAMPLE.reports().stream()
                .map(report -> new ReportEvidence(report.location(), now.minusMinutes(30), report.snowDepthCm(),
                        report.description(), report.confirmedSurfaceType(), report.imageAnalysis()))
                .toList();
        Evidence evidence = service.withSmhiForecast(new Evidence(EXAMPLE.area(), now, reports, null), 65.309, 21.389);

        assertThat(evidence.forecast()).isNotNull();
        String summary = service.summarize(evidence);
        assertThat(summary).contains("SMHI");
        System.out.println("Lägesbild med SMHI-prognos\n" + summary);
    }
}
