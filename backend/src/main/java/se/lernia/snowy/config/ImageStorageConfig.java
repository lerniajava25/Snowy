package se.lernia.snowy.config;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import java.net.URI;
import java.time.Duration;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.core.checksums.RequestChecksumCalculation;
import software.amazon.awssdk.core.checksums.ResponseChecksumValidation;
import se.lernia.snowy.image.*;

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(ImageStorageProperties.class)
public class ImageStorageConfig {
    @Bean
    @ConditionalOnProperty(name = "app.image-storage.provider", havingValue = "local", matchIfMissing = true)
    ImageStorageService imageStorageService(ImageStorageProperties properties) {
        return new LocalImageStorageService(properties.localDirectory());
    }

    @Bean(destroyMethod = "close")
    @ConditionalOnProperty(name = "app.image-storage.provider", havingValue = "s3")
    S3Client s3Client(ImageStorageProperties properties) {
        var s3 = properties.s3();
        return S3Client.builder()
                .endpointOverride(URI.create(s3.endpoint())).region(Region.of(s3.region()))
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create(s3.accessKey(), s3.secretKey())))
                .forcePathStyle(true)
                .serviceConfiguration(builder -> builder.chunkedEncodingEnabled(false))
                .requestChecksumCalculation(RequestChecksumCalculation.WHEN_REQUIRED)
                .responseChecksumValidation(ResponseChecksumValidation.WHEN_REQUIRED)
                .httpClientBuilder(UrlConnectionHttpClient.builder().connectionTimeout(Duration.ofSeconds(5))
                        .socketTimeout(Duration.ofSeconds(30)))
                .overrideConfiguration(builder -> builder.apiCallAttemptTimeout(Duration.ofSeconds(45))
                        .apiCallTimeout(Duration.ofSeconds(60)))
                .build();
    }

    @Bean
    @ConditionalOnProperty(name = "app.image-storage.provider", havingValue = "s3")
    ImageStorageService s3ImageStorageService(ImageStorageProperties properties, S3Client client) {
        return new S3ImageStorageService(client, properties.s3().bucket());
    }

    @Bean
    ImageValidator imageValidator(ImageStorageProperties properties) {
        return new ImageValidator(properties.tempDirectory(), properties.maxConcurrent());
    }
}
