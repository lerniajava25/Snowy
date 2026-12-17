package se.lernia.snowy.ai;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.client.RestClient;
import se.lernia.snowy.api.error.ApiProblemFactory;
import se.lernia.snowy.weather.WeatherService;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class WeatherAgentFlowTests {

    @Test
    void answersAWeatherQuestionUsingHourlySmhiDataThroughMidnight() throws Exception {
        String question = "Hur mycket nederbörd väntas i genomsnitt per timme i Bergsviken resten av dagen?";
        Clock clock = Clock.fixed(Instant.parse("2026-12-08T21:15:00Z"), ZoneOffset.UTC);
        RestClient.Builder client = RestClient.builder().baseUrl("https://smhi.test");
        MockRestServiceServer smhi = MockRestServiceServer.bindTo(client).build();
        smhi.expect(requestTo("https://smhi.test/createdtime.json"))
                .andRespond(withSuccess("{\"createdTime\":\"2026-12-08T21:00:00Z\"}", MediaType.APPLICATION_JSON));
        smhi.expect(request -> assertThat(request.getURI().getPath())
                        .isEqualTo("/geotype/point/lon/21.389/lat/65.309/data.json"))
                .andRespond(withSuccess("""
                        {"createdTime":"2026-12-08T21:00:00Z","timeSeries":[
                          {"time":"2026-12-08T22:00:00Z","intervalParametersStartTime":"2026-12-08T21:00:00Z",
                           "data":{"precipitation_amount_mean":1.0}},
                          {"time":"2026-12-08T23:00:00Z","intervalParametersStartTime":"2026-12-08T22:00:00Z",
                           "data":{"precipitation_amount_mean":0.5}},
                          {"time":"2026-12-09T00:00:00Z","intervalParametersStartTime":"2026-12-08T23:00:00Z",
                           "data":{"precipitation_amount_mean":9.0}}
                        ]}
                        """, MediaType.APPLICATION_JSON));
        ChatModel gemini = prompt -> {
            assertThat(prompt.getUserMessage().getText()).startsWith(question);
            return new ChatResponse(List.of(new Generation(new AssistantMessage(
                    "{\"type\":\"HOURLY_WEATHER\",\"place\":\"BERGSVIKEN\"}"))));
        };
        var agent = new SnowSituationService(ChatClient.builder(gemini), new WeatherService(client.build(), clock),
                mock(ReportSummaryService.class), clock);
        var mvc = MockMvcBuilders.standaloneSetup(
                new AgentQueryController(Optional.of(agent), clock, new ApiProblemFactory())).build();

        mvc.perform(post("/api/v1/agent/queries").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"question\":\"" + question + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.answer").value("SMHI väntar i genomsnitt 0,75 mm nederbörd per timme "
                        + "i Bergsviken från 8 december kl. 22:00 till midnatt."))
                .andExpect(jsonPath("$.reportIds").isEmpty())
                .andExpect(jsonPath("$.generatedAt").value("2026-12-08T21:15:00Z"));
        smhi.verify();
    }
}
