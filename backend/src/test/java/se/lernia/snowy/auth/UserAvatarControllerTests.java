package se.lernia.snowy.auth;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.ClassPathResource;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import se.lernia.snowy.api.error.ApiProblemFactory;
import se.lernia.snowy.config.CorsConfig;
import se.lernia.snowy.config.ImageStorageConfig;
import se.lernia.snowy.config.SecurityConfig;
import se.lernia.snowy.image.ImageStorageService;
import se.lernia.snowy.image.ImageValidator;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.security.JwtCurrentUserConverter;
import se.lernia.snowy.security.SecurityCurrentUserProvider;
import se.lernia.snowy.support.LocalImageStorageTestInitializer;
import se.lernia.snowy.user.Role;
import se.lernia.snowy.user.User;
import se.lernia.snowy.user.UserRepository;

import java.io.ByteArrayInputStream;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(controllers = UserAvatarController.class, properties = {
        "app.jwt.secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        "app.jwt.issuer=test-issuer", "app.jwt.audience=test-audience",
        "app.frontend-url=http://localhost:5173"
})
@ContextConfiguration(initializers = LocalImageStorageTestInitializer.class)
@Import({SecurityConfig.class, CorsConfig.class, ApiProblemFactory.class, JwtCurrentUserConverter.class,
        SecurityCurrentUserProvider.class, UserProfileService.class, UserAvatarService.class, ImageStorageConfig.class})
class UserAvatarControllerTests {
    private static final String PATH = "/api/v1/users/me/avatar";
    @Autowired MockMvc mvc;
    @Autowired JwtEncoder encoder;
    @Autowired ImageStorageService images;
    @Autowired ImageValidator validator;
    @MockitoBean UserRepository users;

    private final Organization organization = new Organization("Test", Instant.EPOCH);
    private final User user = User.create(organization, "user@example.test", "hash",
            "Test", "User", Role.USER, true, Instant.EPOCH);

    @BeforeEach
    void setUp() {
        ReflectionTestUtils.setField(organization, "id", 3L);
        ReflectionTestUtils.setField(user, "id", 7L);
        when(users.findWithOrganizationById(7L)).thenReturn(Optional.of(user));
    }

    private MockHttpServletRequestBuilder authenticatedGet() {
        Instant now = Instant.now();
        var claims = JwtClaimsSet.builder().issuer("test-issuer").audience(List.of("test-audience"))
                .subject("7").issuedAt(now).expiresAt(now.plusSeconds(60)).build();
        String token = encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
        return get(PATH).header("Authorization", "Bearer " + token);
    }

    @ParameterizedTest
    @EnumSource(Role.class)
    void streamsOwnImageForEveryRole(Role role) throws Exception {
        user.updateProfile(null, null, null, role, true, Instant.EPOCH);
        byte[] bytes = new ClassPathResource("images/lossless.webp").getContentAsByteArray();
        try (var image = validator.validate(new ByteArrayInputStream(bytes), "image/webp")) {
            user.updateAvatar(images.store(image).key(), Instant.EPOCH);
        }
        mvc.perform(authenticatedGet())
                .andExpect(status().isOk())
                .andExpect(content().contentType("image/webp"))
                .andExpect(header().longValue("Content-Length", bytes.length))
                .andExpect(header().string("Cache-Control", "private, no-store"))
                .andExpect(content().bytes(bytes));
    }

    @Test
    void requiresAuthenticationBeforeLookup() throws Exception {
        mvc.perform(get(PATH)).andExpect(status().isUnauthorized())
                .andExpect(header().string("WWW-Authenticate", "Bearer"))
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
        verifyNoInteractions(users);
    }

    @Test
    void rejectsClientSuppliedUserId() throws Exception {
        mvc.perform(authenticatedGet().queryParam("userId", "8")).andExpect(status().isBadRequest());
        verify(users, never()).findWithOrganizationById(8L);
    }

    @Test
    void rejectsDisabledUser() throws Exception {
        user.updateProfile(null, null, null, Role.USER, false, Instant.EPOCH);
        mvc.perform(authenticatedGet()).andExpect(status().isUnauthorized());
    }

    @Test
    void rejectsDisabledOrganization() throws Exception {
        ReflectionTestUtils.setField(organization, "enabled", false);
        mvc.perform(authenticatedGet()).andExpect(status().isUnauthorized());
    }

    @Test
    void missingAvatarReturnsNotFound() throws Exception {
        mvc.perform(authenticatedGet()).andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }

    @Test
    void missingStoredObjectReturnsSanitizedStorageError() throws Exception {
        String key = "00000000-0000-4000-8000-000000000000.jpg";
        user.updateAvatar(key, Instant.EPOCH);
        mvc.perform(authenticatedGet()).andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value("INTERNAL_ERROR"))
                .andExpect(content().string(not(containsString(key))));
    }
}
