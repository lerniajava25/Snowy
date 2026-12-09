package se.lernia.snowy.user;

import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.BeanUtils;
import org.springframework.test.util.ReflectionTestUtils;
import se.lernia.snowy.organization.Organization;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ActiveAdminGuardTests {
    private UserRepository users;
    private ActiveAdminGuard guard;
    private User admin;

    @BeforeEach
    void setUp() {
        EntityManager entityManager = mock(EntityManager.class, invocation -> {
            if (invocation.getMethod().getName().equals("createNativeQuery")) {
                jakarta.persistence.Query query = mock(jakarta.persistence.Query.class);
                when(query.setParameter(any(String.class), any())).thenReturn(query);
                when(query.getSingleResult()).thenReturn(null);
                return query;
            }
            return org.mockito.Answers.RETURNS_DEFAULTS.answer(invocation);
        });
        users = mock(UserRepository.class);
        guard = new ActiveAdminGuard(entityManager, users);
        Organization organization = BeanUtils.instantiateClass(Organization.class);
        ReflectionTestUtils.setField(organization, "enabled", true);
        admin = User.create(organization, "admin@example.invalid", "hash", "A", "B", Role.ADMIN, true,
                java.time.Instant.now());
    }

    @Test
    void rejectsDemotingLastActiveAdminAcrossAllOrganizations() {
        when(users.countActiveByRole(Role.ADMIN)).thenReturn(1L);

        assertThrows(ActiveAdminRequiredException.class,
                () -> guard.requireAdminAfter(admin, Role.AGENT, true));
    }

    @Test
    void allowsDemotionWhenAnotherActiveAdminExists() {
        when(users.countActiveByRole(Role.ADMIN)).thenReturn(2L);

        guard.requireAdminAfter(admin, Role.USER, false);
    }

    @Test
    void rejectsDeactivationOfTheLastActiveAdmin() {
        when(users.countActiveByRole(Role.ADMIN)).thenReturn(1L);

        assertThrows(ActiveAdminRequiredException.class,
                () -> guard.requireAdminAfter(admin, Role.ADMIN, false));
    }

    @Test
    void doesNotBlockChangesThatKeepAdminActive() {
        guard.requireAdminAfter(admin, Role.ADMIN, true);
    }

    @Test
    void activeAdminCountQueryIsGlobalAcrossOrganizations() throws Exception {
        String query = UserRepository.class.getMethod("countActiveByRole", Role.class)
                .getAnnotation(org.springframework.data.jpa.repository.Query.class).value();

        assertFalse(query.contains("organization.id"));
        org.junit.jupiter.api.Assertions.assertTrue(query.contains("u.organization.enabled = true"));
    }

    @Test
    void advisoryLockMethodIsTransactional() throws Exception {
        assertTrue(ActiveAdminGuard.class.getMethod("lock")
                .isAnnotationPresent(org.springframework.transaction.annotation.Transactional.class));
    }
}
