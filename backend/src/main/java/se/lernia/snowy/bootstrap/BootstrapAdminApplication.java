package se.lernia.snowy.bootstrap;

import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.persistence.autoconfigure.EntityScan;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.organization.OrganizationRepository;
import se.lernia.snowy.user.PasswordEncoderConfiguration;
import se.lernia.snowy.user.User;
import se.lernia.snowy.user.UserRepository;

@SpringBootConfiguration
@ConditionalOnProperty(name = "app.bootstrap-admin.context", havingValue = "true")
@EnableAutoConfiguration
@EnableConfigurationProperties(BootstrapAdminProperties.class)
@EntityScan(basePackageClasses = {Organization.class, User.class})
@EnableJpaRepositories(basePackageClasses = {OrganizationRepository.class, UserRepository.class})
@Import({BootstrapAdminService.class, BootstrapAdminRunner.class,
        PasswordEncoderConfiguration.class})
public class BootstrapAdminApplication {
    public static void main(String[] args) {
        new SpringApplicationBuilder(BootstrapAdminApplication.class)
                .web(WebApplicationType.NONE)
                .properties("app.bootstrap-admin.context=true")
                .run(args);
    }

    @Bean
    java.time.Clock bootstrapClock() {
        return java.time.Clock.systemUTC();
    }
}
