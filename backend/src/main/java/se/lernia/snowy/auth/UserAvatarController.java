package se.lernia.snowy.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.image.ImageContent;

import java.io.IOException;

@RestController
@RequestMapping("/api/v1/users/me/avatar")
public class UserAvatarController {
    private final UserAvatarService avatars;

    public UserAvatarController(UserAvatarService avatars) {
        this.avatars = avatars;
    }

    @GetMapping
    public void getOwnAvatar(HttpServletRequest request, HttpServletResponse response) throws IOException {
        if (!request.getParameterMap().isEmpty() || request.getInputStream().read() != -1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        try (ImageContent content = avatars.openOwnAvatar()) {
            response.setContentType(content.mediaType());
            response.setContentLengthLong(content.contentLength());
            response.setHeader("Cache-Control", "private, no-store");
            content.stream().transferTo(response.getOutputStream());
        }
    }
}
