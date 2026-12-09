package se.lernia.snowy.image;

import java.io.ByteArrayInputStream;
import java.nio.file.Files;
import java.util.Comparator;
import javax.imageio.ImageIO;
import se.lernia.snowy.config.ImageStorageConfig;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.core.env.MapPropertySource;
import java.util.Map;

/** Invoked through Boot PropertiesLauncher after packaging, without starting JPA or a server. */
public final class PackagedImageDecoderProbe {
    public static void main(String[] args) throws Exception {
        var root = Files.createTempDirectory("snowy-packaged-images-");
        try (var context = new AnnotationConfigApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("isolated-image-probe", Map.of(
                    "app.image-storage.provider", "local", "app.image-storage.max-concurrent", "1",
                    "app.image-storage.local-directory", root.resolve("images").toString(),
                    "app.image-storage.temp-directory", root.resolve("temp").toString())));
            context.register(ImageStorageConfig.class); context.refresh();
            var validator = context.getBean(ImageValidator.class);
            var storage = context.getBean(ImageStorageService.class);
            for (String name : new String[] {"lossy.webp", "lossless.webp", "transparent.webp"}) {
                byte[] bytes = ImageTestFixtures.resource(name);
                try (var input = new ByteArrayInputStream(bytes); var image = validator.validate(input, "image/webp")) {
                    var stored = storage.store(image);
                    try (var content = storage.open(stored.key())) {
                        if (!java.util.Arrays.equals(bytes, content.stream().readAllBytes())) throw new AssertionError("Round trip failed");
                    }
                    storage.delete(stored.key());
                }
            }
            var reader = ImageIO.getImageReadersByFormatName("WebP").next();
            try {
                String source = reader.getClass().getProtectionDomain().getCodeSource().getLocation().toString();
                if (!source.contains("BOOT-INF/lib/imageio-webp-3.15.3.jar")) throw new AssertionError("Decoder did not load from packaged JAR");
            } finally { reader.dispose(); }
            System.out.println("PACKAGED_IMAGE_PROBE_OK: Spring beans and all three WebP fixtures; decoder from nested Boot JAR");
        } finally {
            try (var paths = Files.walk(root)) {
                for (var path : paths.sorted(Comparator.reverseOrder()).toList()) Files.delete(path);
            }
        }
    }
}
