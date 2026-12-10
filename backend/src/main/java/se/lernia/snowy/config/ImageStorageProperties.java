package se.lernia.snowy.config;

import java.nio.file.Path;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("app.image-storage")
public record ImageStorageProperties(String provider, Path localDirectory, Path tempDirectory, int maxConcurrent,
                                     S3 s3) {
    public ImageStorageProperties {
        if (provider == null) provider = "local";
        if (!"local".equals(provider) && !"s3".equals(provider)) {
            throw new IllegalArgumentException("Unsupported image storage provider");
        }
        if (tempDirectory == null || ("local".equals(provider) && localDirectory == null)) {
            throw new IllegalArgumentException("Image storage directories are required");
        }
        Path permanent = localDirectory == null ? null : localDirectory.toAbsolutePath().normalize();
        Path temporary = tempDirectory.toAbsolutePath().normalize();
        if ("local".equals(provider) && (permanent.startsWith(temporary) || temporary.startsWith(permanent))) {
            throw new IllegalArgumentException("Image storage directories must be separate");
        }
        if (maxConcurrent < 1) throw new IllegalArgumentException("Image validation capacity must be positive");
        if ("s3".equals(provider)) {
            if (s3 == null) throw new IllegalArgumentException("S3 configuration is required");
            s3.validate();
        }
    }

    public record S3(String endpoint, String region, String bucket, String accessKey, String secretKey) {
        private void validate() {
            if (blank(endpoint) || blank(region) || blank(bucket) || blank(accessKey) || blank(secretKey)) {
                throw new IllegalArgumentException("S3 endpoint, region, bucket and credentials are required");
            }
            java.net.URI uri;
            try { uri = java.net.URI.create(endpoint); }
            catch (IllegalArgumentException exception) { throw new IllegalArgumentException("Invalid S3 endpoint"); }
            if (!("https".equals(uri.getScheme()) || "http".equals(uri.getScheme())) || uri.getHost() == null
                    || uri.getUserInfo() != null || uri.getQuery() != null || uri.getFragment() != null) {
                throw new IllegalArgumentException("Invalid S3 endpoint");
            }
        }
        private static boolean blank(String value) { return value == null || value.isBlank(); }
        @Override public String toString() { return "S3[configuration redacted]"; }
    }
}
