package se.lernia.snowy.user;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.beans.BeanUtils;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import se.lernia.snowy.auth.UserAvatarService;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.organization.OrganizationRepository;
import se.lernia.snowy.security.CurrentUser;
import se.lernia.snowy.security.CurrentUserProvider;
import se.lernia.snowy.auth.AuthSessionService;
import java.util.UUID;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class UserServiceTests {

    private UserRepository userRepository;
    private OrganizationRepository organizationRepository;
    private CurrentUserProvider currentUserProvider;
    private PasswordEncoder passwordEncoder;
    private UserService userService;
    private final AuthSessionService sessions = mock(AuthSessionService.class);
    private final UUID sessionId = UUID.randomUUID();
    private ActiveAdminGuard activeAdminGuard;
    private UserAvatarService avatars;
    private Organization organization;

    @BeforeEach
    void setUp() {
        userRepository = mock(UserRepository.class);
        organizationRepository = mock(OrganizationRepository.class);
        currentUserProvider = mock(CurrentUserProvider.class);
        passwordEncoder = mock(PasswordEncoder.class);
        activeAdminGuard = mock(ActiveAdminGuard.class);
        avatars = mock(UserAvatarService.class);
        TransactionTemplate transactions = new TransactionTemplate(mock(PlatformTransactionManager.class));
        userService = new UserService(
                userRepository,
                organizationRepository,
                currentUserProvider,
                passwordEncoder,
                Clock.fixed(Instant.parse("2026-12-03T10:00:00Z"), ZoneOffset.UTC),
                20,
                activeAdminGuard, transactions, avatars, sessions
        );

        organization = BeanUtils.instantiateClass(Organization.class);
        ReflectionTestUtils.setField(organization, "id", 42L);
        ReflectionTestUtils.setField(organization, "name", "Example municipality");
        ReflectionTestUtils.setField(organization, "enabled", true);
        when(organizationRepository.findActiveForShare(42L)).thenReturn(Optional.of(organization));
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void getUserReturnsAccountFromCurrentOrganization(boolean enabled) {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        User target = account(Role.USER, enabled);
        ReflectionTestUtils.setField(target, "id", 55L);
        when(userRepository.findByIdAndOrganization_Id(55L, 42L)).thenReturn(Optional.of(target));

        assertEquals(UserResponse.from(target), userService.getUser(55L));
        verify(userRepository).findByIdAndOrganization_Id(55L, 42L);
    }

    @Test
    void getUserReturnsNotFoundWhenAccountIsAbsentFromCurrentOrganization() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(userRepository.findByIdAndOrganization_Id(55L, 42L)).thenReturn(Optional.empty());

        var exception = assertThrows(ResponseStatusException.class, () -> userService.getUser(55L));
        assertEquals(HttpStatus.NOT_FOUND, exception.getStatusCode());
        verify(userRepository).findByIdAndOrganization_Id(55L, 42L);
    }

    @ParameterizedTest
    @EnumSource(value = Role.class, names = {"USER", "AGENT"})
    void nonAdminCannotGetUser(Role role) {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(role));

        assertThrows(AccessDeniedException.class, () -> userService.getUser(55L));
        verifyNoInteractions(userRepository);
    }

    @Test
    void listUsesOnlyAdminsOrganizationAndRequestedEnabledFilter() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(userRepository.findByOrganization_IdAndEnabled(any(Long.class), anyBoolean(), any()))
                .thenReturn(new PageImpl<>(List.of(), PageRequest.of(0, 5), 0));

        UserPageResponse result = userService.listUsers(0, 5, "lastName,asc", false);

        verify(userRepository).findByOrganization_IdAndEnabled(42L, false,
                PageRequest.of(0, 5, org.springframework.data.domain.Sort.by("lastName").ascending()
                        .and(org.springframework.data.domain.Sort.by("id").ascending())));
        assertEquals(0, result.totalElements());
        assertEquals(0, result.totalPages());
    }

    @Test
    void nonAdminCannotListUsers() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.AGENT));

        assertThrows(AccessDeniedException.class,
                () -> userService.listUsers(null, null, null, null));

        verify(userRepository, never()).findByOrganization_Id(any(Long.class), any());
    }

    @Test
    void createUsesCurrentOrganizationAndStoresOnlyPasswordHash() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(organizationRepository.findById(42L)).thenReturn(Optional.of(organization));
        when(userRepository.existsByEmailIgnoreCase("new@example.invalid")).thenReturn(false);
        when(passwordEncoder.encode("temporary-password")).thenReturn("bcrypt-hash");
        when(userRepository.saveAndFlush(any(User.class))).thenAnswer(invocation -> {
            User saved = invocation.getArgument(0);
            ReflectionTestUtils.setField(saved, "id", 99L);
            return saved;
        });

        UserResponse response = userService.createUser(new CreateUserRequest(
                " new@example.invalid ", "temporary-password", "New", "User", Role.USER, null));

        verify(organizationRepository).findById(42L);
        assertEquals(42L, response.organizationId());
        assertEquals("new@example.invalid", response.email());
        assertEquals(Role.USER, response.role());
        assertTrue(response.enabled());
        verify(passwordEncoder).encode("temporary-password");
        org.mockito.ArgumentCaptor<User> savedUser = org.mockito.ArgumentCaptor.forClass(User.class);
        verify(userRepository).saveAndFlush(savedUser.capture());
        assertEquals("bcrypt-hash", savedUser.getValue().getPasswordHash());
        org.junit.jupiter.api.Assertions.assertNotEquals("temporary-password", savedUser.getValue().getPasswordHash());
    }

    @ParameterizedTest
    @EnumSource(Role.class)
    void createSupportsEachRole(Role role) {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(organizationRepository.findById(42L)).thenReturn(Optional.of(organization));
        when(userRepository.existsByEmailIgnoreCase("new@example.invalid")).thenReturn(false);
        when(passwordEncoder.encode("temporary-password")).thenReturn("bcrypt-hash");
        when(userRepository.saveAndFlush(any(User.class))).thenAnswer(invocation -> {
            User saved = invocation.getArgument(0);
            ReflectionTestUtils.setField(saved, "id", 99L);
            return saved;
        });

        UserResponse response = userService.createUser(new CreateUserRequest(
                "new@example.invalid", "temporary-password", "New", "User", role, null));

        assertEquals(role, response.role());
        assertEquals(42L, response.organizationId());
        org.mockito.ArgumentCaptor<User> savedUser = org.mockito.ArgumentCaptor.forClass(User.class);
        verify(userRepository).saveAndFlush(savedUser.capture());
        assertEquals(role, savedUser.getValue().getRole());
        assertEquals(42L, savedUser.getValue().getOrganization().getId());
        assertEquals(99L, response.id());
    }

    @Test
    void nonAdminCannotCreateUser() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.AGENT));

        assertThrows(AccessDeniedException.class, () -> userService.createUser(new CreateUserRequest(
                "new@example.invalid", "temporary-password", "New", "User", Role.USER, null)));

        verify(organizationRepository, never()).findById(any(Long.class));
        verify(userRepository, never()).saveAndFlush(any(User.class));
    }

    @Test
    void createRejectsInactiveOrganization() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        ReflectionTestUtils.setField(organization, "enabled", false);
        when(organizationRepository.findById(42L)).thenReturn(Optional.of(organization));

        assertThrows(AccessDeniedException.class, () -> userService.createUser(new CreateUserRequest(
                "new@example.invalid", "temporary-password", "New", "User", Role.USER, null)));

        verify(userRepository, never()).saveAndFlush(any(User.class));
    }

    @Test
    void createRejectsExistingEmail() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(organizationRepository.findById(42L)).thenReturn(Optional.of(organization));
        when(userRepository.existsByEmailIgnoreCase("used@example.invalid")).thenReturn(true);

        assertThrows(EmailUnavailableException.class, () -> userService.createUser(new CreateUserRequest(
                "used@example.invalid", "temporary-password", "New", "User", Role.USER, null)));

        verify(userRepository).existsByEmailIgnoreCase("used@example.invalid");
        verify(userRepository, never()).saveAndFlush(any(User.class));
    }

    @Test
    void createMapsConcurrentEmailIndexConflictToExistingEmailError() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(organizationRepository.findById(42L)).thenReturn(Optional.of(organization));
        when(userRepository.existsByEmailIgnoreCase("new@example.invalid")).thenReturn(false);
        when(passwordEncoder.encode("temporary-password")).thenReturn("bcrypt-hash");
        var databaseCause = new org.hibernate.exception.ConstraintViolationException(
                "duplicate key", null, "uq_users_email_lower");
        org.mockito.Mockito.doThrow(new DataIntegrityViolationException("duplicate", databaseCause))
                .when(userRepository).saveAndFlush(any(User.class));

        assertThrows(EmailUnavailableException.class, () -> userService.createUser(new CreateUserRequest(
                "new@example.invalid", "temporary-password", "New", "User", Role.USER, null)));

        verify(userRepository).existsByEmailIgnoreCase("new@example.invalid");
    }

    @Test
    void nonAdminCannotUpdateUser() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.AGENT));

        assertThrows(AccessDeniedException.class, () -> userService.updateUser(55L,
                new UpdateUserRequest(null, null, null, Role.AGENT, null)));

        verify(activeAdminGuard, never()).lock();
        verify(userRepository, never()).saveAndFlush(any(User.class));
    }

    @Test
    void updateRejectsRequestWithoutChangedFields() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));

        assertThrows(InvalidUserUpdateException.class, () -> userService.updateUser(55L,
                new UpdateUserRequest(null, null, null, null, null)));

        verify(activeAdminGuard, never()).lock();
        verify(userRepository, never()).findByIdForUpdate(any(Long.class));
        verify(userRepository, never()).saveAndFlush(any(User.class));
    }

    @Test
    void updateRejectsUserFromAnotherOrganization() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(activeAdmin()));
        when(userRepository.findInOrganizationForUpdate(55L, 42L)).thenReturn(Optional.empty());

        org.springframework.web.server.ResponseStatusException exception = assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> userService.updateUser(55L, new UpdateUserRequest(null, null, null, Role.AGENT, null)));

        assertEquals(org.springframework.http.HttpStatus.NOT_FOUND, exception.getStatusCode());
        verify(userRepository, never()).saveAndFlush(any(User.class));
    }

    @Test
    void updateChangesUserRole() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(activeAdmin()));
        User target = User.create(organization, "user@example.invalid", "hash", "Sam", "User", Role.USER, true,
                Instant.parse("2026-12-03T10:00:00Z"));
        ReflectionTestUtils.setField(target, "id", 55L);
        when(userRepository.findInOrganizationForUpdate(55L, 42L)).thenReturn(Optional.of(target));
        when(userRepository.saveAndFlush(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

        UserResponse response = userService.updateUser(55L,
                new UpdateUserRequest(null, null, null, Role.AGENT, null));

        assertEquals(Role.AGENT, response.role());
        org.mockito.ArgumentCaptor<User> savedUser = org.mockito.ArgumentCaptor.forClass(User.class);
        verify(userRepository).saveAndFlush(savedUser.capture());
        assertEquals(Role.AGENT, savedUser.getValue().getRole());
        assertEquals(42L, savedUser.getValue().getOrganization().getId());
    }

    @Test
    void updateChangesProfileFieldsInOwnOrganization() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(activeAdmin()));
        User target = User.create(organization, "old@example.invalid", "hash", "Sam", "User", Role.USER, true,
                Instant.parse("2026-12-03T10:00:00Z"));
        ReflectionTestUtils.setField(target, "id", 55L);
        when(userRepository.findInOrganizationForUpdate(55L, 42L)).thenReturn(Optional.of(target));
        when(userRepository.existsByEmailIgnoreCaseAndIdNot("new@example.invalid", 55L)).thenReturn(false);
        when(userRepository.saveAndFlush(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

        UserResponse response = userService.updateUser(55L, new UpdateUserRequest(
                "  new@example.invalid  ", "  Alex  ", "  Lind  ", null, null));

        assertEquals("new@example.invalid", response.email());
        assertEquals("Alex", response.firstName());
        assertEquals("Lind", response.lastName());
        org.mockito.ArgumentCaptor<User> savedUser = org.mockito.ArgumentCaptor.forClass(User.class);
        verify(userRepository).saveAndFlush(savedUser.capture());
        assertEquals("new@example.invalid", savedUser.getValue().getEmail());
        assertEquals("Alex", savedUser.getValue().getFirstName());
        assertEquals("Lind", savedUser.getValue().getLastName());
        verify(userRepository).existsByEmailIgnoreCaseAndIdNot("new@example.invalid", 55L);
    }

    @Test
    void updateDeactivatesUserInOwnOrganization() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(activeAdmin()));
        User target = User.create(organization, "user@example.invalid", "hash", "Sam", "User", Role.USER, true,
                Instant.parse("2026-12-03T10:00:00Z"));
        ReflectionTestUtils.setField(target, "id", 55L);
        when(userRepository.findInOrganizationForUpdate(55L, 42L)).thenReturn(Optional.of(target));
        when(userRepository.saveAndFlush(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

        UserResponse response = userService.updateUser(55L,
                new UpdateUserRequest(null, null, null, null, false));

        assertEquals(false, response.enabled());
        verify(sessions).revokeAll(55L);
        org.mockito.ArgumentCaptor<User> savedUser = org.mockito.ArgumentCaptor.forClass(User.class);
        verify(userRepository).saveAndFlush(savedUser.capture());
        assertEquals(false, savedUser.getValue().isEnabled());
    }

    @Test
    void updateReactivatesUserInOwnOrganization() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(activeAdmin()));
        User target = User.create(organization, "user@example.invalid", "hash", "Sam", "User", Role.USER, false,
                Instant.parse("2026-12-03T10:00:00Z"));
        ReflectionTestUtils.setField(target, "id", 55L);
        when(userRepository.findInOrganizationForUpdate(55L, 42L)).thenReturn(Optional.of(target));
        when(userRepository.saveAndFlush(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

        UserResponse response = userService.updateUser(55L,
                new UpdateUserRequest(null, null, null, null, true));

        assertEquals(true, response.enabled());
        verifyNoInteractions(sessions);
        org.mockito.ArgumentCaptor<User> savedUser = org.mockito.ArgumentCaptor.forClass(User.class);
        verify(userRepository).saveAndFlush(savedUser.capture());
        assertEquals(true, savedUser.getValue().isEnabled());
    }

    private static String[] invalidNewPasswords() {
        return new String[]{"1234567", "é".repeat(37)};
    }

    @ParameterizedTest
    @MethodSource("invalidNewPasswords")
    void createRejectsInvalidPasswordBeforeEncoding(String invalidPassword) {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));

        assertThrows(InvalidPasswordException.class, () -> userService.createUser(new CreateUserRequest(
                "new@example.invalid", invalidPassword, "New", "User", Role.USER, null)));
        verify(passwordEncoder, never()).encode(any());
    }

    @Test
    void patchMapsConcurrentEmailIndexConflictToExistingEmailError() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(activeAdmin()));
        User target = User.create(organization, "old@example.invalid", "hash", "Sam", "User", Role.USER, true,
                Instant.parse("2026-12-03T10:00:00Z"));
        ReflectionTestUtils.setField(target, "id", 55L);
        when(userRepository.findInOrganizationForUpdate(55L, 42L)).thenReturn(Optional.of(target));
        when(userRepository.existsByEmailIgnoreCaseAndIdNot("taken@example.invalid", 55L)).thenReturn(false);
        var databaseCause = new org.hibernate.exception.ConstraintViolationException(
                "duplicate key", null, "uq_users_email_lower");
        org.mockito.Mockito.doThrow(new DataIntegrityViolationException("duplicate", databaseCause))
                .when(userRepository).saveAndFlush(any(User.class));

        assertThrows(EmailUnavailableException.class, () -> userService.updateUser(55L,
                new UpdateUserRequest("taken@example.invalid", null, null, null, null)));
        verify(activeAdminGuard).lock();
    }

    @Test
    void updateRunsInsideTransactionWithGuardLockAcquiredBeforeLoadingTarget() throws Exception {
        assertTrue(UserService.class.getMethod("updateUser", Long.class, UpdateUserRequest.class)
                .isAnnotationPresent(org.springframework.transaction.annotation.Transactional.class));
        org.mockito.InOrder order = org.mockito.Mockito.inOrder(activeAdminGuard, userRepository);
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(activeAdmin()));
        User target = User.create(organization, "user@example.invalid", "hash", "Sam", "User", Role.USER, true,
                Instant.parse("2026-12-03T10:00:00Z"));
        ReflectionTestUtils.setField(target, "id", 56L);
        when(userRepository.findInOrganizationForUpdate(56L, 42L)).thenReturn(Optional.of(target));
        when(userRepository.saveAndFlush(any(User.class))).thenAnswer(call -> call.getArgument(0));

        userService.updateUser(56L, new UpdateUserRequest(null, null, null, Role.AGENT, null));

        order.verify(activeAdminGuard).lock();
        order.verify(userRepository).findByIdForUpdate(7L);
        order.verify(userRepository).findInOrganizationForUpdate(56L, 42L);
    }

    @Test
    void disabledAdminCannotUseStaleAuthenticationToReactivateSelf() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        User disabledAdmin = User.create(organization, "admin@example.invalid", "hash", "Alex", "Lind",
                Role.ADMIN, false, Instant.parse("2026-12-03T10:00:00Z"));
        ReflectionTestUtils.setField(disabledAdmin, "id", 7L);
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(disabledAdmin));

        assertThrows(AccessDeniedException.class, () -> userService.updateUser(7L,
                new UpdateUserRequest(null, null, null, null, true)));

        verify(activeAdminGuard).lock();
        verify(userRepository, never()).saveAndFlush(any(User.class));
        verify(userRepository, never()).findInOrganizationForUpdate(55L, 42L);
    }

    @ParameterizedTest
    @EnumSource(Role.class)
    void changeOwnPasswordWorksForEveryRole(Role role) {
        User user = account(role, true);
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(role));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(user));
        when(passwordEncoder.matches("current-password", "old-hash")).thenReturn(true);
        when(passwordEncoder.encode("new-password")).thenReturn("new-bcrypt-hash");

        userService.changeOwnPassword(new ChangeOwnPasswordRequest("current-password", "new-password"));

        verify(userRepository).findByIdForUpdate(7L);
        verify(passwordEncoder).matches("current-password", "old-hash");
        verify(passwordEncoder).encode("new-password");
        verify(sessions).revokeOthersForLockedUser(7L, sessionId);
        verify(userRepository).saveAndFlush(user);
        assertEquals("new-bcrypt-hash", user.getPasswordHash());
        assertEquals(Instant.parse("2026-12-03T10:00:00Z"), user.getUpdatedAt());
    }

    @Test
    void changeOwnPasswordRejectsIncorrectCurrentPassword() {
        User user = account(Role.USER, true);
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.USER));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(user));
        when(passwordEncoder.matches("wrong-password", "old-hash")).thenReturn(false);

        assertThrows(CurrentPasswordInvalidException.class, () -> userService.changeOwnPassword(
                new ChangeOwnPasswordRequest("wrong-password", "new-password")));

        verify(passwordEncoder, never()).encode(any());
        verify(userRepository, never()).saveAndFlush(any(User.class));
        assertEquals("old-hash", user.getPasswordHash());
    }

    @Test
    void changeOwnPasswordRejectsCurrentPasswordOverSeventyTwoUtf8BytesBeforeBcrypt() {
        User user = account(Role.USER, true);
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.USER));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(user));

        assertThrows(CurrentPasswordInvalidException.class, () -> userService.changeOwnPassword(
                new ChangeOwnPasswordRequest("é".repeat(37), "new-password")));

        verify(passwordEncoder, never()).matches(any(), any());
        verify(passwordEncoder, never()).encode(any());
        verify(userRepository, never()).saveAndFlush(any(User.class));
        assertEquals("old-hash", user.getPasswordHash());
    }

    @ParameterizedTest
    @MethodSource("invalidNewPasswords")
    void changeOwnPasswordRejectsInvalidNewPassword(String invalidPassword) {
        User user = account(Role.USER, true);
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.USER));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(user));
        when(passwordEncoder.matches("current-password", "old-hash")).thenReturn(true);

        assertThrows(InvalidPasswordException.class, () -> userService.changeOwnPassword(
                new ChangeOwnPasswordRequest("current-password", invalidPassword)));

        verify(passwordEncoder, never()).encode(any());
        verify(userRepository, never()).saveAndFlush(any(User.class));
        assertEquals("old-hash", user.getPasswordHash());
    }

    @Test
    void changeOwnPasswordAcceptsNewPasswordAtSeventyTwoUtf8Bytes() {
        User user = account(Role.USER, true);
        String newPassword = "a".repeat(72);
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.USER));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(user));
        when(passwordEncoder.matches("current-password", "old-hash")).thenReturn(true);
        when(passwordEncoder.encode(newPassword)).thenReturn("new-bcrypt-hash");

        userService.changeOwnPassword(new ChangeOwnPasswordRequest("current-password", newPassword));

        verify(passwordEncoder).encode(newPassword);
        verify(userRepository).saveAndFlush(user);
        assertEquals("new-bcrypt-hash", user.getPasswordHash());
    }

    @Test
    void changeOwnPasswordPreservesWhitespaceInBothPasswords() {
        User user = account(Role.USER, true);
        String currentPassword = " current password ";
        String newPassword = " new password ";
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.USER));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(user));
        when(passwordEncoder.matches(currentPassword, "old-hash")).thenReturn(true);
        when(passwordEncoder.encode(newPassword)).thenReturn("new-bcrypt-hash");

        userService.changeOwnPassword(new ChangeOwnPasswordRequest(currentPassword, newPassword));

        verify(passwordEncoder).matches(currentPassword, "old-hash");
        verify(passwordEncoder).encode(newPassword);
        assertEquals("new-bcrypt-hash", user.getPasswordHash());
    }

    @Test
    void changeOwnPasswordRejectsInactiveAccountOrOrganization() {
        User disabledUser = account(Role.USER, false);
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.USER));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(disabledUser));

        assertThrows(AccessDeniedException.class, () -> userService.changeOwnPassword(
                new ChangeOwnPasswordRequest("current-password", "new-password")));
        verify(passwordEncoder, never()).matches(any(), any());
        verify(userRepository, never()).saveAndFlush(any(User.class));

        User userInDisabledOrganization = account(Role.USER, true);
        ReflectionTestUtils.setField(organization, "enabled", false);
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(userInDisabledOrganization));

        assertThrows(AccessDeniedException.class, () -> userService.changeOwnPassword(
                new ChangeOwnPasswordRequest("current-password", "new-password")));
        verify(passwordEncoder, never()).matches(any(), any());
        verify(userRepository, never()).saveAndFlush(any(User.class));
    }

    @Test
    void changeOwnPasswordRequestRedactsSecretsFromToString() {
        ChangeOwnPasswordRequest request = new ChangeOwnPasswordRequest("current-secret", "new-secret");

        assertFalse(request.toString().contains("current-secret"));
        assertFalse(request.toString().contains("new-secret"));
    }

    @Test
    void changeOwnPasswordServiceMethodIsTransactional() throws Exception {
        assertTrue(UserService.class.getMethod("changeOwnPassword", ChangeOwnPasswordRequest.class)
                .isAnnotationPresent(org.springframework.transaction.annotation.Transactional.class));
    }

    @Test
    void updateRequestTrimsEmailButPreservesNull() {
        assertEquals("user@example.invalid", new UpdateUserRequest(
                "  user@example.invalid  ", null, null, null, null).email());
        assertNull(new UpdateUserRequest(null, null, null, null, null).email());
    }

    @ParameterizedTest
    @EnumSource(value = Role.class, names = {"USER", "AGENT"})
    void nonAdminCannotDeleteUser(Role role) {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(role));
        assertThrows(AccessDeniedException.class, () -> userService.deleteUser(55L));
        verifyNoInteractions(userRepository, activeAdminGuard, avatars);
    }

    @Test
    void deletionRechecksRoleBeforeLockingTarget() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(account(Role.AGENT, true)));
        var denied = assertThrows(ResponseStatusException.class, () -> userService.deleteUser(55L));
        assertEquals(HttpStatus.FORBIDDEN, denied.getStatusCode());
        verify(userRepository, never()).findInOrganizationForUpdate(any(), any());
        verifyNoInteractions(avatars);
    }

    @Test
    void deleteHonorsLastAdminGuardBeforeChangingAccount() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(activeAdmin()));
        User target = account(Role.ADMIN, true);
        ReflectionTestUtils.setField(target, "id", 55L);
        when(userRepository.findInOrganizationForUpdate(55L, 42L)).thenReturn(Optional.of(target));
        org.mockito.Mockito.doThrow(new ActiveAdminRequiredException())
                .when(activeAdminGuard).requireAdminAfter(target, Role.ADMIN, false);
        assertThrows(ActiveAdminRequiredException.class, () -> userService.deleteUser(55L));
        assertNull(target.getDeletedAt());
        verifyNoInteractions(avatars);
    }

    @Test
    void repeatedEmailConflictsStopAfterThreeAttemptsWithoutSchedulingCleanup() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(activeAdmin()));
        when(userRepository.findInOrganizationForUpdate(55L, 42L)).thenAnswer(call -> {
            User target = account(Role.USER, true);
            ReflectionTestUtils.setField(target, "id", 55L);
            return Optional.of(target);
        });
        var collision = new org.hibernate.exception.ConstraintViolationException(
                "duplicate key", null, "uq_users_email_lower");
        org.mockito.Mockito.doThrow(new DataIntegrityViolationException("duplicate", collision))
                .when(userRepository).flush();

        var failure = assertThrows(ResponseStatusException.class, () -> userService.deleteUser(55L));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, failure.getStatusCode());
        verify(activeAdminGuard, org.mockito.Mockito.times(3)).lock();
        verify(userRepository, org.mockito.Mockito.times(3)).findByIdForUpdate(7L);
        verifyNoInteractions(avatars);
    }

    private User activeAdmin() {
        User admin = User.create(organization, "admin@example.invalid", "hash", "Alex", "Lind",
                Role.ADMIN, true, Instant.parse("2026-12-03T10:00:00Z"));
        ReflectionTestUtils.setField(admin, "id", 7L);
        return admin;
    }

    private User account(Role role, boolean enabled) {
        User user = User.create(organization, "user@example.invalid", "old-hash", "Sam", "User", role, enabled,
                Instant.parse("2025-12-03T10:00:00Z"));
        ReflectionTestUtils.setField(user, "id", 7L);
        return user;
    }

    private CurrentUser currentUser(Role role) {
        return new CurrentUser(7L, "admin@example.invalid", "Alex", "Lind", role, 42L, "Example municipality", sessionId);
    }
}
