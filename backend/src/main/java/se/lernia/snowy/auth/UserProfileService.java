package se.lernia.snowy.auth;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.organization.OrganizationRepository;
import se.lernia.snowy.security.CurrentUser;
import se.lernia.snowy.security.CurrentUserProvider;
import se.lernia.snowy.user.User;
import se.lernia.snowy.user.UserRepository;

import java.util.Optional;

@Service
public class UserProfileService {
    private final CurrentUserProvider currentUserProvider;
    private final UserRepository users;
    private final OrganizationRepository organizations;

    public UserProfileService(CurrentUserProvider currentUserProvider, UserRepository users,
                              OrganizationRepository organizations) {
        this.currentUserProvider = currentUserProvider;
        this.users = users;
        this.organizations = organizations;
    }

    @Transactional(readOnly = true)
    public CurrentUserResponse getCurrentUser() {
        return CurrentUserResponse.from(requireActiveUser());
    }

    @Transactional(readOnly = true)
    public String getCurrentAvatarKey() {
        return requireActiveUser().getAvatarKey();
    }

    @Transactional(readOnly = true)
    public CurrentUser requireActiveIdentity() {
        CurrentUser current = currentUserProvider.requireCurrentUser();
        requireActiveUser(current);
        return current;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public User lockActiveUser(CurrentUser initial) {
        CurrentUser current = currentUserProvider.requireCurrentUser();
        if (!initial.id().equals(current.id()) || !initial.organizationId().equals(current.organizationId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        organizations.findActiveForShare(current.organizationId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        return checkMembership(current, users.findByIdForUpdate(current.id()));
    }

    private User requireActiveUser() {
        return requireActiveUser(currentUserProvider.requireCurrentUser());
    }

    private User requireActiveUser(CurrentUser current) {
        return checkMembership(current, users.findWithOrganizationById(current.id()));
    }

    private User checkMembership(CurrentUser current, Optional<User> found) {
        return found
                .filter(User::isEnabled)
                .filter(candidate -> candidate.getOrganization().isEnabled())
                .filter(candidate -> current.organizationId().equals(candidate.getOrganization().getId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }
}
