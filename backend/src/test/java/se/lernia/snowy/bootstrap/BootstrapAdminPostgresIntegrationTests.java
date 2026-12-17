package se.lernia.snowy.bootstrap;

import jakarta.persistence.EntityManager;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.core.env.SystemEnvironmentPropertySource;
import org.springframework.web.context.support.StandardServletEnvironment;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.support.TransactionTemplate;
import se.lernia.snowy.auth.UserAvatarService;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.organization.OrganizationRepository;
import se.lernia.snowy.security.CurrentUser;
import se.lernia.snowy.security.CurrentUserProvider;
import se.lernia.snowy.user.ActiveAdminGuard;
import se.lernia.snowy.user.Role;
import se.lernia.snowy.user.UpdateUserRequest;
import se.lernia.snowy.user.User;
import se.lernia.snowy.user.UserRepository;
import se.lernia.snowy.user.UserService;
import se.lernia.snowy.SnowyApplication;

import java.nio.file.Path;
import java.util.Map;
import java.time.Clock;
import java.time.Instant;
import java.util.Objects;
import java.util.Base64;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import org.springframework.security.crypto.password.PasswordEncoder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@Testcontainers
@SpringBootTest(classes = BootstrapAdminApplication.class, webEnvironment = WebEnvironment.NONE)
@Import(BootstrapAdminPostgresIntegrationTests.IntegrationConfiguration.class)
class BootstrapAdminPostgresIntegrationTests {
    private static final String TEST_PASSWORD = "test-only-passphrase-42";
    private static final String TEST_EMAIL = "first-admin@example.test";
    private static final Map<String, Object> STARTUP = Map.of(
            "APP_BOOTSTRAP_ADMIN_ON_STARTUP", "true",
            "APP_BOOTSTRAP_ADMIN_ORGANIZATION_NAME", "Integration Municipality",
            "APP_BOOTSTRAP_ADMIN_EMAIL", TEST_EMAIL,
            "APP_BOOTSTRAP_ADMIN_FIRST_NAME", "Test",
            "APP_BOOTSTRAP_ADMIN_LAST_NAME", "Administrator",
            "APP_BOOTSTRAP_ADMIN_PASSWORD", TEST_PASSWORD);
    private static final Map<String, Object> FLAG_ONLY = Map.of("APP_BOOTSTRAP_ADMIN_ON_STARTUP", "true");

    @TempDir
    Path storage;
    private static final ThreadLocal<CurrentUser> ACTING_USER = new ThreadLocal<>();

    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17")
            .withDatabaseName("snowy_integration_test")
            .withUsername("integration_test")
            .withPassword("integration_test_only");

    @DynamicPropertySource
    static void databaseProperties(DynamicPropertyRegistry registry) {
        registry.add("app.bootstrap-admin.context", () -> "true");
        registry.add("app.bootstrap-admin.enabled", () -> "false");
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
        registry.add("app.bootstrap-admin.organization-name", () -> "Integration Municipality");
        registry.add("app.bootstrap-admin.email", () -> TEST_EMAIL);
        registry.add("app.bootstrap-admin.password", () -> TEST_PASSWORD);
        registry.add("app.bootstrap-admin.first-name", () -> "Test");
        registry.add("app.bootstrap-admin.last-name", () -> "Administrator");
    }

    private final BootstrapAdminService bootstrapAdminService;
    private final OrganizationRepository organizations;
    private final UserRepository users;
    private final JdbcTemplate jdbcTemplate;
    private final PasswordEncoder passwordEncoder;
    private final UserService userService;

    @Autowired
    BootstrapAdminPostgresIntegrationTests(BootstrapAdminService bootstrapAdminService,
            OrganizationRepository organizations, UserRepository users, JdbcTemplate jdbcTemplate,
            PasswordEncoder passwordEncoder, UserService userService) {
        this.bootstrapAdminService = bootstrapAdminService;
        this.organizations = organizations;
        this.users = users;
        this.jdbcTemplate = jdbcTemplate;
        this.passwordEncoder = passwordEncoder;
        this.userService = userService;
    }

    @BeforeEach
    void verifyIsolatedDatabaseAndClearItsData() {
        String actualUrl = jdbcTemplate.execute((ConnectionCallback<String>) connection ->
                connection.getMetaData().getURL());
        assertEquals(POSTGRES.getJdbcUrl(), actualUrl,
                "Integration tests must connect only to their temporary Testcontainers database.");
        jdbcTemplate.execute("TRUNCATE TABLE users, organizations RESTART IDENTITY CASCADE");
    }

