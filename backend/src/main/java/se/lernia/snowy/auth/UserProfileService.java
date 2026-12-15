package se.lernia.snowy.auth;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.security.CurrentUser;
import se.lernia.snowy.security.CurrentUserProvider;
import se.lernia.snowy.user.User;
import se.lernia.snowy.user.UserRepository;

@Service
public class UserProfileService {
    private final CurrentUserProvider currentUserProvider;
    private final UserRepository users;

    public UserProfileService(CurrentUserProvider currentUserProvider, UserRepository users) {
        this.currentUserProvider = currentUserProvider;
        this.users = users;
    }

    @Transactional(readOnly = true)
    public CurrentUserResponse getCurrentUser() {
        CurrentUser current = currentUserProvider.requireCurrentUser();
        User user = users.findWithOrganizationById(current.id())
                .filter(User::isEnabled)
                .filter(candidate -> candidate.getOrganization().isEnabled())
                .filter(candidate -> current.organizationId().equals(candidate.getOrganization().getId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        return CurrentUserResponse.from(user);
    }
}
