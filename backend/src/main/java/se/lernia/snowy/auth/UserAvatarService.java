package se.lernia.snowy.auth;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.image.ImageContent;
import se.lernia.snowy.image.ImageStorageService;

@Service
public class UserAvatarService {
    private final UserProfileService profiles;
    private final ImageStorageService images;

    public UserAvatarService(UserProfileService profiles, ImageStorageService images) {
        this.profiles = profiles;
        this.images = images;
    }

    public ImageContent openOwnAvatar() {
        String key = profiles.getCurrentAvatarKey();
        if (key == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return images.open(key);
    }
}
