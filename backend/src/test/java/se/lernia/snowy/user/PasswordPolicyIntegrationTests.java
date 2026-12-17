package se.lernia.snowy.user;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import se.lernia.snowy.auth.AuthService;
import se.lernia.snowy.auth.LoginRequest;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.organization.OrganizationRepository;
import se.lernia.snowy.support.LocalImageStorageTestInitializer;

import java.time.Instant;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@Testcontainers
@SpringBootTest(properties = {"app.jwt.secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        "app.jwt.issuer=test-issuer", "app.jwt.audience=test-audience",
        "app.frontend-url=http://localhost:5173", "management.endpoints.web.cors.allowed-origins=http://localhost:5173"})
@AutoConfigureMockMvc
@ContextConfiguration(initializers = LocalImageStorageTestInitializer.class)
class PasswordPolicyIntegrationTests {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @Autowired private MockMvc mvc;
    @Autowired private UserRepository users;
    @Autowired private OrganizationRepository organizations;
    @Autowired private AuthService auth;
    @Autowired private PasswordEncoder encoder;

    @Test
    void existingShortPasswordAllowsLoginAndChangeToEightCodePoints() throws Exception {
        String email = "legacy@example.test";
        String bearer = existingAdmin(email);
        changePassword(bearer, "abcdef😀")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

        String password = " abcde😀 ";
        changePassword(bearer, password).andExpect(status().isNoContent());
        auth.login(new LoginRequest(email, password), "127.0.0.1");
    }

    @Test
    void creationRequiresEightCodePointsAndPreservesTheExactPassword() throws Exception {
        String bearer = existingAdmin("admin@example.test");
        createUser(bearer, "abcdef😀")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

        String password = " abcda\u030A ";
        createUser(bearer, password).andExpect(status().isCreated());
        auth.login(new LoginRequest("new@example.test", password), "127.0.0.1");
    }

    private String existingAdmin(String email) {
        Organization org = organizations.save(new Organization("North", Instant.now()));
        users.saveAndFlush(User.create(org, email, encoder.encode("old"), "Sam", "Test",
                Role.ADMIN, true, Instant.now()));
        return "Bearer " + auth.login(new LoginRequest(email, "old"), "127.0.0.1").body().accessToken();
    }

    private ResultActions changePassword(String bearer, String password) throws Exception {
        return mvc.perform(put("/api/v1/users/me/password").header("Authorization", bearer)
                .contentType("application/json").content("""
                        {"currentPassword":"old","newPassword":"%s"}
                        """.formatted(password)));
    }

    private ResultActions createUser(String bearer, String password) throws Exception {
        return mvc.perform(post("/api/v1/users").header("Authorization", bearer)
                .contentType("application/json").content("""
                        {"email":"new@example.test","password":"%s","firstName":"Sam","lastName":"Test","role":"USER"}
                        """.formatted(password)));
    }
}
