package se.lernia.snowy.bootstrap;

import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;
import jakarta.validation.Validator;
import org.junit.jupiter.api.Test;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import se.lernia.snowy.organization.OrganizationRepository;
import se.lernia.snowy.user.UserRepository;

import java.time.Clock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class BootstrapAdminStartupConfigurationTests {
    private static final String ENABLED = "app.bootstrap-admin.on-startup=true";
    private final WebApplicationContextRunner web = new WebApplicationContextRunner()
            .withUserConfiguration(BootstrapAdminStartupConfiguration.class);

    @Test
    void disabledByDefaultEvenWithManualFlag() {
        web.withPropertyValues("app.bootstrap-admin.enabled=true").run(context -> {
            assertThat(context).doesNotHaveBean(ApplicationRunner.class)
                    .doesNotHaveBean(BootstrapAdminService.class)
                    .doesNotHaveBean(BootstrapAdminProperties.class);
        });
    }

    @Test
    void explicitFalseDisablesStartupBootstrap() {
        web.withPropertyValues("app.bootstrap-admin.on-startup=false").run(context ->
                assertThat(context).doesNotHaveBean(ApplicationRunner.class));
    }

    @Test
    void nonWebContextNeverRegistersStartupBootstrap() {
        new ApplicationContextRunner().withUserConfiguration(BootstrapAdminStartupConfiguration.class)
                .withPropertyValues(ENABLED).run(context ->
                        assertThat(context).doesNotHaveBean(ApplicationRunner.class)
                                .doesNotHaveBean(BootstrapAdminService.class));
    }

    @Test
    void manualContextKeepsOnlyTheExplicitCommandRunner() {
        var service = mock(BootstrapAdminService.class);
        new ApplicationContextRunner()
                .withUserConfiguration(BootstrapAdminStartupConfiguration.class, BootstrapAdminRunner.class)
                .withBean(BootstrapAdminService.class, () -> service)
                .withPropertyValues(ENABLED, "app.bootstrap-admin.context=true", "app.bootstrap-admin.enabled=true")
                .run(context -> {
                    assertThat(context).hasSingleBean(ApplicationRunner.class).hasSingleBean(BootstrapAdminService.class);
                    context.getBean(ApplicationRunner.class).run(new DefaultApplicationArguments("--bootstrap-admin"));
                    verify(service).bootstrap();
                    org.mockito.Mockito.verifyNoMoreInteractions(service);
                });
    }

    @Test
    void enabledWebRunnerChecksExistingDataWithoutCredentialsOrEarlyValidation() {
        var organizations = mock(OrganizationRepository.class);
        var users = mock(UserRepository.class);
        var validator = mock(Validator.class);
        var entityManager = mock(EntityManager.class);
        var lock = mock(Query.class);
        when(entityManager.createNativeQuery("select pg_advisory_xact_lock(:lockKey)")).thenReturn(lock);
        when(lock.setParameter("lockKey", 741923804L)).thenReturn(lock);
        when(organizations.count()).thenReturn(1L);
        when(users.count()).thenReturn(1L);

        web.withPropertyValues(ENABLED, "app.bootstrap-admin.enabled=true")
                .withBean("flywayInitializer", Object.class, Object::new)
                .withBean(EntityManager.class, () -> entityManager)
                .withBean(OrganizationRepository.class, () -> organizations)
                .withBean(UserRepository.class, () -> users)
                .withBean(Validator.class, () -> validator)
                .withBean(PasswordEncoder.class, () -> mock(PasswordEncoder.class))
                .withBean(Clock.class, Clock::systemUTC)
                .run(context -> {
                    assertThat(context).hasSingleBean(ApplicationRunner.class)
                            .hasSingleBean(BootstrapAdminService.class)
                            .hasSingleBean(BootstrapAdminProperties.class)
                            .doesNotHaveBean(BootstrapAdminRunner.class);
                    verifyNoInteractions(entityManager);
                    context.getBean(ApplicationRunner.class).run(new DefaultApplicationArguments());
                    verify(organizations).count();
                    verify(users).count();
                    verifyNoInteractions(validator);
                });
    }

    @Test
    void startupFailurePropagatesWithoutSensitiveDetails() {
        var service = mock(BootstrapAdminService.class);
        org.mockito.Mockito.doThrow(new IllegalStateException("sensitive row")).when(service).bootstrapIfEmpty();
        var runner = new BootstrapAdminStartupConfiguration().bootstrapAdminStartupRunner(service);

        var failure = assertThrows(BootstrapAdminException.class, () -> runner.run(new DefaultApplicationArguments()));

        assertThat(failure).hasNoCause().hasMessageNotContaining("sensitive row");
    }
}
