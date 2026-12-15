package se.lernia.snowy.auth;

import com.fasterxml.jackson.annotation.JsonInclude;
import se.lernia.snowy.user.Role;
import se.lernia.snowy.user.User;

import java.time.Instant;

public record CurrentUserResponse(
        Long id,
        String email,
        String firstName,
        String lastName,
        Role role,
        OrganizationSummary organization,
        @JsonInclude(JsonInclude.Include.ALWAYS) Instant avatarUpdatedAt
) {
    public static CurrentUserResponse from(User user) {
        var organization = user.getOrganization();
        return new CurrentUserResponse(
                user.getId(), user.getEmail(), user.getFirstName(), user.getLastName(), user.getRole(),
                new OrganizationSummary(organization.getId(), organization.getName()),
                user.getAvatarUpdatedAt()
        );
    }
}