    @AfterEach
    void clearActingUser() {
        ACTING_USER.remove();
    }

    @Test
    void bootstrapCreatesFirstOrganizationAndBcryptAdmin() {
        bootstrapAdminService.bootstrap();
        assertFirstAdmin(organizations, users);
    }

    private void assertFirstAdmin(OrganizationRepository organizations, UserRepository users) {
        assertEquals(1, organizations.count());
        assertEquals(1, users.count());
        User admin = users.findByEmailIgnoreCase(TEST_EMAIL).orElseThrow();
        assertEquals("Test", admin.getFirstName());
        assertEquals("Administrator", admin.getLastName());
        assertEquals("Integration Municipality", admin.getOrganization().getName());
        assertEquals(Role.ADMIN, admin.getRole());
        assertTrue(admin.isEnabled());
        assertNotNull(admin.getPasswordHash());
        assertNotEquals(TEST_PASSWORD, admin.getPasswordHash());
        assertTrue(admin.getPasswordHash().startsWith("$2"));
        assertTrue(passwordEncoder.matches(TEST_PASSWORD, admin.getPasswordHash()));
    }

    private ConfigurableApplicationContext startWeb(Map<String, Object> variables, String schema) {
        var environment = new StandardServletEnvironment();
        environment.getPropertySources().replace("systemEnvironment",
                new SystemEnvironmentPropertySource("systemEnvironment", variables));
        String url = POSTGRES.getJdbcUrl();
        return new SpringApplicationBuilder(SnowyApplication.class).environment(environment)
                .run("--spring.datasource.url=" + url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema,
                        "--spring.datasource.username=" + POSTGRES.getUsername(),
                        "--spring.datasource.password=" + POSTGRES.getPassword(),
                        "--app.image-storage.provider=local",
                        "--app.image-storage.local-directory=" + storage.resolve("images"),
                        "--app.image-storage.temp-directory=" + storage.resolve("staging"),
                        "--app.jwt.secret=" + Base64.getEncoder().encodeToString(new byte[32]),
                        "--app.frontend-url=http://localhost:5173",
                        "--server.address=127.0.0.1", "--server.port=0");
    }

    @Test
    void regularWebApplicationStartsWithoutBootstrapConfiguration() {
        try (var context = startWeb(Map.of(), "public")) {
            assertTrue(context.getBeansOfType(BootstrapAdminProperties.class).isEmpty());
            assertTrue(context.getBeansOfType(BootstrapAdminService.class).isEmpty());
            assertEquals(0, organizations.count());
            assertEquals(0, users.count());
        }
    }

    @Test
    void startupMigratesEmptySchemaAndPreservesBothRowsAcrossRestarts() {
        jdbcTemplate.execute("CREATE SCHEMA first_start");
        try (var context = startWeb(STARTUP, "first_start")) {
            var migrations = context.getBean(Flyway.class).info();
            assertTrue(migrations.applied().length > 0);
            assertEquals(0, migrations.pending().length);
            assertFirstAdmin(context.getBean(OrganizationRepository.class), context.getBean(UserRepository.class));
        }
        String snapshot = firstStartSnapshot();
        var changed = new java.util.HashMap<>(STARTUP);
        changed.put("APP_BOOTSTRAP_ADMIN_PASSWORD", "changed-test-password");
        changed.put("APP_BOOTSTRAP_ADMIN_EMAIL", "changed@example.test");
        try (var ignored = startWeb(changed, "first_start")) {
            assertEquals(snapshot, firstStartSnapshot());
        }
        try (var ignored = startWeb(FLAG_ONLY, "first_start")) {
            assertEquals(snapshot, firstStartSnapshot());
        }
    }

    private String firstStartSnapshot() {
        return jdbcTemplate.queryForObject("""
                SELECT json_build_array(row_to_json(o), row_to_json(u))::text
                FROM first_start.organizations o CROSS JOIN first_start.users u
                """, String.class);
    }

