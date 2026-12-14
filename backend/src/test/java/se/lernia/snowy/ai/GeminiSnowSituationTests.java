package se.lernia.snowy.ai;

import java.time.Clock;
import java.time.ZonedDateTime;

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
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.junit.jupiter.SpringJUnitConfig;
import se.lernia.snowy.weather.WeatherService;
import se.lernia.snowy.weather.WeatherService.RemainingDayPrecipitation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

@EnabledIfEnvironmentVariable(named = "SNOWY_TEST_AGENT", matches = "true")
@ActiveProfiles("gemini")
@SpringJUnitConfig(classes = SnowSituationService.class, initializers = ConfigDataApplicationContextInitializer.class)
@ImportAutoConfiguration({GoogleGenAiChatAutoConfiguration.class, ChatClientAutoConfiguration.class,
        ToolCallingAutoConfiguration.class, SpringAiRetryAutoConfiguration.class})
class GeminiSnowSituationTests {

    @MockitoBean
    private WeatherService weather;
    @MockitoBean
    private ReportSummaryService reports;
    @MockitoBean
    private Clock clock;

    @Test
    void interpretsASwedishWeatherQuestion(@Autowired SnowSituationService service) {
        var from = ZonedDateTime.parse("2026-12-08T14:00:00+01:00[Europe/Stockholm]");
        when(clock.instant()).thenReturn(from.toInstant());
        when(weather.remainingDayPrecipitation(65.309, 21.389)).thenReturn(new RemainingDayPrecipitation(from, 0.75));

        assertThat(service.answer("Hur mycket nederbörd väntas i genomsnitt per timme i Bergsviken resten av dagen?").answer())
                .contains("Bergsviken", "0,75 mm nederbörd per timme");
    }
}
