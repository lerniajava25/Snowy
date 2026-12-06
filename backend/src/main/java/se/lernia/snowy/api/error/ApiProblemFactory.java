package se.lernia.snowy.api.error;

import java.net.URI;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.stereotype.Component;

@Component
public class ApiProblemFactory {
    public ProblemDetail create(ApiErrorCode code, String path) {
        return create(code, path, List.of());
    }

    public ProblemDetail create(ApiErrorCode code, String path, List<FieldError> errors) {
        ProblemDetail problem = baseProblem(HttpStatusCode.valueOf(code.status()), path, detail(code));
        problem.setProperty("code", code.name());
        if (!errors.isEmpty()) problem.setProperty("errors", List.copyOf(errors));
        return problem;
    }

    // Framework statuses outside the application's defined mappings use standard ProblemDetail.
    // They intentionally do not claim conformance to the application's code-required Problem schema.
    public ProblemDetail createFrameworkProblem(HttpStatusCode status, String path) {
        return baseProblem(status, path, "Begäran kunde inte hanteras.");
    }

    private ProblemDetail baseProblem(HttpStatusCode status, String path, String detail) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setType(URI.create("about:blank"));
        HttpStatus known = HttpStatus.resolve(status.value());
        problem.setTitle(known == null ? "HTTP Error" : known.getReasonPhrase());
        problem.setInstance(safePath(path));
        return problem;
    }

    private URI safePath(String path) {
        if (path == null || !path.startsWith("/") || path.startsWith("//")) return URI.create("/");
        String clean = path.split("[?#]", 2)[0];
        try { return URI.create(clean); }
        catch (IllegalArgumentException exception) { return URI.create("/"); }
    }

    private String detail(ApiErrorCode code) {
        return switch (code) {
            case VALIDATION_FAILED -> "Kontrollera de angivna uppgifterna.";
            case INVALID_REQUEST -> "Begäran kunde inte tolkas.";
            case INVALID_IMAGE -> "Bilden kunde inte läsas.";
            case UNAUTHENTICATED -> "Du behöver logga in.";
            case INVALID_CREDENTIALS -> "Inloggningen misslyckades.";
            case ACCESS_DENIED -> "Du saknar behörighet för åtgärden.";
            case RESOURCE_NOT_FOUND -> "Resursen kunde inte hittas.";
            case REPORT_VERSION_CONFLICT -> "Rapporten har ändrats. Hämta den senaste versionen.";
            case INVALID_STATE_TRANSITION -> "Åtgärden är inte tillåten i nuvarande tillstånd.";
            case RECIPIENT_NOT_ELIGIBLE -> "Mottagaren kan inte väljas.";
            case EMAIL_UNAVAILABLE -> "E-postadressen kan inte användas.";
            case IMAGE_TOO_LARGE -> "Bilden är för stor.";
            case UNSUPPORTED_MEDIA_TYPE -> "Innehållstypen stöds inte.";
            case RATE_LIMITED -> "För många förfrågningar. Försök igen senare.";
            case INTERNAL_ERROR -> "Ett internt fel inträffade.";
            case SERVICE_UNAVAILABLE -> "Tjänsten är tillfälligt otillgänglig.";
        };
    }

    public FieldError fieldError(String field, String code) {
        String message = switch (code) {
            case "REQUIRED" -> "Fältet måste anges.";
            case "TYPE" -> "Värdet har fel typ.";
            case "RANGE" -> "Värdet ligger utanför tillåtet intervall.";
            case "DECIMAL_SCALE" -> "Ange högst två decimaler.";
            case "LENGTH" -> "Texten är för lång.";
            case "BLANK" -> "Texten får inte vara tom.";
            case "ENUM" -> "Välj ett tillåtet alternativ.";
            case "UNKNOWN_FIELD" -> "Begäran innehåller ett okänt fält.";
            case "FORMAT" -> "Värdet har fel format.";
            default -> throw new IllegalArgumentException("Unsupported field error code");
        };
        return new FieldError(field, code, message);
    }
}
