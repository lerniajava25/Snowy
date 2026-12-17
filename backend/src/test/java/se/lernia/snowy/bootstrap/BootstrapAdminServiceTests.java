package se.lernia.snowy.bootstrap;

import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;
import jakarta.validation.Validation;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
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
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class BootstrapAdminServiceTests {
    private EntityManager entityManager;
    private Query lockQuery;
    private OrganizationRepository organizations;
    private UserRepository users;
    private PasswordEncoder encoder;
    private BootstrapAdminProperties properties;
    private BootstrapAdminService service;

    @BeforeEach
    void setUp() {
        entityManager = mock(EntityManager.class);
        lockQuery = mock(Query.class);
        when(entityManager.createNativeQuery("select pg_advisory_xact_lock(:lockKey)")).thenReturn(lockQuery);
        when(lockQuery.setParameter("lockKey", 741923804L)).thenReturn(lockQuery);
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
    void automaticBootstrapLocksBeforeCheckingBothTablesAndCreatesEnabledAdmin() {
        when(encoder.encode("passphrase")).thenReturn("bcrypt-hash");
        when(organizations.saveAndFlush(any(Organization.class))).thenAnswer(call -> call.getArgument(0));

        service.bootstrapIfEmpty();

        var order = inOrder(lockQuery, organizations, users, encoder);
        order.verify(lockQuery).getSingleResult();
        order.verify(organizations).count();
        order.verify(users).count();
        order.verify(organizations).saveAndFlush(any(Organization.class));
        order.verify(encoder).encode("passphrase");
        order.verify(users).saveAndFlush(org.mockito.ArgumentMatchers.argThat(user ->
                user.getRole() == se.lernia.snowy.user.Role.ADMIN && user.isEnabled()
                        && user.getPasswordHash().equals("bcrypt-hash")));
    }

    @ParameterizedTest
    @CsvSource({"1,1,false", "1,0,true", "0,1,true"})
    @ExtendWith(OutputCaptureExtension.class)
    void automaticBootstrapSkipsExistingDataBeforeValidation(long organizationCount, long userCount,
            boolean partial, CapturedOutput output) {
        service = new BootstrapAdminService(entityManager, organizations, users, encoder,
                new BootstrapAdminProperties(null, null, "secret", null, null),
                Clock.systemUTC(), Validation.buildDefaultValidatorFactory().getValidator());
        when(organizations.count()).thenReturn(organizationCount);
        when(users.count()).thenReturn(userCount);

        service.bootstrapIfEmpty();

        verify(organizations).count();
        verify(users).count();
        verify(organizations, never()).saveAndFlush(any());
        verify(users, never()).saveAndFlush(any());
        verify(encoder, never()).encode(any());
        assertEquals(partial, output.getAll().contains("Skipping automatic bootstrap"));
        assertFalse(output.getAll().contains("secret"));
    }

    @Test
    void automaticBootstrapRejectsShortPasswordOnEmptyDatabaseBeforeWriting() {
        service = new BootstrapAdminService(entityManager, organizations, users, encoder,
                new BootstrapAdminProperties("Town", "admin@example.invalid", "short", "A", "B"),
                Clock.systemUTC(), Validation.buildDefaultValidatorFactory().getValidator());

        assertThrows(BootstrapAdminException.class, service::bootstrapIfEmpty);

        verify(organizations, never()).saveAndFlush(any());
        verify(users, never()).saveAndFlush(any());
        verify(encoder, never()).encode(any());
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
        assertTrue(BootstrapAdminService.class.getMethod("bootstrapIfEmpty")
                .isAnnotationPresent(org.springframework.transaction.annotation.Transactional.class));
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
