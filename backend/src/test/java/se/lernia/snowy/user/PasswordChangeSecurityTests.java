package se.lernia.snowy.user;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import se.lernia.snowy.config.CorsConfig;
import se.lernia.snowy.config.SecurityConfig;
import se.lernia.snowy.security.JwtCurrentUserConverter;
import se.lernia.snowy.api.error.ApiProblemFactory;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = UserController.class, properties = {
        "app.jwt.secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        "app.jwt.issuer=test-issuer",
        "app.jwt.audience=test-audience",
        "app.frontend-url=http://localhost:5173"
})
@AutoConfigureMockMvc
@Import({
        SecurityConfig.class,
        CorsConfig.class,
        ApiProblemFactory.class
})
class PasswordChangeSecurityTests {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private UserService userService;

    @MockitoBean
    private JwtCurrentUserConverter currentUserConverter;

    @Test
    void unauthenticatedPasswordChangeIsRejectedBeforeServiceCall() throws Exception {
        mockMvc.perform(put("/api/v1/users/me/password").contentType(APPLICATION_JSON)
                        .content("{\"currentPassword\":\"current\",\"newPassword\":\"new\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string("WWW-Authenticate", "Bearer"))
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));

        verify(userService, never()).changeOwnPassword(any(ChangeOwnPasswordRequest.class));
    }
}
