package se.lernia.snowy.support;

import java.util.concurrent.atomic.AtomicBoolean;
import java.util.Map;
import java.util.stream.Stream;

import javax.sql.DataSource;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.jdbc.datasource.AbstractDataSource;
import org.springframework.core.env.SystemEnvironmentPropertySource;

import static org.assertj.core.api.Assertions.assertThat;

class IsolatedPostgresInitializerTests {

    private ApplicationContextRunner context(AtomicBoolean databaseAccess) {
        return context(databaseAccess, Map.of());
    }

    private ApplicationContextRunner context(AtomicBoolean databaseAccess, Map<String, Object> environment) {
        return new ApplicationContextRunner()
                .withPropertyValues(
                        "spring.datasource.url=jdbc:postgresql://127.0.0.1:55432/snowy_report_test",
                        "spring.datasource.username=snowy_report_test",
                        "spring.datasource.password=synthetic-test-only",
                        "REPORT_TEST_DB_PASSWORD=synthetic-test-only",
                        "spring.jpa.hibernate.ddl-auto=validate",
                        "spring.flyway.enabled=true",
                        "spring.flyway.clean-disabled=true",
                        "spring.flyway.locations=classpath:db/migration",
                        "spring.sql.init.mode=never",
                        "spring.ai.model.chat=none",
                        "spring.ai.model.embedding=none")
                .withInitializer(context -> {
                    context.getEnvironment().getPropertySources().addFirst(
                            new SystemEnvironmentPropertySource("synthetic-systemEnvironment", environment));
                    new IsolatedPostgresInitializer().initialize(context);
                })
                // This sentinel never opens a socket, even if the guard regresses.
                .withBean(DataSource.class, () -> {
                    databaseAccess.set(true);
                    return new AbstractDataSource() {
                        @Override
                        public java.sql.Connection getConnection() {
                            throw new AssertionError("A real connection must never be attempted");
                        }

                        @Override
                        public java.sql.Connection getConnection(String username, String password) {
                            return getConnection();
                        }
                    };
                });
    }

    static Stream<String> unsafeOverrides() {
        return Stream.of(
                "spring.datasource.url=jdbc:postgresql://invalid.example:1/unsafe",
                "spring.datasource.username=unexpected",
                "spring.datasource.password=unexpected",
                "REPORT_TEST_DB_PASSWORD=",
                "spring.datasource.hikari.jdbc-url=jdbc:postgresql://invalid.example:1/unsafe",
                "spring.datasource.hikari.username=unexpected",
                "spring.datasource.hikari.data-source-properties.serverName=invalid.example",
                "spring.datasource.jndi-name=unexpected",
                "spring.flyway.url=jdbc:postgresql://invalid.example:1/unsafe",
                "spring.flyway.user=unexpected",
                "spring.flyway.password=synthetic-override",
                "spring.flyway.enabled=false",
                "spring.flyway.clean-disabled=false",
                "spring.flyway.locations=classpath:unsafe",
                "spring.flyway.init-sqls=select 1",
                "spring.jpa.hibernate.ddl-auto=create",
                "spring.jpa.properties.hibernate.hbm2ddl.auto=create",
                "spring.jpa.properties.jakarta.persistence.jdbc.url=jdbc:postgresql://invalid.example:1/unsafe",
                "spring.sql.init.mode=always",
                "spring.ai.model.chat=google-genai");
    }

    @ParameterizedTest
    @MethodSource("unsafeOverrides")
    void rejectsUnsafeConfigurationBeforeDatasourceCreation(String override) {
        AtomicBoolean databaseAccess = new AtomicBoolean();
        context(databaseAccess).withPropertyValues(override).run(context -> {
            assertThat(context).hasFailed();
            assertThat(context.getStartupFailure()).isInstanceOf(IllegalStateException.class);
            assertThat(databaseAccess).isFalse();
        });
    }

    @Test
    void acceptsDedicatedConfigurationWithoutConnecting() {
        AtomicBoolean databaseAccess = new AtomicBoolean();
        context(databaseAccess).run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(databaseAccess).isTrue();
        });
    }

    @Test
    void rejectsHigherPrioritySystemPropertyBeforeDatasourceCreation() {
        AtomicBoolean databaseAccess = new AtomicBoolean();
        context(databaseAccess)
                .withSystemProperties("spring.flyway.url=jdbc:postgresql://invalid.example:1/unsafe")
                .run(context -> {
                    assertThat(context).hasFailed();
                    assertThat(databaseAccess).isFalse();
                });
    }

    static Stream<String> unsafeEnvironmentKeys() {
        return Stream.of("SPRING_DATASOURCE_URL", "SPRING_DATASOURCE_USERNAME",
                "SPRING_FLYWAY_URL", "SPRING_DATASOURCE_HIKARI_JDBCURL",
                "SPRING_JPA_HIBERNATE_DDLAUTO");
    }

    @ParameterizedTest
    @MethodSource("unsafeEnvironmentKeys")
    void rejectsEnvironmentOverridesBeforeDatasourceCreation(String key) {
        AtomicBoolean databaseAccess = new AtomicBoolean();
        context(databaseAccess, Map.of(key, "synthetic-unsafe"))
                .run(context -> {
                    assertThat(context).hasFailed();
                    assertThat(context.getStartupFailure()).isInstanceOf(IllegalStateException.class);
                    assertThat(databaseAccess).isFalse();
                });
    }
}
