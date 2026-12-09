package se.lernia.snowy.support;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import org.springframework.context.ApplicationContextInitializer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.test.context.support.TestPropertySourceUtils;

/** Highest-priority test overrides, independent of development storage environment variables. */
public final class LocalImageStorageTestInitializer implements ApplicationContextInitializer<ConfigurableApplicationContext> {
    @Override public void initialize(ConfigurableApplicationContext context) {
        try {
            Path root = Files.createTempDirectory("snowy-image-test-");
            TestPropertySourceUtils.addInlinedPropertiesToEnvironment(context,
                    "app.image-storage.provider=local",
                    "app.image-storage.local-directory=" + root.resolve("images").toString().replace('\\', '/'),
                    "app.image-storage.temp-directory=" + root.resolve("staging").toString().replace('\\', '/'),
                    "app.image-storage.max-concurrent=1");
            context.addApplicationListener(event -> {
                if (event instanceof ContextClosedEvent) {
                    try (var files = Files.walk(root)) {
                        for (Path path : files.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(path);
                    } catch (IOException exception) { throw new IllegalStateException("Test storage cleanup failed"); }
                }
            });
        } catch (IOException exception) { throw new IllegalStateException("Test storage initialization failed"); }
    }
}
