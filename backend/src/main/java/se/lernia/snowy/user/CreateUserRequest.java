package se.lernia.snowy.user;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record CreateUserRequest(
        @NotBlank
        @Email
        @Size(max = 255)
        String email,
        @NotEmpty
        String password,
        @NotBlank
        @Size(max = 100)
        String firstName,
        @NotBlank
        @Size(max = 100)
        String lastName,
        @NotNull
        Role role,
        Boolean enabled
) {
    public CreateUserRequest {
        if (email != null) {
            email = email.trim();
        }
        enabled = enabled == null || enabled;
    }
}
