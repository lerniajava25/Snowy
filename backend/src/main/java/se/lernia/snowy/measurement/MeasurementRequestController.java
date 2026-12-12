package se.lernia.snowy.measurement;

import java.io.IOException;
import jakarta.servlet.ServletException;
import org.springframework.web.multipart.MultipartFile;
import se.lernia.snowy.report.ReportUpload;
import se.lernia.snowy.report.dto.CreateReportRequest;
import java.net.URI;
import java.util.Set;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.*;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.api.PageResponse;
import se.lernia.snowy.api.validation.ApiLimits;
import se.lernia.snowy.measurement.dto.*;

@RestController
@RequestMapping("/api/v1/measurement-requests")
public class MeasurementRequestController {
    private final MeasurementRequestService requests;

    public MeasurementRequestController(MeasurementRequestService requests) { this.requests = requests; }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<MeasurementRequestResponse> create(@Valid @RequestBody CreateMeasurementRequest body,
            HttpServletRequest request) {
        requireQueries(request, Set.of());
        var result = requests.create(body);
        return ResponseEntity.created(URI.create("/api/v1/measurement-requests/" + result.id())).body(result);
    }

    @PostMapping(value = "/{id}/complete", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<CompleteMeasurementResponse> complete(@PathVariable String id,
            @Valid @RequestPart("report") CreateReportRequest report,
            @RequestPart("image") MultipartFile image, HttpServletRequest request)
            throws IOException, ServletException {
        ReportUpload.validate(request);
        Long requestId = id(id);
        try (var input = image.getInputStream()) {
            var result = requests.complete(requestId, report, input, image.getContentType());
            return ResponseEntity.created(URI.create("/api/v1/reports/" + result.report().id())).body(result);
        }
    }

    @GetMapping
    public PageResponse<MeasurementRequestResponse> list(HttpServletRequest request) throws IOException {
        requireBodyless(request);
        requireQueries(request, Set.of("page", "size", "sort", "status", "assignmentType"));
        String sort = request.getParameter("sort");
        return requests.list(integer(request.getParameter("page"), 0), integer(request.getParameter("size"), 20),
                sort == null ? "createdAt,desc" : sort,
                enumeration(request.getParameter("status"), MeasurementRequestStatus.class),
                enumeration(request.getParameter("assignmentType"), AssignmentType.class));
    }

    @GetMapping("/{id}")
    public MeasurementRequestResponse get(@PathVariable String id, HttpServletRequest request) throws IOException {
        requireBodyless(request);
        requireQueries(request, Set.of());
        return requests.get(id(id));
    }

    @PostMapping("/{id}/accept")
    public MeasurementRequestResponse accept(@PathVariable String id, HttpServletRequest request) throws IOException {
        requireBodyless(request);
        requireQueries(request, Set.of());
        return requests.accept(id(id));
    }

    @PostMapping("/{id}/cancel")
    public MeasurementRequestResponse cancel(@PathVariable String id, HttpServletRequest request) throws IOException {
        requireBodyless(request);
        requireQueries(request, Set.of());
        return requests.cancel(id(id));
    }

    private static void requireBodyless(HttpServletRequest request) throws IOException {
        if (request.getInputStream().read() != -1) throw invalidRequest(request);
    }

    private static void requireQueries(HttpServletRequest request, Set<String> allowed) {
        request.getParameterMap().forEach((name, values) -> {
            if (!allowed.contains(name) || values.length != 1) throw invalidRequest(request);
        });
    }

    private static int integer(String value, int fallback) {
        if (value == null) return fallback;
        try {
            if (!value.matches("[0-9]+")) throw new NumberFormatException();
            return Integer.parseInt(value);
        } catch (NumberFormatException exception) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST); }
    }

    private static Long id(String value) {
        try {
            if (!value.matches("[0-9]+")) throw new NumberFormatException();
            Long parsed = Long.valueOf(value);
            if (!ApiLimits.validId(parsed)) throw new NumberFormatException();
            return parsed;
        } catch (NumberFormatException exception) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST); }
    }

    private static <T extends Enum<T>> T enumeration(String value, Class<T> type) {
        try { return value == null ? null : Enum.valueOf(type, value); }
        catch (IllegalArgumentException exception) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST); }
    }

    private static HttpMessageNotReadableException invalidRequest(HttpServletRequest request) {
        return new HttpMessageNotReadableException("Invalid measurement request", new ServletServerHttpRequest(request));
    }
}
