package se.lernia.snowy.support;

import java.util.Map;
import java.util.Set;

import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.context.ApplicationContextInitializer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.ConfigurableEnvironment;

/**
 * Runs before context refresh: no datasource, Flyway or JPA beans exist yet.
 * Only the dedicated local test connection is accepted. Never log property values.
 */
public class IsolatedPostgresInitializer
        implements ApplicationContextInitializer<ConfigurableApplicationContext> {

    @Override
    public void initialize(ConfigurableApplicationContext context) {
        ConfigurableEnvironment environment = context.getEnvironment();
        require(environment, "spring.datasource.url",
                "jdbc:postgresql://127.0.0.1:55432/snowy_report_test");
        require(environment, "spring.datasource.username", "snowy_report_test");
        require(environment, "spring.jpa.hibernate.ddl-auto", "validate");
        require(environment, "spring.flyway.enabled", "true");
        require(environment, "spring.flyway.clean-disabled", "true");
        require(environment, "spring.flyway.locations", "classpath:db/migration");
        require(environment, "spring.sql.init.mode", "never");
        require(environment, "spring.ai.model.chat", "none");
        require(environment, "spring.ai.model.embedding", "none");

        // Also reject pool-level JDBC overrides, JNDI and separate Flyway connections.
        allowOnly(environment, "spring.datasource", Set.of("url", "username", "password"));
        allowOnly(environment, "spring.flyway", Set.of("enabled", "clean-disabled", "locations"));
        allowOnly(environment, "spring.jpa.properties", Set.of());
        allowOnly(environment, "spring.jpa.hibernate", Set.of("ddl-auto"));

        String password = environment.getProperty("REPORT_TEST_DB_PASSWORD");
        if (password == null || password.isBlank()
                || !password.equals(environment.getProperty("spring.datasource.password"))) {
            throw new IllegalStateException("Isolated PostgreSQL tests require their dedicated password");
        }
    }

    private static void require(ConfigurableEnvironment environment, String key, String expected) {
        if (!expected.equals(Binder.get(environment).bind(key, String.class).orElse(null))) {
            throw new IllegalStateException("Unsafe isolated PostgreSQL test configuration: " + key);
        }
    }

    private static void allowOnly(ConfigurableEnvironment environment, String prefix, Set<String> allowed) {
        Map<String, String> properties = Binder.get(environment)
                .bind(prefix, Bindable.mapOf(String.class, String.class)).orElse(Map.of());
        if (!allowed.containsAll(properties.keySet())) {
            throw new IllegalStateException("Unexpected isolated PostgreSQL test configuration under " + prefix);
        }
    }
}
