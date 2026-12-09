package se.lernia.snowy.config;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import se.lernia.snowy.image.*;

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(ImageStorageProperties.class)
public class ImageStorageConfig {
    @Bean
    ImageStorageService imageStorageService(ImageStorageProperties properties) {
        return new LocalImageStorageService(properties.localDirectory());
    }

    @Bean
    ImageValidator imageValidator(ImageStorageProperties properties) {
        return new ImageValidator(properties.tempDirectory(), properties.maxConcurrent());
    }
}
