package se.lernia.snowy.auth;

import se.lernia.snowy.security.CurrentUser;
import se.lernia.snowy.user.Role;

public record CurrentUserResponse(
        Long id,
        String email,
        String firstName,
        String lastName,
        Role role,
        OrganizationSummary organization
) {
    public static CurrentUserResponse from(CurrentUser user) {
        return new CurrentUserResponse(
                user.id(), user.email(), user.firstName(), user.lastName(), user.role(),
                new OrganizationSummary(user.organizationId(), user.organizationName())
        );
    }
}
