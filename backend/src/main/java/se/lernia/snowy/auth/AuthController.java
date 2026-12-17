package se.lernia.snowy.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.ServletWebRequest;
import se.lernia.snowy.api.error.ApiErrorCode;
import se.lernia.snowy.api.error.ApiProblemFactory;

import java.net.URI;
import java.util.UUID;
import java.util.regex.Pattern;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private static final String COOKIE = "SnowyRefresh";
    public static final String SESSION_HEADER = "X-Snowy-Session-Id";
    private static final Pattern SESSION_ID = Pattern.compile(
            "(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
    private final AuthService authService;
    private final boolean secure;

    public AuthController(AuthService authService,
                          @Value("${app.session.cookie-secure:true}") boolean secure,
                          @Value("${app.frontend-url}") String origin) {
        this.authService = authService;
        if (!secure && !origin.matches("http://(localhost|127[.]0[.]0[.]1|\\[::1\\])(:[0-9]+)?")) {
            throw new IllegalArgumentException("Insecure session cookies require a local HTTP frontend");
        }
        this.secure = secure;
    }

    @PostMapping("/login")
    public ResponseEntity<SessionResponse> login(@Valid @RequestBody LoginRequest request,
                                                  HttpServletRequest servletRequest) {
        return issued(authService.login(request, servletRequest.getRemoteAddr()));
    }

    @PostMapping("/refresh")
    public ResponseEntity<SessionResponse> refresh(@CookieValue(name = COOKIE, required = false) String token,
                                                   HttpServletRequest request) {
        return issued(authService.refresh(token, expectedSession(request)));
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(@CookieValue(name = COOKIE, required = false) String token,
                                       HttpServletRequest request) {
        authService.logout(token, expectedSession(request));
        return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE, cookie("", 0)).build();
    }

    static final class InvalidSessionHeader extends RuntimeException {}

    private static UUID expectedSession(HttpServletRequest request) {
        var values = request.getHeaders(SESSION_HEADER);
        if (!values.hasMoreElements()) throw new InvalidSessionHeader();
        String value = values.nextElement();
        if (values.hasMoreElements() || !SESSION_ID.matcher(value).matches()) throw new InvalidSessionHeader();
        return UUID.fromString(value);
    }

    private ResponseEntity<SessionResponse> issued(LoginResponse result) {
        return ResponseEntity.ok().header(HttpHeaders.SET_COOKIE,
                cookie(result.refreshToken(), result.maxAgeSeconds())).body(result.body());
    }

    private String cookie(String value, long seconds) {
        return ResponseCookie.from(COOKIE, value).httpOnly(true).secure(secure).sameSite("Strict")
                .path("/api/v1/auth").maxAge(seconds).build().toString();
    }
}

@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(assignableTypes = AuthController.class)
class AuthenticationExceptionHandler {

    private final ApiProblemFactory problems;

    AuthenticationExceptionHandler(ApiProblemFactory problems) {
        this.problems = problems;
    }

    @ExceptionHandler(AuthController.InvalidSessionHeader.class)
    ResponseEntity<ProblemDetail> invalidSessionHeader(HttpServletRequest request) {
        return ResponseEntity.badRequest()
                .body(problems.create(ApiErrorCode.VALIDATION_FAILED, request.getRequestURI()));
    }

    @ExceptionHandler(AuthSessionService.Unavailable.class)
    ResponseEntity<ProblemDetail> unavailable(HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(problems.create(ApiErrorCode.SERVICE_UNAVAILABLE, request.getRequestURI()));
    }

    @ExceptionHandler(LoginRateLimitedException.class)
    ResponseEntity<ProblemDetail> rateLimited(LoginRateLimitedException exception, HttpServletRequest request) {
        ProblemDetail problem = problems.create(ApiErrorCode.RATE_LIMITED, request.getRequestURI());
        problem.setDetail("För många inloggningsförsök. Försök igen senare.");
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .contentType(MediaType.APPLICATION_PROBLEM_JSON)
                .header(HttpHeaders.RETRY_AFTER, Long.toString(exception.retryAfterSeconds()))
                .body(problem);
    }

    @ExceptionHandler(BadCredentialsException.class)
    ResponseEntity<ProblemDetail> badCredentials(ServletWebRequest request) {
        if (!request.getRequest().getRequestURI().endsWith("/login")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(problems.create(ApiErrorCode.UNAUTHENTICATED, request.getRequest().getRequestURI()));
        }
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.UNAUTHORIZED,
                "Unable to authenticate with the supplied credentials."
        );
        problem.setTitle("Unauthorized");
        problem.setInstance(URI.create(request.getRequest().getRequestURI()));
        problem.setProperty("code", "INVALID_CREDENTIALS");
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .header("WWW-Authenticate", "Bearer")
                .body(problem);
    }
}
