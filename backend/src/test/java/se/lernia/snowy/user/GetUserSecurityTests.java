package se.lernia.snowy.user;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpMethod;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import se.lernia.snowy.api.error.ApiProblemFactory;
import se.lernia.snowy.auth.CurrentUserController;
import se.lernia.snowy.auth.UserAvatarController;
import se.lernia.snowy.auth.UserAvatarService;
import se.lernia.snowy.auth.UserProfileService;
import se.lernia.snowy.config.CorsConfig;
import se.lernia.snowy.config.SecurityConfig;
import se.lernia.snowy.image.ImageContent;
import se.lernia.snowy.security.JwtCurrentUserConverter;

import java.io.InputStream;

import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(controllers = {UserController.class, CurrentUserController.class, UserAvatarController.class},
        properties = {
                "app.jwt.secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
                "app.jwt.issuer=test-issuer",
                "app.jwt.audience=test-audience",
                "app.frontend-url=http://localhost:5173"
        })
@Import({SecurityConfig.class, CorsConfig.class, ApiProblemFactory.class})
class GetUserSecurityTests {
    @Autowired private MockMvc mvc;
    @MockitoBean private UserService users;
    @MockitoBean private UserProfileService profiles;
    @MockitoBean private UserAvatarService avatars;
    @MockitoBean private JwtCurrentUserConverter converter;

    @Test
    void anonymousDeleteIsRejected() throws Exception {
        mvc.perform(delete("/api/v1/users/55"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
        verifyNoInteractions(users);
    }

    @ParameterizedTest
    @EnumSource(value = Role.class, names = {"USER", "AGENT"})
    void nonAdminCannotDelete(Role role) throws Exception {
        mvc.perform(delete("/api/v1/users/55").with(user("caller").roles(role.name())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
        verifyNoInteractions(users);
    }

    @ParameterizedTest
    @ValueSource(strings = {"abc", "0", "-1", "9007199254740992", "9223372036854775808"})
    @WithMockUser(roles = "ADMIN")
    void deleteRejectsInvalidIds(String id) throws Exception {
        mvc.perform(delete("/api/v1/users/{id}", id))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        verifyNoInteractions(users);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    void deleteReportsLastAdminConflict() throws Exception {
        doThrow(new ActiveAdminRequiredException()).when(users).deleteUser(55L);
        mvc.perform(delete("/api/v1/users/55"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ACTIVE_ADMIN_REQUIRED"));
    }

    @Test
    void anonymousRequestIsRejected() throws Exception {
        mvc.perform(get("/api/v1/users/55"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
        verifyNoInteractions(users);
    }

    @ParameterizedTest
    @EnumSource(value = Role.class, names = {"USER", "AGENT"})
    void nonAdminIsRejectedBeforeServiceCall(Role role) throws Exception {
        mvc.perform(get("/api/v1/users/55").with(user("caller").roles(role.name())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
        verifyNoInteractions(users);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    void adminCanGetUser() throws Exception {
        mvc.perform(get("/api/v1/users/55")).andExpect(status().isOk());
        verify(users).getUser(55L);
    }

    @Test
    void anonymousAvatarRequestIsRejected() throws Exception {
        mvc.perform(get("/api/v1/users/55/avatar"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
        verifyNoInteractions(avatars);
    }

    @ParameterizedTest
    @EnumSource(value = Role.class, names = {"USER", "AGENT"})
    void nonAdminCannotReadAnotherAvatar(Role role) throws Exception {
        mvc.perform(get("/api/v1/users/55/avatar").with(user("caller").roles(role.name())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
        verifyNoInteractions(avatars);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    void adminCanReadAnotherAvatar() throws Exception {
        ImageContent image = mock(ImageContent.class);
        when(image.stream()).thenReturn(InputStream.nullInputStream());
        when(image.mediaType()).thenReturn("image/png");
        when(avatars.openUserAvatar(55L)).thenReturn(image);

        mvc.perform(get("/api/v1/users/55/avatar")).andExpect(status().isOk());
        verify(avatars, only()).openUserAvatar(55L);
    }

    @ParameterizedTest
    @ValueSource(strings = {"abc", "0", "-1", "9007199254740992", "9223372036854775808"})
    @WithMockUser(roles = "ADMIN")
    void avatarRejectsInvalidIds(String id) throws Exception {
        mvc.perform(get("/api/v1/users/{id}/avatar", id))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        verifyNoInteractions(avatars);
    }

    @ParameterizedTest
    @EnumSource(Role.class)
    void allRolesCanAccessOwnProfile(Role role) throws Exception {
        var caller = user("caller").roles(role.name());
        ImageContent image = mock(ImageContent.class);
        when(image.stream()).thenReturn(InputStream.nullInputStream());
        when(image.mediaType()).thenReturn("image/png");
        when(avatars.openOwnAvatar()).thenReturn(image);

        mvc.perform(get("/api/v1/users/me").with(caller)).andExpect(status().isOk());
        verify(profiles).getCurrentUser();
        mvc.perform(get("/api/v1/users/me/avatar").with(caller)).andExpect(status().isOk());
        verify(avatars).openOwnAvatar();
        mvc.perform(multipart(HttpMethod.PUT, "/api/v1/users/me/avatar")
                        .file("image", new byte[]{1}).with(caller))
                .andExpect(status().isOk());
        verify(avatars).replaceOwnAvatar(any(), any());
        mvc.perform(put("/api/v1/users/me/password").with(caller).contentType("application/json")
                        .content("""
                                {"currentPassword":"current-secret","newPassword":"new-secret"}
                                """))
                .andExpect(status().isNoContent());
        verify(users).changeOwnPassword(any());
        verify(users, never()).getUser(any());
        verify(avatars, never()).openUserAvatar(any());
    }
}
