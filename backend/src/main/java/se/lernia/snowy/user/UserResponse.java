package se.lernia.snowy.user;

import java.time.Instant;

public record UserResponse(
        Long id,
        Long organizationId,
        String email,
        String firstName,
        String lastName,
        Role role,
        boolean enabled,
        Instant createdAt,
        Instant updatedAt,
        Instant avatarUpdatedAt
) {
    static UserResponse from(User user) {
        return new UserResponse(
                user.getId(),
                user.getOrganization().getId(),
                user.getEmail(),
                user.getFirstName(),
                user.getLastName(),
                user.getRole(),
                user.isEnabled(),
                user.getCreatedAt(),
                user.getUpdatedAt(),
                user.getAvatarUpdatedAt()
        );
    }
}
