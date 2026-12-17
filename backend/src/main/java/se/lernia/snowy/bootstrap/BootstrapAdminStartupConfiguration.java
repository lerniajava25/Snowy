package se.lernia.snowy.bootstrap;

import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.DependsOn;
import org.springframework.context.annotation.Import;

@Configuration(proxyBeanMethods = false)
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@ConditionalOnProperty(name = "app.bootstrap-admin.on-startup", havingValue = "true")
@ConditionalOnProperty(name = "app.bootstrap-admin.context", havingValue = "false", matchIfMissing = true)
@EnableConfigurationProperties(BootstrapAdminProperties.class)
@Import(BootstrapAdminService.class)
public class BootstrapAdminStartupConfiguration {

    @Bean
    @DependsOn("flywayInitializer")
    ApplicationRunner bootstrapAdminStartupRunner(BootstrapAdminService service) {
        return args -> {
            try {
                service.bootstrapIfEmpty();
            } catch (RuntimeException failure) {
                // Persistence exceptions can include row values. Keep them out of startup logs.
                throw new BootstrapAdminException("Automatic administrator bootstrap failed. Check configuration and database access.");
            }
        };
    }
}
