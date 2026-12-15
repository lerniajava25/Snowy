package se.lernia.snowy.auth;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.image.ImageContent;
import se.lernia.snowy.image.ImageStorageService;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.security.CurrentUser;
import se.lernia.snowy.user.Role;
import se.lernia.snowy.user.User;
import se.lernia.snowy.user.UserRepository;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class UserAvatarServiceTests {
    private final ImageStorageService images = mock(ImageStorageService.class);
    private final UserProfileService profiles = mock(UserProfileService.class);
    private final UserAvatarService avatars = new UserAvatarService(profiles, images);

    @Test
    void noAvatarSkipsStorage() {
        var error = assertThrows(ResponseStatusException.class, avatars::openOwnAvatar);
        assertEquals(HttpStatus.NOT_FOUND, error.getStatusCode());
        verifyNoInteractions(images);
    }

    @Test
    void changedMembershipBlocksStorageAccess() {
        UserRepository users = mock(UserRepository.class);
        Organization organization = mock(Organization.class);
        when(organization.isEnabled()).thenReturn(true);
        when(organization.getId()).thenReturn(4L);
        User user = mock(User.class);
        when(user.isEnabled()).thenReturn(true);
        when(user.getOrganization()).thenReturn(organization);
        when(users.findWithOrganizationById(7L)).thenReturn(Optional.of(user));
        var service = new UserAvatarService(new UserProfileService(
                () -> new CurrentUser(7L, 3L, Role.ADMIN), users), images);
        var error = assertThrows(ResponseStatusException.class, service::openOwnAvatar);
        assertEquals(HttpStatus.UNAUTHORIZED, error.getStatusCode());
        verifyNoInteractions(images);
    }

    @Test
    void controllerClosesOpenedContentEvenWhenTransferFails() throws IOException {
        when(profiles.getCurrentAvatarKey()).thenReturn("private.jpg");
        ImageContent content = mock(ImageContent.class);
        when(images.open("private.jpg")).thenReturn(content);
        InputStream stream = mock(InputStream.class);
        when(content.stream()).thenReturn(stream);
        when(stream.transferTo(any(OutputStream.class))).thenThrow(new IOException());
        var controller = new UserAvatarController(avatars);
        assertThrows(IOException.class, () -> controller.getOwnAvatar(
                new MockHttpServletRequest(), new MockHttpServletResponse()));
        verify(content).close();
    }
}
