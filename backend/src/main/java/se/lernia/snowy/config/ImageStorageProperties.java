package se.lernia.snowy.config;

import java.nio.file.Path;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("app.image-storage")
public record ImageStorageProperties(String provider, Path localDirectory, Path tempDirectory, int maxConcurrent) {
    public ImageStorageProperties {
        if (!"local".equals(provider)) throw new IllegalArgumentException("Image storage provider must be local");
        if (localDirectory == null || tempDirectory == null) {
            throw new IllegalArgumentException("Image storage directories are required");
        }
        Path permanent = localDirectory.toAbsolutePath().normalize();
        Path temporary = tempDirectory.toAbsolutePath().normalize();
        if (permanent.startsWith(temporary) || temporary.startsWith(permanent)) {
            throw new IllegalArgumentException("Image storage directories must be separate");
        }
        if (maxConcurrent < 1) throw new IllegalArgumentException("Image validation capacity must be positive");
    }
}
