package se.lernia.snowy.auth;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.lernia.snowy.security.CurrentUserProvider;

@RestController
@RequestMapping("/api/v1/users")
public class CurrentUserController {

    private final CurrentUserProvider currentUserProvider;

    public CurrentUserController(CurrentUserProvider currentUserProvider) {
        this.currentUserProvider = currentUserProvider;
    }

    @GetMapping("/me")
    public CurrentUserResponse getCurrentUser() {
        return CurrentUserResponse.from(currentUserProvider.requireCurrentUser());
    }
}
