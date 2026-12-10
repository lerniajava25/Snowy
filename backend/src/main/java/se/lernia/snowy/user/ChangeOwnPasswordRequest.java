package se.lernia.snowy.user;

import jakarta.validation.constraints.NotEmpty;

public record ChangeOwnPasswordRequest(
        @NotEmpty String currentPassword,
        @NotEmpty String newPassword
) {
    @Override
    public String toString() {
        return "ChangeOwnPasswordRequest[currentPassword=[REDACTED], newPassword=[REDACTED]]";
    }
}
