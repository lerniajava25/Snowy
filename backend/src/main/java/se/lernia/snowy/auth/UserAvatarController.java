package se.lernia.snowy.auth;

import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.api.error.ApiErrorCode;
import se.lernia.snowy.api.error.ApiProblemFactory;
import se.lernia.snowy.image.ImageContent;
import se.lernia.snowy.user.UserController;

import java.io.IOException;
import java.util.List;
import java.util.function.Supplier;

@RestController
@RequestMapping("/api/v1/users")
public class UserAvatarController {
    private final UserAvatarService avatars;
    private final ApiProblemFactory problems;

    public UserAvatarController(UserAvatarService avatars, ApiProblemFactory problems) {
        this.avatars = avatars;
        this.problems = problems;
    }

    @PutMapping(path = "/me/avatar", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<?> replaceOwnAvatar(MultipartHttpServletRequest request) throws IOException, ServletException {
        var files = request.getMultiFileMap();
        var parts = request.getParts();
        if (request.getQueryString() != null || !request.getParameterMap().isEmpty()
                || parts.size() > 1 || parts.stream().anyMatch(part -> part.getSubmittedFileName() == null)
                || files.size() > 1 || (!files.isEmpty() && request.getFiles("image").size() != 1)) {
            return ResponseEntity.badRequest().body(problems.create(ApiErrorCode.INVALID_REQUEST, request.getRequestURI()));
        }
        var image = request.getFile("image");
        if (image == null) {
            return ResponseEntity.badRequest().body(problems.create(ApiErrorCode.VALIDATION_FAILED,
                    request.getRequestURI(), List.of(problems.fieldError("image", "REQUIRED"))));
        }
        try (var input = image.getInputStream()) {
            return ResponseEntity.ok(avatars.replaceOwnAvatar(input, image.getContentType()));
        }
    }

    @GetMapping("/me/avatar")
    public void getOwnAvatar(HttpServletRequest request, HttpServletResponse response) throws IOException {
        stream(avatars::openOwnAvatar, request, response);
    }

    @GetMapping("/{id}/avatar")
    public void getUserAvatar(@PathVariable String id, HttpServletRequest request, HttpServletResponse response)
            throws IOException {
        Long userId = UserController.parseId(id);
        stream(() -> avatars.openUserAvatar(userId), request, response);
    }

    private void stream(Supplier<ImageContent> avatar, HttpServletRequest request, HttpServletResponse response)
            throws IOException {
        if (!request.getParameterMap().isEmpty() || request.getInputStream().read() != -1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        try (ImageContent content = avatar.get()) {
            response.setContentType(content.mediaType());
            response.setContentLengthLong(content.contentLength());
            response.setHeader("Cache-Control", "private, no-store");
            content.stream().transferTo(response.getOutputStream());
        }
    }
}
