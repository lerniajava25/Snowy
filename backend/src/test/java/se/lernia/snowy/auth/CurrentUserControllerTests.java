package se.lernia.snowy.auth;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import se.lernia.snowy.api.error.ApiExceptionHandler;
import se.lernia.snowy.api.error.ApiProblemFactory;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.organization.OrganizationRepository;
import se.lernia.snowy.security.CurrentUser;
import se.lernia.snowy.security.CurrentUserProvider;
import se.lernia.snowy.user.Role;
import se.lernia.snowy.user.User;
import se.lernia.snowy.user.UserRepository;

import java.time.Instant;
import java.util.Optional;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class CurrentUserControllerTests {
    private final UserRepository users = mock(UserRepository.class);
    private final Organization organization = new Organization("Test Municipality", Instant.EPOCH);
    private final User user = User.create(organization, "profile@example.test", "hash",
            "Anna", "Andersson", Role.AGENT, true, Instant.EPOCH);
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        ReflectionTestUtils.setField(organization, "id", 3L);
        ReflectionTestUtils.setField(user, "id", 7L);
        when(users.findWithOrganizationById(7L)).thenReturn(Optional.of(user));
        CurrentUserProvider identity = () -> new CurrentUser(7L, 3L, Role.USER);
        var profiles = new UserProfileService(identity, users, mock(OrganizationRepository.class));
        mvc = MockMvcBuilders.standaloneSetup(new CurrentUserController(profiles))
                .setControllerAdvice(new ApiExceptionHandler(new ApiProblemFactory()))
                .build();
    }

    @Test
    void returnsFreshProfileWithExplicitNullWhenAvatarIsMissing() throws Exception {
        mvc.perform(get("/api/v1/users/me"))
                .andExpect(status().isOk())
                .andExpect(content().json("""
                        {
                          "id": 7, "email": "profile@example.test",
                          "firstName": "Anna", "lastName": "Andersson", "role": "AGENT",
                          "organization": {"id": 3, "name": "Test Municipality"},
                          "avatarUpdatedAt": null
                        }
                        """, JsonCompareMode.STRICT));
    }

    @Test
    void returnsAvatarInstantWithoutStorageKey() throws Exception {
        user.updateAvatar("private.jpg", Instant.parse("2026-12-15T10:30:00Z"));
        user.changePassword("new-hash", Instant.parse("2026-12-15T11:00:00Z"));
        mvc.perform(get("/api/v1/users/me"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.avatarUpdatedAt").value("2026-12-15T10:30:00Z"))
                .andExpect(jsonPath("$.avatarKey").doesNotHaveJsonPath());
    }

    @Test
    void rejectsMissingUser() throws Exception {
        when(users.findWithOrganizationById(7L)).thenReturn(Optional.empty());
        assertUnauthorized();
    }

    @Test
    void rejectsDisabledUser() throws Exception {
        user.updateProfile(null, null, null, Role.AGENT, false, Instant.now());
        assertUnauthorized();
    }

    @Test
    void rejectsDisabledOrganization() throws Exception {
        ReflectionTestUtils.setField(organization, "enabled", false);
        assertUnauthorized();
    }

    @Test
    void rejectsChangedOrganization() throws Exception {
        ReflectionTestUtils.setField(organization, "id", 4L);
        assertUnauthorized();
    }

    private void assertUnauthorized() throws Exception {
        mvc.perform(get("/api/v1/users/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string("WWW-Authenticate", "Bearer"))
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }
}
