package se.lernia.snowy.bootstrap;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.bootstrap-admin")
public record BootstrapAdminProperties(
        @NotBlank @Size(max = 255) String organizationName,
        @NotBlank @Email @Size(max = 255) String email,
        @NotBlank String password,
        @NotBlank @Size(max = 100) String firstName,
        @NotBlank @Size(max = 100) String lastName
) {
    public BootstrapAdminProperties {
        if (email != null) {
            email = email.trim();
        }
    }

    @Override
    public String toString() {
        return "BootstrapAdminProperties[organizationName=" + organizationName
                + ", email=" + email
                + ", password=[REDACTED]"
                + ", firstName=" + firstName
                + ", lastName=" + lastName + "]";
    }
}
