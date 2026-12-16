package se.lernia.snowy.user;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import se.lernia.snowy.auth.AuthService;
import se.lernia.snowy.auth.LoginRequest;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.organization.OrganizationRepository;
import se.lernia.snowy.support.LocalImageStorageTestInitializer;

import java.time.Instant;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@Testcontainers
@SpringBootTest(properties = {"app.jwt.secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        "app.jwt.issuer=test-issuer", "app.jwt.audience=test-audience",
        "app.frontend-url=http://localhost:5173", "management.endpoints.web.cors.allowed-origins=http://localhost:5173"})
@AutoConfigureMockMvc
@ContextConfiguration(initializers = LocalImageStorageTestInitializer.class)
class DeletedUserAccessIntegrationTests {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
    }

    private static final String PASSWORD = "test-only-password";
    @Autowired private MockMvc mvc;
    @Autowired private UserRepository users;
    @Autowired private OrganizationRepository organizations;
    @Autowired private AuthService auth;
    @Autowired private PasswordEncoder encoder;
    @Autowired private TransactionTemplate transactions;

    private Organization own;
    private User admin;
    private String bearer;
    private String hash;

    @BeforeEach
    void setUp() {
        hash = encoder.encode(PASSWORD);
        own = organizations.save(new Organization("North", Instant.now()));
        admin = account(own, Role.ADMIN, true);
        bearer = login(admin);
    }

    private User account(Organization organization, Role role, boolean enabled) {
        return users.saveAndFlush(User.create(organization, UUID.randomUUID() + "@example.test",
                hash, "Sam", "Test", role, enabled, Instant.now()));
    }

    private String login(User user) {
        return "Bearer " + auth.login(new LoginRequest(user.getEmail(), PASSWORD)).accessToken();
    }

    private void softDelete(User user) {
        user.softDelete(Instant.now(), users::existsByEmailIgnoreCase);
        users.saveAndFlush(user);
    }

    @Test
    void excludesDeletedAccountsBeforePaginationAndCounting() throws Exception {
        softDelete(account(own, Role.USER, true));
        User inactive = account(own, Role.USER, false);
        softDelete(account(own, Role.ADMIN, false));
        User active = account(own, Role.AGENT, true);
        account(organizations.save(new Organization("South", Instant.now())), Role.USER, false);

        assertPage("", 0, 3, admin);
        assertPage("", 1, 3, inactive);
        assertPage("", 2, 3, active);
        assertPage("&enabled=false", 0, 1, inactive);
        assertPage("&enabled=true", 0, 2, admin);
        assertPage("&enabled=true", 1, 2, active);
    }

    private void assertPage(String filter, int page, int total, User expected) throws Exception {
        mvc.perform(get("/api/v1/users?size=1&sort=id,asc&page=" + page + filter)
                        .header("Authorization", bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(expected.getId()))
                .andExpect(jsonPath("$.totalElements").value(total))
                .andExpect(jsonPath("$.totalPages").value(total));
    }

    @Test
    void getAndPatchHideDeletedAndForeignAccountsButAllowReactivation() throws Exception {
        User deleted = account(own, Role.USER, true);
        softDelete(deleted);
        User foreign = account(organizations.save(new Organization("South", Instant.now())), Role.USER, false);
        for (User hidden : new User[]{deleted, foreign}) {
            mvc.perform(get("/api/v1/users/{id}", hidden.getId()).header("Authorization", bearer))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
            mvc.perform(patch("/api/v1/users/{id}", hidden.getId()).header("Authorization", bearer)
                            .contentType("application/json").content("{\"enabled\":true}"))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
            assertFalse(users.findById(hidden.getId()).orElseThrow().isEnabled());
        }

        User inactive = account(own, Role.USER, false);
        mvc.perform(get("/api/v1/users/{id}", inactive.getId()).header("Authorization", bearer))
                .andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(false));
        mvc.perform(patch("/api/v1/users/{id}", inactive.getId()).header("Authorization", bearer)
                        .contentType("application/json").content("{\"enabled\":true}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(true));
        assertTrue(users.findById(inactive.getId()).orElseThrow().isEnabled());
    }

    @Test
    void deletionRejectsLoginAndPreviouslyValidTokenIncludingProfileWrites() throws Exception {
        account(own, Role.ADMIN, true);
        String original = admin.getEmail();
        mvc.perform(get("/api/v1/users/me").header("Authorization", bearer)).andExpect(status().isOk());
        long before = users.countActiveByRole(Role.ADMIN);
        softDelete(admin);
        assertEquals(before - 1, users.countActiveByRole(Role.ADMIN));
        assertTrue(users.existsByEmailIgnoreCase(admin.getEmail()));
        assertTrue(users.findByEmailIgnoreCase(admin.getEmail()).isEmpty());
        assertTrue(users.findWithOrganizationById(admin.getId()).isEmpty());
        transactions.executeWithoutResult(status -> assertTrue(users.findByIdForUpdate(admin.getId()).isEmpty()));

        for (String email : new String[]{original, admin.getEmail()}) {
            mvc.perform(post("/api/v1/auth/login").contentType("application/json")
                            .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));
        }
        mvc.perform(get("/api/v1/users/me").header("Authorization", bearer))
                .andExpect(status().isUnauthorized());
        mvc.perform(put("/api/v1/users/me/password").header("Authorization", bearer)
                        .contentType("application/json")
                        .content("{\"currentPassword\":\"test-only-password\",\"newPassword\":\"changed-password\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(multipart(HttpMethod.PUT, "/api/v1/users/me/avatar")
                        .file("image", new byte[]{1}).header("Authorization", bearer))
                .andExpect(status().isUnauthorized());
        User retained = users.findById(admin.getId()).orElseThrow();
        assertNotNull(retained.getDeletedAt());
        assertNull(retained.getAvatarKey());
        assertEquals(admin.getPasswordHash(), retained.getPasswordHash());
    }
}
