package se.lernia.snowy.auth;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

public record LoginRequest(
        @NotEmpty
        @Email
        @Size(max = 255)
        String email,
        @NotEmpty
        String password
) {
    public LoginRequest {
        if (email != null) {
            email = email.trim();
        }
    }
}
