package se.lernia.snowy.auth;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/users")
public class CurrentUserController {

    private final UserProfileService profiles;

    public CurrentUserController(UserProfileService profiles) {
        this.profiles = profiles;
    }

    @GetMapping("/me")
    public CurrentUserResponse getCurrentUser() {
        return profiles.getCurrentUser();
    }
}
