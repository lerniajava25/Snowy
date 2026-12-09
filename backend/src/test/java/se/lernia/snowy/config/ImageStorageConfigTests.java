package se.lernia.snowy.config;

import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import se.lernia.snowy.image.*;
import static org.assertj.core.api.Assertions.*;

class ImageStorageConfigTests {
    @TempDir Path root;
    private ApplicationContextRunner context() {
        return new ApplicationContextRunner().withUserConfiguration(ImageStorageConfig.class)
                .withPropertyValues("app.image-storage.provider=local", "app.image-storage.max-concurrent=1",
                        "app.image-storage.local-directory=" + root.resolve("images"),
                        "app.image-storage.temp-directory=" + root.resolve("temp"));
    }

    @Test void registersExactlyOneLocalProviderInIsolatedDirectories() {
        context().run(context -> {
            assertThat(context).hasNotFailed().hasSingleBean(ImageStorageService.class).hasSingleBean(ImageValidator.class);
            assertThat(context.getBean(ImageStorageService.class)).isInstanceOf(LocalImageStorageService.class);
            assertThat(root.resolve("images")).isDirectory(); assertThat(root.resolve("temp")).isDirectory();
            var properties = context.getBean(ImageStorageProperties.class);
            assertThat(properties.localDirectory()).startsWith(root);
        });
    }

    @ParameterizedTest @ValueSource(strings = {"s3", "S3", "unknown", ""})
    void rejectsUnsupportedProvider(String value) {
        context().withPropertyValues("app.image-storage.provider=" + value).run(context -> assertThat(context).hasFailed());
    }

    @ParameterizedTest @ValueSource(strings = {"0", "-1", "invalid"})
    void rejectsInvalidCapacity(String value) {
        context().withPropertyValues("app.image-storage.max-concurrent=" + value).run(context -> assertThat(context).hasFailed());
    }

    @Test void rejectsOverlappingDirectories() {
        context().withPropertyValues("app.image-storage.temp-directory=" + root.resolve("images/temp"))
                .run(context -> assertThat(context).hasFailed());
    }

    @Test void testInitializerOverridesExternalProviderAndDevelopmentPaths() {
        try (var context = new org.springframework.context.annotation.AnnotationConfigApplicationContext()) {
            var development = root.resolve("development-must-not-exist");
            context.getEnvironment().getPropertySources().addFirst(new org.springframework.core.env.MapPropertySource(
                    "external-storage", java.util.Map.of("app.image-storage.provider", "s3",
                    "app.image-storage.local-directory", development.toString(),
                    "app.image-storage.temp-directory", development.resolve("temp").toString())));
            new se.lernia.snowy.support.LocalImageStorageTestInitializer().initialize(context);
            context.register(ImageStorageConfig.class); context.refresh();
            assertThat(context.getBeansOfType(ImageStorageService.class)).hasSize(1);
            assertThat(context.getBean(ImageStorageProperties.class).provider()).isEqualTo("local");
            assertThat(development).doesNotExist();
            Path isolated = context.getBean(ImageStorageProperties.class).localDirectory();
            context.close();
            assertThat(isolated).doesNotExist();
        }
    }
}
