package se.lernia.snowy.bootstrap;

import org.junit.jupiter.api.Test;
import org.springframework.boot.DefaultApplicationArguments;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class BootstrapAdminRunnerTests {
    @Test
    void requiresExplicitCommandBeforeStartingBootstrap() {
        BootstrapAdminService service = mock(BootstrapAdminService.class);
        BootstrapAdminRunner runner = new BootstrapAdminRunner(service);

        assertThrows(IllegalStateException.class,
                () -> runner.run(new DefaultApplicationArguments("--app.bootstrap-admin.enabled=true")));
        verify(service, never()).bootstrap();
    }

    @Test
    void startsOnlyWithExplicitBootstrapOption() throws Exception {
        BootstrapAdminService service = mock(BootstrapAdminService.class);
        BootstrapAdminRunner runner = new BootstrapAdminRunner(service);

        runner.run(new DefaultApplicationArguments("--app.bootstrap-admin.enabled=true", "--bootstrap-admin"));

        verify(service).bootstrap();
    }
}
