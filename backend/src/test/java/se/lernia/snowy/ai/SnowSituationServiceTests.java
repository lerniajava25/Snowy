package se.lernia.snowy.ai;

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
    private final WeatherService weather = mock(WeatherService.class);

    @Test
    void answersInSwedishUsingTheActualSmhiAverage() {
        String question = "Hur mycket nederbörd väntas per timme i Bergsviken resten av dagen {SMHI}?";
        ChatModel model = prompt -> {
            assertThat(prompt.getUserMessage().getText()).startsWith(question);
            return classification("BERGSVIKEN");
        };
        when(weather.remainingDayPrecipitation(65.309, 21.389))
                .thenReturn(new RemainingDayPrecipitation(FROM, 0.75));

        assertThat(new SnowSituationService(ChatClient.builder(model), weather).answer(question))
                .contains("SMHI", "0,75 mm nederbörd per timme", "Bergsviken", "8 december kl. 14:00 till midnatt");
    }

    @Test
    void doesNotClaimAnAverageWhenHourlyValuesAreMissing() {
        when(weather.remainingDayPrecipitation(65.309, 21.389))
                .thenReturn(new RemainingDayPrecipitation(FROM, null));
        ChatModel model = prompt -> classification("BERGSVIKEN");

        assertThat(new SnowSituationService(ChatClient.builder(model), weather).answer("Timmedel i Bergsviken?"))
                .contains("saknar nederbördsvärden", "Bergsviken")
                .doesNotContain(" mm");
    }

    @Test
    void explainsTheSupportedQuestionWithoutCallingSmhi() {
        ChatModel model = prompt -> classification("UNSUPPORTED");

        assertThat(new SnowSituationService(ChatClient.builder(model), weather).answer("Sammanfatta rapporterna."))
                .contains("per timme resten av dagen");
        verifyNoInteractions(weather);
    }

    @Test
    void treatsGeminiClientFailuresAsTemporary() {
        ChatModel model = prompt -> {
            throw new RuntimeException("Failed to generate content");
        };
        var service = new SnowSituationService(ChatClient.builder(model), weather);

        assertThatThrownBy(() -> service.answer("Timmedel i Bergsviken?"))
                .isInstanceOf(SnowSituationService.Unavailable.class);
        verifyNoInteractions(weather);
    }

    private static ChatResponse classification(String place) {
        return new ChatResponse(List.of(new Generation(new AssistantMessage("{\"place\":\"" + place + "\"}"))));
    }
}
