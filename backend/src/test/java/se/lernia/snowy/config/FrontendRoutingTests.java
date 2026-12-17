package se.lernia.snowy.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.http.HttpMethod;
import se.lernia.snowy.api.error.ApiProblemFactory;
import se.lernia.snowy.security.JwtCurrentUserConverter;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.forwardedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = FrontendConfig.class, properties = {
        "app.jwt.secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        "app.jwt.issuer=test-issuer",
        "app.jwt.audience=test-audience",
        "app.frontend-url=http://localhost:5173"
})
@Import({FrontendConfig.class, SecurityConfig.class, CorsConfig.class, ApiProblemFactory.class})
class FrontendRoutingTests {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private JwtCurrentUserConverter currentUserConverter;

    @Test
    void frontendRoutesArePublicAndReportApiRequiresAuthentication() throws Exception {
        for (String page : new String[]{"/", "/logga-in", "/rapporter/42"}) {
            mockMvc.perform(get(page))
                    .andExpect(status().isOk())
                    .andExpect(forwardedUrl("/index.html"));
        }

        mockMvc.perform(get("/api/v1/reports/42"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "/karta", "/vader", "/forfragningar/ny", "/forfragningar/42", "/forfragningar/987",
            "/forfragningar/42/utfor", "/forfragningar/987/utfor",
            "/rapporter/42/forfragan", "/rapporter/987/forfragan"
    })
    void directNavigationAndHeadForwardToAppShell(String page) throws Exception {
        for (HttpMethod method : new HttpMethod[]{HttpMethod.GET, HttpMethod.HEAD}) {
            mockMvc.perform(request(method, page))
                    .andExpect(status().isOk())
                    .andExpect(forwardedUrl("/index.html"));
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "/api/v1/reports", "/api/v1/reports/42", "/api/v1/reports/42/image",
            "/api/v1/measurement-requests", "/api/v1/measurement-requests/42",
            "/api/v1/users/me", "/api/v1/users", "/api/v1/weather"
    })
    void protectedApisStillRequireAuthentication(String path) throws Exception {
        for (HttpMethod method : new HttpMethod[]{HttpMethod.GET, HttpMethod.HEAD, HttpMethod.POST}) {
            mockMvc.perform(request(method, path))
                    .andExpect(status().isUnauthorized())
                    .andExpect(header().string("WWW-Authenticate", "Bearer"))
                    .andExpect(result -> assertThat(result.getResponse().getForwardedUrl()).isNull());
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "/karta", "/vader", "/forfragningar/ny", "/forfragningar/42",
            "/forfragningar/42/utfor", "/rapporter/42/forfragan"
    })
    void frontendRoutesDoNotPermitMutationMethods(String page) throws Exception {
        for (HttpMethod method : new HttpMethod[]{HttpMethod.POST, HttpMethod.PUT, HttpMethod.PATCH, HttpMethod.DELETE}) {
            mockMvc.perform(request(method, page))
                    .andExpect(status().isUnauthorized())
                    .andExpect(result -> assertThat(result.getResponse().getForwardedUrl()).isNull());
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "/unknown-page", "/karta/extra", "/forfragningar/42/unknown",
            "/forfragningar/42/utfor/extra", "/rapporter/42/forfragan/extra"
    })
    void unknownPathsAreNotPublicOrForwarded(String path) throws Exception {
        for (HttpMethod method : new HttpMethod[]{HttpMethod.GET, HttpMethod.HEAD}) {
            mockMvc.perform(request(method, path))
                    .andExpect(status().isUnauthorized())
                    .andExpect(result -> assertThat(result.getResponse().getForwardedUrl()).isNull());
        }
    }

    @Test
    void viteCanCheckBackendHealth() throws Exception {
        mockMvc.perform(options("/actuator/health")
                        .header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "GET"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:5173"));
    }
}
