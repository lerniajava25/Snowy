package se.lernia.snowy.ai;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import se.lernia.snowy.ai.SnowSituationService.Evidence;
import se.lernia.snowy.ai.SnowSituationService.ForecastEvidence;
import se.lernia.snowy.ai.SnowSituationService.ReportEvidence;
import se.lernia.snowy.report.SurfaceType;
import se.lernia.snowy.weather.WeatherForecast;
import se.lernia.snowy.weather.WeatherService;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;
import static org.assertj.core.api.Assertions.assertThatIllegalStateException;

class SnowSituationServiceTests {

    private static final OffsetDateTime MEASURED_AT = OffsetDateTime.parse("2026-12-04T09:10:00+01:00");
    private static final Evidence EVIDENCE = new Evidence("Bergsviken", MEASURED_AT.plusHours(1), List.of(
            new ReportEvidence("Busshållplatsen", MEASURED_AT, new BigDecimal("7.5"),
                    "Snöslask vid hållplatsen {norr}", SurfaceType.SLUSH,
                    new ImageAnalysisResult(SurfaceType.WET_ASPHALT, "Blank vägyta syns."))
    ), new ForecastEvidence("Bergsviken", MEASURED_AT.plusHours(5), "Fortsatt snöfall under eftermiddagen.",
            null, null, null));
    private final WeatherService weatherService = weatherService(null);

    @Test
    void summarizesEvidenceWithoutRequestingAdvice() {
        ChatModel model = prompt -> {
            assertThat(prompt.getSystemMessage().getText())
                    .contains("factual situation summary only", "Prefer confirmedSurfaceType");
            assertThat(prompt.getUserMessage().getText())
                    .contains("Bergsviken", "2026-12-04T09:10:00+01:00", "\"snowDepthCm\":7.5",
                            "Snöslask vid hållplatsen {norr}", "SLUSH", "WET_ASPHALT", "Blank vägyta syns.",
                            "2026-12-04T14:10:00+01:00", "Fortsatt snöfall under eftermiddagen.")
                    .doesNotContain("\"question\"");
            return response("  Vid hållplatsen mättes 7,5 cm snö. SMHI väntar fortsatt snöfall.  ");
        };

        assertThat(new SnowSituationService(ChatClient.builder(model), weatherService).summarize(EVIDENCE))
                .isEqualTo("Vid hållplatsen mättes 7,5 cm snö. SMHI väntar fortsatt snöfall.");
    }

    @Test
    void requestsAdviceWithTheExplicitQuestionAndEvidence() {
        String question = "Bör vi skicka ut en plogsväng?";
        ChatModel model = prompt -> {
            assertThat(prompt.getSystemMessage().getText()).contains("Answer the explicit question");
            assertThat(prompt.getUserMessage().getText())
                    .contains(question, "Bergsviken", "Snöslask vid hållplatsen {norr}");
            return response("Förslag: kontrollera snödjupet vid fler mätpunkter.");
        };

        assertThat(new SnowSituationService(ChatClient.builder(model), weatherService).advise(question, EVIDENCE))
                .isEqualTo("Förslag: kontrollera snödjupet vid fler mätpunkter.");
    }

    @Test
    void doesNotCallGeminiForBlankAdviceQuestion() {
        ChatModel model = prompt -> {
            throw new AssertionError("Unexpected Gemini call");
        };
        var service = new SnowSituationService(ChatClient.builder(model), weatherService);

        assertThatIllegalArgumentException().isThrownBy(() -> service.advise("  ", EVIDENCE));
    }

    @Test
    void rejectsBlankGeminiAnswer() {
        ChatModel model = prompt -> response("  ");
        var service = new SnowSituationService(ChatClient.builder(model), weatherService);

        assertThatIllegalStateException().isThrownBy(() -> service.summarize(EVIDENCE));
    }

    @Test
    void addsSmhiForecastToReportAndImageEvidence() {
        WeatherService weather = weatherService(new WeatherForecast(65.309, 21.389, -3.2, 2.0,
                4.1, "Snöfall", MEASURED_AT.plusHours(2).toInstant(), "SMHI"));
        ChatModel model = prompt -> {
            assertThat(prompt.getUserMessage().getText()).contains("\"temperatureC\":-3.2", "\"windSpeedMps\":4.1",
                    "\"precipitationMmPerHour\":2.0", "2026-12-04T10:10:00Z", "Snöfall", "Blank vägyta syns.");
            return response("Vid hållplatsen mättes 7,5 cm snö. SMHI väntar snöfall.");
        };
        var service = new SnowSituationService(ChatClient.builder(model), weather);

        assertThat(service.summarize(service.withSmhiForecast(EVIDENCE, 65.309, 21.389)))
                .isEqualTo("Vid hållplatsen mättes 7,5 cm snö. SMHI väntar snöfall.");
    }

    @Test
    void keepsReportsUsableWhenSmhiIsUnavailable() {
        var service = new SnowSituationService(ChatClient.builder(prompt -> response("SMHI-prognos saknas.")), weatherService);

        Evidence evidence = service.withSmhiForecast(EVIDENCE, 65.309, 21.389);

        assertThat(evidence.reports()).isEqualTo(EVIDENCE.reports());
        assertThat(evidence.forecast()).isNull();
        assertThat(service.summarize(evidence)).isEqualTo("SMHI-prognos saknas.");
    }

    private WeatherService weatherService(WeatherForecast forecast) {
        return new WeatherService() {
            @Override
            public WeatherForecast forecast(double latitude, double longitude) {
                assertThat(latitude).isEqualTo(65.309);
                assertThat(longitude).isEqualTo(21.389);
                if (forecast == null) {
                    throw new Unavailable();
                }
                return forecast;
            }
        };
    }

    private static ChatResponse response(String text) {
        return new ChatResponse(List.of(new Generation(new AssistantMessage(text))));
    }
}
