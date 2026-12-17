package se.lernia.snowy.auth;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.transaction.*;
import org.springframework.transaction.support.AbstractPlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionStatus;
import se.lernia.snowy.api.error.ApiProblemFactory;
import se.lernia.snowy.image.*;
import se.lernia.snowy.organization.OrganizationRepository;
import java.time.Clock;
import java.time.Instant;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.server.ResponseStatusException;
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
    private final UserRepository users = mock(UserRepository.class);
    private final ImageValidator validator = mock(ImageValidator.class);
    private final TestTransactions transactions = new TestTransactions();
    private final UserAvatarService avatars = service(profiles);

    private UserAvatarService service(UserProfileService profiles) {
        return new UserAvatarService(profiles, images, validator, users, Clock.systemUTC(), transactions);
    }

    @Test
    void noAvatarSkipsStorage() {
        var error = assertThrows(ResponseStatusException.class, avatars::openOwnAvatar);
        assertEquals(HttpStatus.NOT_FOUND, error.getStatusCode());
        verifyNoInteractions(images);
    }

    @Test
    void missingImageOpensReplacementOnce() {
        when(profiles.getCurrentAvatarKey()).thenReturn("old.jpg", "new.jpg");
        when(images.open("old.jpg")).thenThrow(new ImageStorageException(ImageStorageException.Reason.MISSING));
        var replacement = mock(ImageContent.class);
        when(images.open("new.jpg")).thenReturn(replacement);

        assertSame(replacement, avatars.openOwnAvatar());
        verify(images).open("old.jpg");
        verify(images).open("new.jpg");
        verify(profiles, times(2)).getCurrentAvatarKey();
    }

    @Test
    void missingReplacementDoesNotTriggerAnotherLookup() {
        when(profiles.getCurrentAvatarKey()).thenReturn("old.jpg", "new.jpg");
        when(images.open("old.jpg")).thenThrow(new ImageStorageException(ImageStorageException.Reason.MISSING));
        var second = new ImageStorageException(ImageStorageException.Reason.MISSING);
        when(images.open("new.jpg")).thenThrow(second);

        assertSame(second, assertThrows(ImageStorageException.class, avatars::openOwnAvatar));
        verify(profiles, times(2)).getCurrentAvatarKey();
        verify(images).open("new.jpg");
    }

    @Test
    void unchangedKeyPreservesOriginalMissingError() {
        when(profiles.getCurrentAvatarKey()).thenReturn("old.jpg");
        var missing = new ImageStorageException(ImageStorageException.Reason.MISSING);
        when(images.open("old.jpg")).thenThrow(missing);

        assertSame(missing, assertThrows(ImageStorageException.class, avatars::openOwnAvatar));
        verify(profiles, times(2)).getCurrentAvatarKey();
        verify(images).open("old.jpg");
    }

    @Test
    void clearedKeyReturnsNotFoundWithoutRetry() {
        when(profiles.getCurrentAvatarKey()).thenReturn("old.jpg").thenReturn(null);
        when(images.open("old.jpg")).thenThrow(new ImageStorageException(ImageStorageException.Reason.MISSING));

        var error = assertThrows(ResponseStatusException.class, avatars::openOwnAvatar);
        assertEquals(HttpStatus.NOT_FOUND, error.getStatusCode());
        verify(images, only()).open("old.jpg");
    }

    @ParameterizedTest
    @EnumSource(value = ImageStorageException.Reason.class, mode = EnumSource.Mode.EXCLUDE, names = "MISSING")
    void otherStorageErrorsSkipLookupAndRetry(ImageStorageException.Reason reason) {
        when(profiles.getCurrentAvatarKey()).thenReturn("old.jpg", "new.jpg");
        var failure = new ImageStorageException(reason);
        when(images.open("old.jpg")).thenThrow(failure);

        assertSame(failure, assertThrows(ImageStorageException.class, avatars::openOwnAvatar));
        verify(profiles).getCurrentAvatarKey();
        verify(images, only()).open("old.jpg");
    }

    @Test
    void missingImageOfAnotherUserOpensReplacementOnce() {
        when(profiles.getAvatarKeyForAdmin(8L)).thenReturn("old.jpg", "new.jpg");
        when(images.open("old.jpg")).thenThrow(new ImageStorageException(ImageStorageException.Reason.MISSING));
        var replacement = mock(ImageContent.class);
        when(images.open("new.jpg")).thenReturn(replacement);

        assertSame(replacement, avatars.openUserAvatar(8L));
        verify(profiles, times(2)).getAvatarKeyForAdmin(8L);
        verify(profiles, never()).getCurrentAvatarKey();
    }

    @Test
    void clearedKeyOfAnotherUserReturnsNotFoundWithoutRetry() {
        when(profiles.getAvatarKeyForAdmin(8L)).thenReturn("old.jpg").thenReturn(null);
        when(images.open("old.jpg")).thenThrow(new ImageStorageException(ImageStorageException.Reason.MISSING));

        var error = assertThrows(ResponseStatusException.class, () -> avatars.openUserAvatar(8L));
        assertEquals(HttpStatus.NOT_FOUND, error.getStatusCode());
        verify(images, only()).open("old.jpg");
    }

    @ParameterizedTest
    @EnumSource(value = Role.class, names = {"USER", "AGENT"})
    void nonAdminCannotOpenAnotherAvatar(Role role) {
        Organization organization = mock(Organization.class);
        when(organization.isEnabled()).thenReturn(true);
        when(organization.getId()).thenReturn(3L);
        User caller = User.create(organization, "caller@example.test", "hash",
                "Test", "Caller", role, true, Instant.EPOCH);
        when(users.findWithOrganizationById(7L)).thenReturn(Optional.of(caller));
        // The persisted role decides, even when the request identity still says ADMIN.
        var service = service(new UserProfileService(
                () -> new CurrentUser(7L, 3L, Role.ADMIN), users, mock(OrganizationRepository.class)));

        assertThrows(AccessDeniedException.class, () -> service.openUserAvatar(8L));
        verify(users, never()).findByIdAndOrganization_Id(any(), any());
        verifyNoInteractions(images);
    }

    @Test
    void changedMembershipDuringLookupBlocksRetry() {
        Organization organization = mock(Organization.class);
        when(organization.isEnabled()).thenReturn(true);
        when(organization.getId()).thenReturn(3L, 4L);
        User account = mock(User.class);
        when(account.isEnabled()).thenReturn(true);
        when(account.getOrganization()).thenReturn(organization);
        when(account.getAvatarKey()).thenReturn("old.jpg", "new.jpg");
        when(users.findWithOrganizationById(7L)).thenReturn(Optional.of(account));
        var service = service(new UserProfileService(
                () -> new CurrentUser(7L, 3L, Role.ADMIN), users, mock(OrganizationRepository.class)));
        when(images.open("old.jpg")).thenThrow(new ImageStorageException(ImageStorageException.Reason.MISSING));

        var error = assertThrows(ResponseStatusException.class, service::openOwnAvatar);
        assertEquals(HttpStatus.UNAUTHORIZED, error.getStatusCode());
        verify(users, times(2)).findWithOrganizationById(7L);
        verify(images, only()).open("old.jpg");
    }

    @Test
    void changedMembershipBlocksStorageAccess() {
        Organization organization = mock(Organization.class);
        when(organization.isEnabled()).thenReturn(true);
        when(organization.getId()).thenReturn(4L);
        User user = mock(User.class);
        when(user.isEnabled()).thenReturn(true);
        when(user.getOrganization()).thenReturn(organization);
        when(users.findWithOrganizationById(7L)).thenReturn(Optional.of(user));
        var service = service(new UserProfileService(
                () -> new CurrentUser(7L, 3L, Role.ADMIN), users, mock(OrganizationRepository.class)));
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
        var controller = new UserAvatarController(avatars, new ApiProblemFactory());
        assertThrows(IOException.class, () -> controller.getOwnAvatar(
                new MockHttpServletRequest(), new MockHttpServletResponse()));
        verify(content).close();
    }

    private final InputStream input = InputStream.nullInputStream();
    private final User user = User.create(new Organization("Test", Instant.EPOCH), "test@example.test",
            "hash", "Test", "Person", Role.USER, true, Instant.EPOCH);

    private void prepareReplacement() {
        user.updateAvatar("old.jpg", Instant.EPOCH);
        var identity = new CurrentUser(7L, 3L, Role.USER);
        when(profiles.requireActiveIdentity()).thenReturn(identity);
        when(profiles.lockActiveUser(identity)).thenReturn(user);
        when(validator.validate(input, "image/jpeg")).thenReturn(mock(ValidatedImage.class));
        when(images.store(any())).thenReturn(new StoredImage("new.jpg", "image/jpeg", 12));
    }

    @Test
    void storageFailureDoesNotStartWriteOrDeleteAnything() {
        prepareReplacement();
        when(images.store(any())).thenThrow(new ImageStorageException(ImageStorageException.Reason.FAILURE));
        assertThrows(ImageStorageException.class, () -> avatars.replaceOwnAvatar(input, "image/jpeg"));
        verify(profiles, never()).lockActiveUser(any());
        verify(images, never()).delete(any());
    }

    @Test
    void flushFailureCleansOnlyStagedImageAfterRollback() {
        prepareReplacement();
        doThrow(new IllegalStateException()).when(users).flush();
        assertThrows(IllegalStateException.class, () -> avatars.replaceOwnAvatar(input, "image/jpeg"));
        assertTrue(transactions.rolledBack);
        verify(images).delete("new.jpg");
        verify(images, never()).delete("old.jpg");
    }

    @Test
    void unknownCommitKeepsBothImages() {
        prepareReplacement();
        transactions.commitFailure = new TransactionSystemException("Uncertain commit");
        assertThrows(TransactionSystemException.class, () -> avatars.replaceOwnAvatar(input, "image/jpeg"));
        verify(images, never()).delete(any());
    }

    @Test
    void rollbackAttemptAfterCommitStartedKeepsBothImages() {
        prepareReplacement();
        transactions.commitFailure = new IllegalStateException();
        assertThrows(IllegalStateException.class, () -> avatars.replaceOwnAvatar(input, "image/jpeg"));
        assertTrue(transactions.rolledBack);
        verify(images, never()).delete(any());
    }

    @Test
    void failedCleanupAfterCommitStillReturnsSuccess() {
        prepareReplacement();
        doAnswer(call -> {
            assertTrue(transactions.committed);
            throw new ImageStorageException(ImageStorageException.Reason.FAILURE);
        }).when(images).delete("old.jpg");
        var response = avatars.replaceOwnAvatar(input, "image/jpeg");
        assertEquals(user.getAvatarUpdatedAt(), response.avatarUpdatedAt());
        verify(images).delete("old.jpg");
        verify(images, never()).delete("new.jpg");
    }

    private static class TestTransactions extends AbstractPlatformTransactionManager {
        boolean committed;
        boolean rolledBack;
        RuntimeException commitFailure;

        @Override protected Object doGetTransaction() { return new Object(); }
        @Override protected void doBegin(Object transaction, TransactionDefinition definition) { }
        @Override protected void doCommit(DefaultTransactionStatus status) {
            if (commitFailure != null) throw commitFailure;
            committed = true;
        }
        @Override protected void doRollback(DefaultTransactionStatus status) { rolledBack = true; }
    }
}