    @Test
    void startupLeavesPartialDatabaseUnchanged() {
        organizations.saveAndFlush(new Organization("Existing", Instant.now()));
        String snapshot = jdbcTemplate.queryForObject("SELECT row_to_json(o)::text FROM organizations o", String.class);
        try (var ignored = startWeb(STARTUP, "public")) {
            assertEquals(snapshot, jdbcTemplate.queryForObject("SELECT row_to_json(o)::text FROM organizations o", String.class));
            assertEquals(0, users.count());
        }
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void invalidOrMissingCredentialsAbortStartupOnEmptyDatabase(boolean missing) {
        var invalid = new java.util.HashMap<>(STARTUP);
        invalid.put("APP_BOOTSTRAP_ADMIN_PASSWORD", "short");
        var failure = assertThrows(RuntimeException.class, () -> {
            try (var ignored = startWeb(missing ? FLAG_ONLY : invalid, "public")) {
                // Close the context even if startup unexpectedly succeeds.
            }
        });
        assertTrue(hasCauseMessage(failure, "Automatic administrator bootstrap failed"));
        assertEquals(0, organizations.count());
        assertEquals(0, users.count());
    }

    @Test
    void secondBootstrapRefusesDatabaseContainingData() {
        bootstrapAdminService.bootstrap();

        assertThrows(BootstrapAdminException.class, bootstrapAdminService::bootstrap);
        assertEquals(1, organizations.count());
        assertEquals(1, users.count());
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void userInsertFailureRollsBackOrganizationCreation(boolean automatic) {
        jdbcTemplate.execute("""
                CREATE FUNCTION reject_integration_admin_insert() RETURNS trigger
                LANGUAGE plpgsql AS $$
                BEGIN
                    RAISE EXCEPTION 'integration test rejected user insert';
                END;
                $$
                """);
        jdbcTemplate.execute("""
                CREATE TRIGGER reject_integration_admin_insert
                BEFORE INSERT ON users
                FOR EACH ROW EXECUTE FUNCTION reject_integration_admin_insert()
                """);

        try {
            RuntimeException failure = assertThrows(RuntimeException.class,
                    automatic ? bootstrapAdminService::bootstrapIfEmpty : bootstrapAdminService::bootstrap);
            assertTrue(hasCauseMessage(failure, "integration test rejected user insert"));
            assertEquals(0, organizations.count());
            assertEquals(0, users.count());
        } finally {
            jdbcTemplate.execute("DROP TRIGGER IF EXISTS reject_integration_admin_insert ON users");
            jdbcTemplate.execute("DROP FUNCTION IF EXISTS reject_integration_admin_insert()");
        }
    }

    @ParameterizedTest
    @CsvSource({"false,false", "true,true", "false,true"})
    void concurrentBootstrapAttemptsCreateOnlyOneOrganizationAndAdmin(boolean firstAutomatic,
            boolean secondAutomatic) throws Exception {
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        try (ExecutorService executor = Executors.newFixedThreadPool(2)) {
            Future<Boolean> first = executor.submit(() -> tryBootstrap(ready, start, firstAutomatic));
            Future<Boolean> second = executor.submit(() -> tryBootstrap(ready, start, secondAutomatic));

            assertTrue(ready.await(10, TimeUnit.SECONDS));
            start.countDown();
            boolean firstSucceeded = first.get(30, TimeUnit.SECONDS);
            boolean secondSucceeded = second.get(30, TimeUnit.SECONDS);
            if (secondAutomatic) {
                assertTrue(secondSucceeded);
                if (firstAutomatic) assertTrue(firstSucceeded);
            } else {
                assertNotEquals(firstSucceeded, secondSucceeded);
            }
        }

        assertEquals(1, organizations.count());
        assertEquals(1, users.count());
    }

    @Test
    void concurrentDemotionsAcrossOrganizationsCannotRemoveLastActiveAdmin() throws Exception {
        Organization firstOrganization = organizations.saveAndFlush(
                new Organization("First test municipality", Instant.now()));
        Organization secondOrganization = organizations.saveAndFlush(
                new Organization("Second test municipality", Instant.now()));
        User firstAdmin = saveAdmin(firstOrganization, "first@example.test");
        User secondAdmin = saveAdmin(secondOrganization, "second@example.test");
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);

        try (ExecutorService executor = Executors.newFixedThreadPool(2)) {
            Future<Boolean> first = executor.submit(() -> tryDemote(
                    currentUser(firstAdmin, firstOrganization), firstAdmin.getId(), ready, start));
            Future<Boolean> second = executor.submit(() -> tryDemote(
                    currentUser(secondAdmin, secondOrganization), secondAdmin.getId(), ready, start));

            assertTrue(ready.await(10, TimeUnit.SECONDS));
            start.countDown();
            assertNotEquals(first.get(30, TimeUnit.SECONDS), second.get(30, TimeUnit.SECONDS));
        }

        assertEquals(1, users.countActiveByRole(Role.ADMIN));
        assertEquals(2, organizations.count());
    }

    @Test
    void concurrentDeactivationsAcrossOrganizationsCannotRemoveLastActiveAdmin() throws Exception {
        Organization firstOrganization = organizations.saveAndFlush(
                new Organization("First test municipality", Instant.now()));
        Organization secondOrganization = organizations.saveAndFlush(
                new Organization("Second test municipality", Instant.now()));
        User firstAdmin = saveAdmin(firstOrganization, "first@example.test");
        User secondAdmin = saveAdmin(secondOrganization, "second@example.test");
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);

        try (ExecutorService executor = Executors.newFixedThreadPool(2)) {
            Future<Boolean> first = executor.submit(() -> tryDeactivate(
                    currentUser(firstAdmin, firstOrganization), firstAdmin.getId(), ready, start));
            Future<Boolean> second = executor.submit(() -> tryDeactivate(
                    currentUser(secondAdmin, secondOrganization), secondAdmin.getId(), ready, start));

            assertTrue(ready.await(10, TimeUnit.SECONDS));
            start.countDown();
            assertNotEquals(first.get(30, TimeUnit.SECONDS), second.get(30, TimeUnit.SECONDS));
        }

        assertEquals(1, users.countActiveByRole(Role.ADMIN));
        assertEquals(2, organizations.count());
        assertEquals(1, users.findAll().stream().filter(user -> user.getRole() == Role.ADMIN
                && user.isEnabled()).count());
    }

