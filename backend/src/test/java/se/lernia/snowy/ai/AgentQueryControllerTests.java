package se.lernia.snowy.ai;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import se.lernia.snowy.api.error.ApiProblemFactory;
import se.lernia.snowy.config.CorsConfig;
import se.lernia.snowy.config.SecurityConfig;
import se.lernia.snowy.security.JwtCurrentUserConverter;
import se.lernia.snowy.weather.WeatherService;

import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = AgentQueryController.class, properties = {
        "app.frontend-url=http://localhost:5173",
        "app.jwt.secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
})
@Import({SecurityConfig.class, CorsConfig.class, ApiProblemFactory.class})
class AgentQueryControllerTests {

    private static final String PATH = "/api/v1/agent/queries";
    private static final String QUESTION = "Timmedel för nederbörden i Bergsviken idag?";
    private static final String BODY = "{\"question\":\"" + QUESTION + "\"}";

    @Autowired
    private MockMvc mockMvc;
    @MockitoBean
    private SnowSituationService service;
    @MockitoBean
    private JwtCurrentUserConverter currentUserConverter;

    @Test
    void rejectsAnonymousRequestsAndOrdinaryUsers() throws Exception {
        mockMvc.perform(post(PATH).contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post(PATH).with(jwt().authorities(new SimpleGrantedAuthority("ROLE_USER")))
                        .contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isForbidden());
        verifyNoInteractions(service);
    }

    @ParameterizedTest
    @ValueSource(strings = {"ROLE_AGENT", "ROLE_ADMIN"})
    void authorizedRolesReceiveTheDocumentedResponse(String role) throws Exception {
        when(service.answer(QUESTION)).thenReturn(new AgentAnswer("SMHI väntar 0,7 mm per timme."));

        mockMvc.perform(post(PATH).with(jwt().authorities(new SimpleGrantedAuthority(role)))
                        .contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.answer").value("SMHI väntar 0,7 mm per timme."))
                .andExpect(jsonPath("$.reportIds").isEmpty())
                .andExpect(jsonPath("$.generatedAt").isString());
    }

    @Test
    void returnsSourceReportIdsForSummaries() throws Exception {
        when(service.answer("Sammanfatta rapporterna"))
                .thenReturn(new AgentAnswer("Två rapporter.", List.of(12L, 14L)));

        mockMvc.perform(post(PATH).with(jwt().authorities(new SimpleGrantedAuthority("ROLE_AGENT")))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"question\":\"Sammanfatta rapporterna\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.answer").value("Två rapporter."))
                .andExpect(jsonPath("$.reportIds[0]").value(12))
                .andExpect(jsonPath("$.reportIds[1]").value(14));
    }

    @Test
    void validatesQuestionsBeforeCallingTheService() throws Exception {
        mockMvc.perform(post(PATH).with(jwt().authorities(new SimpleGrantedAuthority("ROLE_AGENT")))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"question\":\" \"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        verifyNoInteractions(service);
    }

    @Test
    void returnsATemporaryErrorWhenSmhiIsUnavailable() throws Exception {
        when(service.answer(QUESTION)).thenThrow(new WeatherService.Unavailable());

        mockMvc.perform(post(PATH).queryParam("ignored", "value")
                        .with(jwt().authorities(new SimpleGrantedAuthority("ROLE_AGENT")))
                        .contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.type").value("about:blank"))
                .andExpect(jsonPath("$.title").value("Service Unavailable"))
                .andExpect(jsonPath("$.instance").value(PATH))
                .andExpect(jsonPath("$.detail").value("Väderprognosen från SMHI är tillfälligt otillgänglig. Försök igen senare."))
                .andExpect(jsonPath("$.code").value("SERVICE_UNAVAILABLE"));
    }
}
