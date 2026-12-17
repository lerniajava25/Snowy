
package se.lernia.snowy.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import se.lernia.snowy.auth.AuthController;

import java.util.List;

@Configuration
public class CorsConfig implements WebMvcConfigurer {

    @Value("${app.frontend-url}")
    private String frontendUrl;

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/v1/auth/**")
                .allowedOrigins(frontendUrl)
                .allowedMethods("POST", "OPTIONS")
                .allowedHeaders("Authorization", "Content-Type", AuthCsrfFilter.HEADER, AuthController.SESSION_HEADER)
                .allowCredentials(true)
                .exposedHeaders(HttpHeaders.RETRY_AFTER);
        registry.addMapping("/api/**")
                .allowedOrigins(frontendUrl)
                .allowedMethods("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")
                .allowedHeaders("*");
    }

    @Bean
    CorsConfigurationSource corsConfigurationSource(@Value("${app.frontend-url}") String frontendUrl) {
        CorsConfiguration configuration = new CorsConfiguration();
        configuration.setAllowedOrigins(List.of(frontendUrl));
        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("Authorization", "Content-Type"));
        configuration.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        CorsConfiguration login = new CorsConfiguration(configuration);
        login.setAllowCredentials(true);
        login.setAllowedMethods(List.of("POST", "OPTIONS"));
        login.setAllowedHeaders(List.of("Authorization", "Content-Type", AuthCsrfFilter.HEADER, AuthController.SESSION_HEADER));
        login.setExposedHeaders(List.of(HttpHeaders.RETRY_AFTER));
        source.registerCorsConfiguration("/api/v1/auth/**", login);
        source.registerCorsConfiguration("/api/**", configuration);
        source.registerCorsConfiguration("/actuator/health", configuration);
        return source;
    }
}
