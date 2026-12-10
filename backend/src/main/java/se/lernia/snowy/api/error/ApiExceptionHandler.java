package se.lernia.snowy.api.error;

import java.util.Comparator;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.MethodParameter;
import org.springframework.http.*;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.MatrixVariable;
import org.springframework.web.context.request.ServletWebRequest;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;
import tools.jackson.databind.DatabindException;
import tools.jackson.databind.exc.InvalidFormatException;
import tools.jackson.databind.exc.UnrecognizedPropertyException;
import tools.jackson.core.exc.StreamReadException;
import se.lernia.snowy.image.ImageValidationException;
import se.lernia.snowy.image.ImageStorageException;

@RestControllerAdvice
public class ApiExceptionHandler extends ResponseEntityExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);
    private final ApiProblemFactory problems;

    public ApiExceptionHandler(ApiProblemFactory problems) { this.problems = problems; }

    @ExceptionHandler(se.lernia.snowy.measurement.MeasurementRequestConflict.class)
    public ResponseEntity<Object> handleMeasurementConflict(
            se.lernia.snowy.measurement.MeasurementRequestConflict exception, WebRequest request) {
        return response(HttpStatus.CONFLICT, exception.isRecipient()
                ? ApiErrorCode.RECIPIENT_NOT_ELIGIBLE : ApiErrorCode.INVALID_STATE_TRANSITION,
                request, new HttpHeaders(), List.of());
    }

    @ExceptionHandler(se.lernia.snowy.report.InvalidAnalysisStateException.class)
    public ResponseEntity<Object> handleAnalysisState(Exception exception, WebRequest request) {
        return response(HttpStatus.CONFLICT, ApiErrorCode.INVALID_STATE_TRANSITION,
                request, new HttpHeaders(), List.of());
    }

    @ExceptionHandler({jakarta.persistence.OptimisticLockException.class,
            org.springframework.dao.OptimisticLockingFailureException.class})
    public ResponseEntity<Object> handleReportVersionConflict(Exception exception, WebRequest request) {
        return response(HttpStatus.CONFLICT, ApiErrorCode.REPORT_VERSION_CONFLICT,
                request, new HttpHeaders(), List.of());
    }

    @ExceptionHandler(ImageValidationException.class)
    public ResponseEntity<Object> handleImageValidation(ImageValidationException exception, WebRequest request) {
        ApiErrorCode code = switch (exception.reason()) {
            case INVALID -> ApiErrorCode.INVALID_IMAGE;
            case TOO_LARGE -> ApiErrorCode.IMAGE_TOO_LARGE;
            case UNSUPPORTED -> ApiErrorCode.UNSUPPORTED_MEDIA_TYPE;
        };
        return response(HttpStatus.valueOf(code.status()), code, request, new HttpHeaders(), List.of());
    }

    @ExceptionHandler(ImageStorageException.class)
    public ResponseEntity<Object> handleImageStorage(ImageStorageException exception, WebRequest request) {
        logServerError(exception);
        ApiErrorCode code = exception.reason() == ImageStorageException.Reason.UNAVAILABLE
                ? ApiErrorCode.SERVICE_UNAVAILABLE : ApiErrorCode.INTERNAL_ERROR;
        return response(HttpStatus.valueOf(code.status()), code, request, new HttpHeaders(), List.of());
    }

    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(MethodArgumentNotValidException exception,
            HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        List<FieldError> errors = exception.getBindingResult().getAllErrors().stream().map(error -> {
            String field = error instanceof org.springframework.validation.FieldError item ? item.getField() : "";
            String code = constraintCode(error.getCode());
            return problems.fieldError(field, code);
        }).distinct().sorted(Comparator.comparing(FieldError::field).thenComparing(FieldError::code)).toList();
        return response(status, ApiErrorCode.VALIDATION_FAILED, request, headers, errors);
    }

    @Override
    protected ResponseEntity<Object> handleHttpMessageNotReadable(HttpMessageNotReadableException exception,
            HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        Throwable cause = exception.getCause();
        // Parsing errors, including duplicate names, can be wrapped with a property path.
        for (Throwable current = cause; current != null; current = current.getCause()) {
            if (current instanceof StreamReadException) {
                return response(status, ApiErrorCode.INVALID_REQUEST, request, headers, List.of());
            }
        }
        if (cause instanceof UnrecognizedPropertyException) {
            // Do not echo arbitrary client-supplied property names.
            return response(status, ApiErrorCode.INVALID_REQUEST, request, headers,
                    List.of(problems.fieldError("", "UNKNOWN_FIELD")));
        }
        if (cause instanceof DatabindException binding) {
            // A root-level failure (including trailing JSON) is an invalid request document,
            // rather than a constraint failure on a known transport property.
            if (binding.getPath().isEmpty()) {
                return response(status, ApiErrorCode.INVALID_REQUEST, request, headers, List.of());
            }
            String field = binding.getPath().stream().map(reference -> reference.getPropertyName())
                    .filter(java.util.Objects::nonNull).reduce((left, right) -> left + "." + right).orElse("");
            String code = "TYPE";
            if (binding instanceof InvalidFormatException format) {
                if (format.getTargetType().isEnum()) code = "ENUM";
                else if (format.getTargetType() == java.math.BigDecimal.class) {
                    code = "DECIMAL_SCALE".equals(format.getOriginalMessage()) ? "DECIMAL_SCALE" : "RANGE";
                }
                else if (format.getTargetType() == Long.class) code = "RANGE";
                else if (format.getTargetType() == Double.class) code = "RANGE";
            }
            return response(status, ApiErrorCode.VALIDATION_FAILED, request, headers,
                    List.of(problems.fieldError(field, code)));
        }
        return response(status, ApiErrorCode.INVALID_REQUEST, request, headers, List.of());
    }

    @Override
    protected ResponseEntity<Object> handleExceptionInternal(Exception exception, Object body, HttpHeaders headers,
            HttpStatusCode status, WebRequest request) {
        if (status.is5xxServerError()) logServerError(exception);
        return response(status, codeFor(status), request, headers, List.of());
    }

    @Override
    protected ResponseEntity<Object> handleHandlerMethodValidationException(HandlerMethodValidationException exception,
            HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        if (exception.isForReturnValue()) {
            logServerError(exception);
            return response(status, ApiErrorCode.INTERNAL_ERROR, request, headers, List.of());
        }
        var errors = exception.getParameterValidationResults().stream()
                .flatMap(result -> result.getResolvableErrors().stream().map(error -> {
                    String field = error instanceof org.springframework.validation.FieldError item
                            ? item.getField() : transportName(result.getMethodParameter());
                    String[] codes = error.getCodes();
                    String constraint = codes == null || codes.length == 0 ? null : codes[codes.length - 1];
                    return problems.fieldError(field == null ? "" : field, constraintCode(constraint));
                }))
                .distinct().sorted(Comparator.comparing(FieldError::field).thenComparing(FieldError::code)).toList();
        return response(status, ApiErrorCode.VALIDATION_FAILED, request, headers, errors);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<Object> handleUnexpected(Exception exception, WebRequest request) {
        if (exception instanceof ErrorResponse error) {
            if (error.getStatusCode().is5xxServerError()) logServerError(exception);
            return response(error.getStatusCode(), codeFor(error.getStatusCode()), request, error.getHeaders(), List.of());
        }
        logServerError(exception);
        return response(HttpStatus.INTERNAL_SERVER_ERROR, ApiErrorCode.INTERNAL_ERROR, request, new HttpHeaders(), List.of());
    }

    private void logServerError(Exception exception) {
        // Do not log the exception/message/cause or any request data. Only code metadata is used.
        String location = "unavailable";
        for (StackTraceElement frame : exception.getStackTrace()) {
            if (frame.getClassName().startsWith("se.lernia.snowy.")) {
                location = frame.getClassName() + "." + frame.getMethodName() + ":" + frame.getLineNumber();
                break;
            }
        }
        log.error("Server error: type={}, location={}", exception.getClass().getName(), location);
    }

    private String transportName(MethodParameter parameter) {
        RequestParam query = parameter.getParameterAnnotation(RequestParam.class);
        if (query != null) return explicitName(query.name(), query.value(), parameter);
        PathVariable path = parameter.getParameterAnnotation(PathVariable.class);
        if (path != null) return explicitName(path.name(), path.value(), parameter);
        RequestHeader header = parameter.getParameterAnnotation(RequestHeader.class);
        if (header != null) return explicitName(header.name(), header.value(), parameter);
        CookieValue cookie = parameter.getParameterAnnotation(CookieValue.class);
        if (cookie != null) return explicitName(cookie.name(), cookie.value(), parameter);
        MatrixVariable matrix = parameter.getParameterAnnotation(MatrixVariable.class);
        if (matrix != null) return explicitName(matrix.name(), matrix.value(), parameter);
        return parameter.getParameterName();
    }

    private String explicitName(String name, String value, MethodParameter parameter) {
        if (!name.isEmpty()) return name;
        return value.isEmpty() ? parameter.getParameterName() : value;
    }

    private ApiErrorCode codeFor(HttpStatusCode status) {
        return switch (status.value()) {
            case 400 -> ApiErrorCode.VALIDATION_FAILED;
            case 401 -> ApiErrorCode.UNAUTHENTICATED;
            case 403 -> ApiErrorCode.ACCESS_DENIED;
            case 404 -> ApiErrorCode.RESOURCE_NOT_FOUND;
            case 413 -> ApiErrorCode.IMAGE_TOO_LARGE;
            case 415 -> ApiErrorCode.UNSUPPORTED_MEDIA_TYPE;
            case 429 -> ApiErrorCode.RATE_LIMITED;
            case 500 -> ApiErrorCode.INTERNAL_ERROR;
            case 503 -> ApiErrorCode.SERVICE_UNAVAILABLE;
            default -> null; // No application code is inferred for an undefined framework/domain status.
        };
    }

    private String constraintCode(String constraint) {
        if (constraint == null) return "FORMAT";
        return switch (constraint) {
            case "NotNull", "NotEmpty", "ValidReportPatch" -> "REQUIRED";
            case "NotBlank" -> "BLANK";
            case "Min", "Max", "DecimalMin", "DecimalMax", "FiniteCoordinate", "Positive", "PositiveOrZero" -> "RANGE";
            case "DecimalScale" -> "DECIMAL_SCALE";
            case "Size", "CodePointLength" -> "LENGTH";
            default -> "FORMAT";
        };
    }

    private ResponseEntity<Object> response(HttpStatusCode status, ApiErrorCode code, WebRequest request,
            HttpHeaders originalHeaders, List<FieldError> errors) {
        String path = request instanceof ServletWebRequest servlet ? servlet.getRequest().getRequestURI() : "/";
        HttpHeaders headers = new HttpHeaders();
        headers.putAll(originalHeaders);
        if (status.value() == 401 && headers.getFirst(HttpHeaders.WWW_AUTHENTICATE) == null) {
            headers.set(HttpHeaders.WWW_AUTHENTICATE, "Bearer");
        }
        headers.setContentType(MediaType.APPLICATION_PROBLEM_JSON);
        ProblemDetail problem = code == null ? problems.createFrameworkProblem(status, path)
                : problems.create(code, path, errors);
        return new ResponseEntity<>(problem, headers, status);
    }
}
