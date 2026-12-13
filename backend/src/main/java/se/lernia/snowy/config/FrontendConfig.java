package se.lernia.snowy.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.ViewControllerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class FrontendConfig implements WebMvcConfigurer {

    static final String[] PAGE_PATHS = {
            "/", "/logga-in", "/rapport/ny", "/rapporter", "/rapporter/{id}",
            "/forfragningar", "/notiser", "/profil", "/profil/losenord", "/ai-chatt",
            "/admin/anvandare", "/admin/anvandare/ny", "/admin/anvandare/{id}"
    };

    @Override
    public void addViewControllers(ViewControllerRegistry registry) {
        for (String pagePath : PAGE_PATHS) {
            registry.addViewController(pagePath).setViewName("forward:/index.html");
        }
    }
}
