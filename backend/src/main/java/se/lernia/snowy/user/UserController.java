package se.lernia.snowy.user;

import jakarta.validation.Valid;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.ServletWebRequest;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.api.validation.ApiLimits;

import java.net.URI;

@RestController
@RequestMapping("/api/v1/users")
public class UserController {

    private final UserService userService;

    public UserController(UserService userService) {
        this.userService = userService;
    }

    @GetMapping
    public UserPageResponse listUsers(
            @RequestParam(required = false) Integer page,
            @RequestParam(required = false) Integer size,
            @RequestParam(required = false) String sort,
            @RequestParam(required = false) Boolean enabled
    ) {
        return userService.listUsers(page, size, sort, enabled);
    }

    @GetMapping("/{id}")
    public UserResponse getUser(@PathVariable String id) {
        return userService.getUser(parseId(id));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteUser(@PathVariable String id) {
        userService.deleteUser(parseId(id));
        return ResponseEntity.noContent().build();
    }

    private static Long parseId(String id) {
        if (!id.matches("[0-9]+")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        Long userId;
        try {
            userId = Long.valueOf(id);
        } catch (NumberFormatException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (!ApiLimits.validId(userId)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return userId;
    }

    @PostMapping
    public ResponseEntity<UserResponse> createUser(@Valid @RequestBody CreateUserRequest request) {
        UserResponse user = userService.createUser(request);
        return ResponseEntity.created(URI.create("/api/v1/users/" + user.id())).body(user);
    }

    @PatchMapping("/{id}")
    public UserResponse updateUser(@PathVariable Long id, @Valid @RequestBody UpdateUserRequest request) {
        return userService.updateUser(id, request);
    }

    @PutMapping("/me/password")
    public ResponseEntity<Void> changeOwnPassword(@Valid @RequestBody ChangeOwnPasswordRequest request) {
        userService.changeOwnPassword(request);
        return ResponseEntity.noContent().build();
    }
}

@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(assignableTypes = UserController.class)
class UserRequestExceptionHandler {

    @ExceptionHandler(EmailUnavailableException.class)
    ResponseEntity<ProblemDetail> emailUnavailable(ServletWebRequest request) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.CONFLICT,
                "The email address cannot be used."
        );
        problem.setTitle("Conflict");
        problem.setInstance(URI.create(request.getRequest().getRequestURI()));
        problem.setProperty("code", "EMAIL_UNAVAILABLE");
        return ResponseEntity.status(HttpStatus.CONFLICT).body(problem);
    }

    @ExceptionHandler(InvalidUserQueryException.class)
    ResponseEntity<ProblemDetail> invalidQuery(ServletWebRequest request) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST,
                "The user list query is invalid."
        );
        problem.setTitle("Bad Request");
        problem.setInstance(URI.create(request.getRequest().getRequestURI()));
        problem.setProperty("code", "VALIDATION_FAILED");
        return ResponseEntity.badRequest().body(problem);
    }

    @ExceptionHandler(InvalidUserUpdateException.class)
    ResponseEntity<ProblemDetail> invalidUserUpdate(ServletWebRequest request) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST,
                "Updated user fields must not be blank.");
        problem.setTitle("Bad Request");
        problem.setInstance(URI.create(request.getRequest().getRequestURI()));
        problem.setProperty("code", "VALIDATION_FAILED");
        return ResponseEntity.badRequest().body(problem);
    }

    @ExceptionHandler(ActiveAdminRequiredException.class)
    ResponseEntity<ProblemDetail> activeAdminRequired(ServletWebRequest request) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT,
                "At least one active ADMIN must remain in the system.");
        problem.setTitle("Conflict");
        problem.setInstance(URI.create(request.getRequest().getRequestURI()));
        problem.setProperty("code", "ACTIVE_ADMIN_REQUIRED");
        return ResponseEntity.status(HttpStatus.CONFLICT).body(problem);
    }

    @ExceptionHandler(CurrentPasswordInvalidException.class)
    ResponseEntity<ProblemDetail> currentPasswordInvalid(ServletWebRequest request) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST,
                "The current password is incorrect.");
        problem.setTitle("Bad Request");
        problem.setInstance(URI.create(request.getRequest().getRequestURI()));
        problem.setProperty("code", "CURRENT_PASSWORD_INVALID");
        return ResponseEntity.badRequest().body(problem);
    }
}
