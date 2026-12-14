package se.lernia.snowy.config;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import se.lernia.snowy.api.error.ApiProblemFactory;
import se.lernia.snowy.security.JwtCurrentUserConverter;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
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

    @Test
    void viteCanCheckBackendHealth() throws Exception {
        mockMvc.perform(options("/actuator/health")
                        .header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "GET"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:5173"));
    }
}
