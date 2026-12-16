package se.lernia.snowy.bootstrap;

import jakarta.persistence.EntityManager;
import jakarta.validation.Validation;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.password.PasswordEncoder;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.organization.OrganizationRepository;
import se.lernia.snowy.user.User;
import se.lernia.snowy.user.UserRepository;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class BootstrapAdminServiceTests {
    private EntityManager entityManager;
    private OrganizationRepository organizations;
    private UserRepository users;
    private PasswordEncoder encoder;
    private BootstrapAdminProperties properties;
    private BootstrapAdminService service;

    @BeforeEach
    void setUp() {
        entityManager = mock(EntityManager.class, invocation -> {
            if (invocation.getMethod().getName().equals("createNativeQuery")) {
                jakarta.persistence.Query query = mock(jakarta.persistence.Query.class);
                when(query.setParameter(any(String.class), any())).thenReturn(query);
                when(query.getSingleResult()).thenReturn(null);
                return query;
            }
            return org.mockito.Answers.RETURNS_DEFAULTS.answer(invocation);
        });
        organizations = mock(OrganizationRepository.class);
        users = mock(UserRepository.class);
        encoder = mock(PasswordEncoder.class);
        properties = new BootstrapAdminProperties("Snowy Municipality", "admin@example.invalid",
                "passphrase", "Alex", "Lind");
        service = new BootstrapAdminService(entityManager, organizations, users, encoder, properties,
                Clock.fixed(Instant.parse("2026-12-08T10:00:00Z"), ZoneOffset.UTC),
                Validation.buildDefaultValidatorFactory().getValidator());
    }

    @Test
    void createsOrganizationAndHashedEnabledAdmin() {
        when(organizations.count()).thenReturn(0L);
        when(users.count()).thenReturn(0L);
        when(encoder.encode("passphrase")).thenReturn("bcrypt-hash");
        when(organizations.saveAndFlush(any(Organization.class))).thenAnswer(call -> call.getArgument(0));
        when(users.saveAndFlush(any(User.class))).thenAnswer(call -> call.getArgument(0));

        service.bootstrap();

        verify(encoder).encode("passphrase");
        verify(users).saveAndFlush(org.mockito.ArgumentMatchers.argThat(user ->
                user.getRole() == se.lernia.snowy.user.Role.ADMIN && user.isEnabled()
                        && user.getPasswordHash().equals("bcrypt-hash")));
    }

    @Test
    void rejectsMissingConfigurationBeforeDatabaseAccess() {
        service = new BootstrapAdminService(entityManager, organizations, users, encoder,
                new BootstrapAdminProperties(" ", "admin@example.invalid", "passphrase", "Alex", "Lind"),
                Clock.systemUTC(), Validation.buildDefaultValidatorFactory().getValidator());

        assertEquals("Bootstrap configuration is invalid; check required fields and lengths.",
                assertThrows(BootstrapAdminException.class, service::bootstrap).getMessage());
        verify(organizations, never()).count();
    }

    @Test
    void rejectsPasswordContainingOnlyWhitespaceWithoutTrimmingNonblankPasswords() {
        service = new BootstrapAdminService(entityManager, organizations, users, encoder,
                new BootstrapAdminProperties("Town", "admin@example.invalid", " ".repeat(8), "A", "B"),
                Clock.systemUTC(), Validation.buildDefaultValidatorFactory().getValidator());

        assertThrows(BootstrapAdminException.class, service::bootstrap);
        verify(encoder, never()).encode(any(String.class));
    }

    @Test
    void passesPasswordWithSurroundingSpacesUnchangedToEncoder() {
        properties = new BootstrapAdminProperties("Town", "admin@example.invalid", " passphrase ", "A", "B");
        service = new BootstrapAdminService(entityManager, organizations, users, encoder, properties,
                Clock.systemUTC(), Validation.buildDefaultValidatorFactory().getValidator());
        when(organizations.count()).thenReturn(0L);
        when(users.count()).thenReturn(0L);
        when(encoder.encode(" passphrase ")).thenReturn("bcrypt-hash");
        when(organizations.saveAndFlush(any(Organization.class))).thenAnswer(call -> call.getArgument(0));
        when(users.saveAndFlush(any(User.class))).thenAnswer(call -> call.getArgument(0));

        service.bootstrap();

        verify(encoder).encode(" passphrase ");
    }

    @Test
    void rejectsExistingOrganizationsOrUsers() {
        when(organizations.count()).thenReturn(1L);

        assertThrows(BootstrapAdminException.class, service::bootstrap);
        verify(users, never()).saveAndFlush(any());
    }

    @Test
    void rejectsExistingUsersEvenIfOrganizationCountIsZero() {
        when(organizations.count()).thenReturn(0L);
        when(users.count()).thenReturn(1L);

        assertThrows(BootstrapAdminException.class, service::bootstrap);
        verify(organizations, never()).saveAndFlush(any());
    }

    @Test
    void rejectsShortPasswordBeforeDatabaseAccess() {
        service = new BootstrapAdminService(entityManager, organizations, users, encoder,
                new BootstrapAdminProperties("Town", "admin@example.invalid", "abcdef😀", "A", "B"),
                Clock.systemUTC(), Validation.buildDefaultValidatorFactory().getValidator());

        assertThrows(BootstrapAdminException.class, service::bootstrap);
        verify(organizations, never()).count();
        verify(encoder, never()).encode(any(String.class));
    }

    @Test
    void rejectsPasswordBeyondBcryptLimit() {
        service = new BootstrapAdminService(entityManager, organizations, users, encoder,
                new BootstrapAdminProperties("Town", "admin@example.invalid", "é".repeat(37), "A", "B"),
                Clock.systemUTC(), Validation.buildDefaultValidatorFactory().getValidator());

        assertThrows(BootstrapAdminException.class, service::bootstrap);
        verify(organizations, never()).count();
    }

    @Test
    void propagatesPersistenceFailureFromUserWrite() {
        when(organizations.count()).thenReturn(0L);
        when(users.count()).thenReturn(0L);
        when(encoder.encode("passphrase")).thenReturn("bcrypt-hash");
        when(organizations.saveAndFlush(any(Organization.class))).thenAnswer(call -> call.getArgument(0));
        doThrow(new IllegalStateException("persistence failure")).when(users).saveAndFlush(any(User.class));

        assertThrows(IllegalStateException.class, service::bootstrap);
    }

    @Test
    void bootstrapCreationMethodIsTransactional() throws Exception {
        org.junit.jupiter.api.Assertions.assertTrue(BootstrapAdminService.class.getMethod("bootstrap")
                .isAnnotationPresent(org.springframework.transaction.annotation.Transactional.class));
    }

    @Test
    void propertiesToStringRedactsPassword() {
        String password = "integration-only-password";
        String propertiesText = new BootstrapAdminProperties(
                "Town", "admin@example.invalid", password, "A", "B").toString();

        assertFalse(propertiesText.contains(password));
        assertTrue(propertiesText.contains("password=[REDACTED]"));
    }
}
