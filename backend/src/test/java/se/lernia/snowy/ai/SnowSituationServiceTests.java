package se.lernia.snowy.ai;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import se.lernia.snowy.weather.WeatherService;
import se.lernia.snowy.weather.WeatherService.RemainingDayPrecipitation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class SnowSituationServiceTests {

    private static final ZonedDateTime FROM = ZonedDateTime.parse("2026-12-08T14:00:00+01:00[Europe/Stockholm]");
    private static final Instant NOW = Instant.parse("2026-12-08T13:15:00Z");
    private final WeatherService weather = mock(WeatherService.class);
    private final ReportSummaryService reports = mock(ReportSummaryService.class);

    @Test
    void answersInSwedishUsingTheActualSmhiAverage() {
        String question = "Hur mycket nederbörd väntas per timme i Bergsviken resten av dagen {SMHI}?";
        ChatModel model = prompt -> {
            assertThat(prompt.getUserMessage().getText()).startsWith(question);
            return classification("HOURLY_WEATHER", "BERGSVIKEN");
        };
        when(weather.remainingDayPrecipitation(65.309, 21.389))
                .thenReturn(new RemainingDayPrecipitation(FROM, 0.75));

        assertThat(service(model).answer(question).answer())
                .contains("SMHI", "0,75 mm nederbörd per timme", "Bergsviken", "8 december kl. 14:00 till midnatt");
    }

    @Test
    void doesNotClaimAnAverageWhenHourlyValuesAreMissing() {
        when(weather.remainingDayPrecipitation(65.309, 21.389))
                .thenReturn(new RemainingDayPrecipitation(FROM, null));
        ChatModel model = prompt -> classification("HOURLY_WEATHER", "BERGSVIKEN");

        assertThat(service(model).answer("Timmedel i Bergsviken?").answer())
                .contains("saknar nederbördsvärden", "Bergsviken")
                .doesNotContain(" mm");
    }

    @Test
    void explainsTheSupportedQuestionWithoutCallingSmhi() {
        ChatModel model = prompt -> classification("UNSUPPORTED", "NONE");

        assertThat(service(model).answer("Sammanfatta rapporterna från förra året.").answer())
                .contains("per timme resten av dagen");
        verifyNoInteractions(weather, reports);
    }

    @Test
    void treatsGeminiClientFailuresAsTemporary() {
        ChatModel model = prompt -> {
            throw new RuntimeException("Failed to generate content");
        };
        var service = service(model);

        assertThatThrownBy(() -> service.answer("Timmedel i Bergsviken?"))
                .isInstanceOf(SnowSituationService.Unavailable.class);
        verifyNoInteractions(weather);
    }

    @Test
    void answersReportQuestionsWithoutFetchingWeather() {
        var summary = new AgentAnswer("Genomsnittligt uppmätt snödjup: 8 cm.", List.of(42L));
        when(reports.summarize(NOW)).thenReturn(summary);

        assertThat(service(prompt -> classification("REPORTS_24_HOURS", "NONE"))
                .answer("Sammanfatta rapporterna från de senaste 24 timmarna"))
                .isEqualTo(summary);
        verifyNoInteractions(weather);
    }

    @Test
    void routesTodaysSituationQuestionToTheDailyReportSummary() {
        var summary = new AgentAnswer("Dagens rapporter.", List.of(42L));
        when(reports.summarizeToday(NOW)).thenReturn(summary);

        assertThat(service(prompt -> classification("REPORTS_TODAY", "NONE")).answer("Hur ser läget ut idag?"))
                .isEqualTo(summary);
        verifyNoInteractions(weather);
    }

    @Test
    void averagesCompleteTownTotalsAndKeepsReportReferencesInCombinedAnswer() {
        var from = Instant.parse("2026-12-08T14:00:00Z");
        when(weather.totalPrecipitationFor24Hours(65.309, 21.389, from)).thenReturn(2.0);
        when(weather.totalPrecipitationFor24Hours(65.283, 21.410, from)).thenReturn(4.0);
        when(weather.totalPrecipitationFor24Hours(65.427, 21.693, from)).thenReturn(0.0);
        when(weather.totalPrecipitationFor24Hours(65.32, 21.48, from)).thenThrow(new WeatherService.Unavailable());
        when(weather.totalPrecipitationFor24Hours(65.35, 21.40, from)).thenReturn(null);
        when(weather.totalPrecipitationFor24Hours(65.345, 21.182, from)).thenReturn(null);
        when(reports.summarize(NOW)).thenReturn(new AgentAnswer("Genomsnittligt uppmätt snödjup: 8 cm.", List.of(42L)));

        var answer = service(prompt -> classification("REPORTS_24_HOURS_AND_WEATHER", "NONE"))
                .answer("Sammanfatta rapporterna från de senaste 24 timmarna och ge nederbördsprognosen för 24 timmar");

        assertThat(answer.answer()).contains("Rapporter\nGenomsnittligt uppmätt snödjup: 8 cm.", "SMHI-prognos",
                "2,0 mm nederbörd per ort", "8 december kl. 15:00 till 9 december kl. 15:00",
                "Orter i snittet: Bergsviken, Hortlax, Rosvik.", "prognos saknas för Piteå, Öjebyn, Roknäs.");
        assertThat(answer.reportIds()).containsExactly(42L);
    }

    private SnowSituationService service(ChatModel model) {
        return new SnowSituationService(ChatClient.builder(model), weather, reports, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    private static ChatResponse classification(String type, String place) {
        return new ChatResponse(List.of(new Generation(new AssistantMessage(
                "{\"type\":\"" + type + "\",\"place\":\"" + place + "\"}"))));
    }
}