    private boolean tryBootstrap(CountDownLatch ready, CountDownLatch start, boolean automatic) throws InterruptedException {
        ready.countDown();
        assertTrue(start.await(10, TimeUnit.SECONDS));
        if (automatic) {
            bootstrapAdminService.bootstrapIfEmpty();
            return true;
        }
        try {
            bootstrapAdminService.bootstrap();
            return true;
        } catch (BootstrapAdminException expected) {
            assertEquals("Bootstrap refused: organizations or users already exist.", expected.getMessage());
            return false;
        }
    }

    private boolean tryDemote(CurrentUser currentUser, Long userId, CountDownLatch ready, CountDownLatch start)
            throws InterruptedException {
        ACTING_USER.set(currentUser);
        ready.countDown();
        assertTrue(start.await(10, TimeUnit.SECONDS));
        try {
            userService.updateUser(userId, new UpdateUserRequest(null, null, null, Role.AGENT, null));
            return true;
        } catch (se.lernia.snowy.user.ActiveAdminRequiredException expected) {
            return false;
        } finally {
            ACTING_USER.remove();
        }
    }

    private boolean tryDeactivate(CurrentUser currentUser, Long userId, CountDownLatch ready, CountDownLatch start)
            throws InterruptedException {
        ACTING_USER.set(currentUser);
        ready.countDown();
        assertTrue(start.await(10, TimeUnit.SECONDS));
        try {
            userService.updateUser(userId, new UpdateUserRequest(null, null, null, null, false));
            return true;
        } catch (se.lernia.snowy.user.ActiveAdminRequiredException expected) {
            return false;
        } finally {
            ACTING_USER.remove();
        }
    }

    private User saveAdmin(Organization organization, String email) {
        return users.saveAndFlush(User.create(organization, email, passwordEncoder.encode(TEST_PASSWORD),
                "Test", "Administrator", Role.ADMIN, true, Instant.now()));
    }

    private CurrentUser currentUser(User user, Organization organization) {
        return new CurrentUser(user.getId(), user.getEmail(), user.getFirstName(), user.getLastName(), Role.ADMIN,
                organization.getId(), organization.getName());
    }

    private boolean hasCauseMessage(Throwable throwable, String message) {
        for (Throwable cause = throwable; cause != null; cause = cause.getCause()) {
            if (cause.getMessage() != null && cause.getMessage().contains(message)) {
                return true;
            }
        }
        return false;
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class IntegrationConfiguration {
        @Bean
        ActiveAdminGuard integrationActiveAdminGuard(EntityManager entityManager, UserRepository users) {
            return new ActiveAdminGuard(entityManager, users);
        }

        @Bean
        CurrentUserProvider integrationCurrentUserProvider() {
            return () -> Objects.requireNonNull(ACTING_USER.get(), "Test actor was not set for this request.");
        }

        @Bean
        UserService integrationUserService(UserRepository users, OrganizationRepository organizations,
                CurrentUserProvider currentUserProvider, PasswordEncoder passwordEncoder, Clock clock,
                ActiveAdminGuard activeAdminGuard, TransactionTemplate transactions) {
            return new UserService(users, organizations, currentUserProvider, passwordEncoder, clock, 20,
                    activeAdminGuard, transactions, org.mockito.Mockito.mock(UserAvatarService.class),
                    org.mockito.Mockito.mock(se.lernia.snowy.auth.AuthSessionService.class));
        }
    }
}
