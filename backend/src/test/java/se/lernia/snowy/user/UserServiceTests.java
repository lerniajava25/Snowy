package se.lernia.snowy.user;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.BeanUtils;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.organization.OrganizationRepository;
import se.lernia.snowy.security.CurrentUser;
import se.lernia.snowy.security.CurrentUserProvider;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class UserServiceTests {

    private UserRepository userRepository;
    private OrganizationRepository organizationRepository;
    private CurrentUserProvider currentUserProvider;
    private PasswordEncoder passwordEncoder;
    private UserService userService;
    private ActiveAdminGuard activeAdminGuard;
    private Organization organization;

    @BeforeEach
    void setUp() {
        userRepository = mock(UserRepository.class);
        organizationRepository = mock(OrganizationRepository.class);
        currentUserProvider = mock(CurrentUserProvider.class);
        passwordEncoder = mock(PasswordEncoder.class);
        activeAdminGuard = mock(ActiveAdminGuard.class);
        userService = new UserService(
                userRepository,
                organizationRepository,
                currentUserProvider,
                passwordEncoder,
                Clock.fixed(Instant.parse("2026-12-03T10:00:00Z"), ZoneOffset.UTC),
                20,
                activeAdminGuard
        );

        organization = BeanUtils.instantiateClass(Organization.class);
        ReflectionTestUtils.setField(organization, "id", 42L);
        ReflectionTestUtils.setField(organization, "name", "Example municipality");
        ReflectionTestUtils.setField(organization, "enabled", true);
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
    }

    @Test
    void createRejectsPasswordOverSeventyTwoUtf8BytesBeforeEncoding() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));

        assertThrows(InvalidPasswordException.class, () -> userService.createUser(new CreateUserRequest(
                "new@example.invalid", "é".repeat(37), "New", "User", Role.USER, null)));
        verify(passwordEncoder, never()).encode(any());
    }

    @Test
    void patchMapsConcurrentEmailIndexConflictToExistingEmailError() {
        when(currentUserProvider.requireCurrentUser()).thenReturn(currentUser(Role.ADMIN));
        when(userRepository.findByIdForUpdate(7L)).thenReturn(Optional.of(activeAdmin()));
        User target = User.create(organization, "old@example.invalid", "hash", "Sam", "User", Role.USER, true,
                Instant.parse("2026-12-03T10:00:00Z"));
        ReflectionTestUtils.setField(target, "id", 55L);
        when(userRepository.findByIdForUpdate(55L)).thenReturn(Optional.of(target));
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
        when(userRepository.findByIdForUpdate(56L)).thenReturn(Optional.of(target));
        when(userRepository.saveAndFlush(any(User.class))).thenAnswer(call -> call.getArgument(0));

        userService.updateUser(56L, new UpdateUserRequest(null, null, null, Role.AGENT, null));

        order.verify(activeAdminGuard).lock();
        order.verify(userRepository).findByIdForUpdate(7L);
        order.verify(userRepository).findByIdForUpdate(56L);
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
        verify(userRepository, never()).findByIdForUpdate(55L);
    }

    @Test
    void updateRequestTrimsEmailButPreservesNull() {
        assertEquals("user@example.invalid", new UpdateUserRequest(
                "  user@example.invalid  ", null, null, null, null).email());
        assertNull(new UpdateUserRequest(null, null, null, null, null).email());
    }

    private User activeAdmin() {
        User admin = User.create(organization, "admin@example.invalid", "hash", "Alex", "Lind",
                Role.ADMIN, true, Instant.parse("2026-12-03T10:00:00Z"));
        ReflectionTestUtils.setField(admin, "id", 7L);
        return admin;
    }

    private CurrentUser currentUser(Role role) {
        return new CurrentUser(7L, "admin@example.invalid", "Alex", "Lind", role, 42L, "Example municipality");
    }
}
