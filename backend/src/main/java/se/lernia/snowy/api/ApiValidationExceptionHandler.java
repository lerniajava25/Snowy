package se.lernia.snowy.api;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import se.lernia.snowy.user.InvalidPasswordException;

import java.net.URI;
import java.util.List;
import java.util.Map;

@RestControllerAdvice
public class ApiValidationExceptionHandler {

    @ExceptionHandler({MethodArgumentNotValidException.class, MethodArgumentTypeMismatchException.class,
            MissingServletRequestParameterException.class, HttpMessageNotReadableException.class,
            InvalidPasswordException.class})
    ResponseEntity<ProblemDetail> validationFailed(Exception exception, HttpServletRequest request) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST, "The request is invalid.");
        problem.setTitle("Bad Request");
        problem.setInstance(URI.create(request.getRequestURI()));
        problem.setProperty("code", exception instanceof HttpMessageNotReadableException
                ? "INVALID_REQUEST" : "VALIDATION_FAILED");
        if (exception instanceof MethodArgumentNotValidException validationException) {
            List<Map<String, String>> errors = validationException.getBindingResult().getFieldErrors().stream()
                    .map(error -> Map.of("field", error.getField(), "code", fieldCode(error.getCode()),
                            "message", "Invalid value."))
                    .toList();
            if (!errors.isEmpty()) {
                problem.setProperty("errors", errors);
            }
        }
        return ResponseEntity.badRequest().body(problem);
    }

    private String fieldCode(String validationCode) {
        if (validationCode == null) {
            return "FORMAT";
        }
        return switch (validationCode) {
            case "NotEmpty", "NotNull" -> "REQUIRED";
            case "NotBlank" -> "BLANK";
            case "Size" -> "LENGTH";
            case "Email" -> "FORMAT";
            default -> "FORMAT";
        };
    }
}
