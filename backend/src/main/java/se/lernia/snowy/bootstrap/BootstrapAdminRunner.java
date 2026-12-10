package se.lernia.snowy.bootstrap;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;

@ConditionalOnProperty(name = "app.bootstrap-admin.enabled", havingValue = "true")
public class BootstrapAdminRunner implements ApplicationRunner {
    private final BootstrapAdminService service;

    public BootstrapAdminRunner(BootstrapAdminService service) {
        this.service = service;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (!args.containsOption("bootstrap-admin")) {
            throw new IllegalStateException("Bootstrap requires the explicit --bootstrap-admin command.");
        }
        service.bootstrap();
    }
}
