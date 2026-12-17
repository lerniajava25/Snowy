package se.lernia.snowy.auth;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import se.lernia.snowy.api.error.ApiProblemFactory;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class AuthControllerTests {

    private AuthService authService;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        authService = mock(AuthService.class);
        mockMvc = MockMvcBuilders.standaloneSetup(new AuthController(authService, true, "http://localhost:5173"))
                .setControllerAdvice(new AuthenticationExceptionHandler(new ApiProblemFactory()),
                        new se.lernia.snowy.api.ApiValidationExceptionHandler())
                .build();
    }

    @Test
    void insecureCookieRequiresExplicitLocalHttpOrigin() {
        org.junit.jupiter.api.Assertions.assertThrows(IllegalArgumentException.class,
                () -> new AuthController(authService, false, "https://example.test"));
        var local = new AuthController(authService, false, "http://localhost:5173");
        var request = new MockHttpServletRequest();
        request.addHeader("X-Snowy-Session-Id", java.util.UUID.randomUUID().toString());
        var cookie = local.logout("test-cookie", request).getHeaders().getFirst("Set-Cookie");
        org.junit.jupiter.api.Assertions.assertTrue(cookie.contains("HttpOnly") && !cookie.contains("Secure"));
    }

    @Test
    void requiresExactlyOneCanonicalSessionHeaderBeforeCredentialProcessing() throws Exception {
        String sid = java.util.UUID.randomUUID().toString();
        for (String action : java.util.List.of("refresh", "logout")) {
            for (String[] values : new String[][] {{}, {""}, {"invalid"}, {"1-2-3-4-5"},
                    {sid, sid}, {sid, java.util.UUID.randomUUID().toString()}, {sid + "," + sid}}) {
                var request = post("/api/v1/auth/" + action);
                for (String value : values) request.header("X-Snowy-Session-Id", value);
                mockMvc.perform(request)
                        .andExpect(status().isBadRequest())
                        .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                        .andExpect(header().doesNotExist("Set-Cookie"));
            }
        }
        verifyNoInteractions(authService);
    }

    @Test
    void emptyEmailReturnsValidationProblem() throws Exception {
        mockMvc.perform(post("/api/v1/auth/login").contentType("application/json")
                        .content("{\"email\":\"\",\"password\":\"secret\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.instance").value("/api/v1/auth/login"));
        verifyNoInteractions(authService);
    }

    @Test
    void malformedJsonReturnsSanitizedValidationProblem() throws Exception {
        mockMvc.perform(post("/api/v1/auth/login").contentType("application/json").content("{"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_REQUEST"))
                .andExpect(jsonPath("$.detail").value("The request is invalid."));
        verifyNoInteractions(authService);
    }

    @Test
    void credentialFailuresRemainGenericUnauthorizedProblems() throws Exception {
        when(authService.login(any(), any())).thenThrow(new BadCredentialsException("internal"));

        mockMvc.perform(post("/api/v1/auth/login").contentType("application/json")
                        .content("{\"email\":\"person@example.invalid\",\"password\":\"wrong\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"))
                .andExpect(jsonPath("$.detail").value("Unable to authenticate with the supplied credentials."));
    }

    @Test
    void rateLimitedLoginUsesOnlyTheSocketAddressAndReturnsTheRemainingSeconds() throws Exception {
        when(authService.login(any(), eq("192.0.2.1"))).thenThrow(new LoginRateLimitedException(17));
        mockMvc.perform(post("/api/v1/auth/login").contentType("application/json")
                        .with(request -> { request.setRemoteAddr("192.0.2.1"); return request; })
                        .header("X-Forwarded-For", "192.0.2.2").header("Forwarded", "for=192.0.2.3")
                        .content("{\"email\":\"person@example.invalid\",\"password\":\"wrong\"}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "17"))
                .andExpect(content().contentTypeCompatibleWith("application/problem+json"))
                .andExpect(jsonPath("$.status").value(429))
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"))
                .andExpect(jsonPath("$.detail").value("För många inloggningsförsök. Försök igen senare."))
                .andExpect(jsonPath("$.instance").value("/api/v1/auth/login"))
                .andExpect(jsonPath("$.accessToken").doesNotExist());
    }
}
