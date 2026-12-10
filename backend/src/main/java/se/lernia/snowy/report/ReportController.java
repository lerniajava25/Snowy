package se.lernia.snowy.report;

import se.lernia.snowy.ai.dto.AnalysisResponse;

import java.io.IOException;
import java.net.URI;
import java.util.Set;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.HttpStatus;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.api.PageResponse;
import se.lernia.snowy.api.validation.ApiLimits;
import se.lernia.snowy.image.ImageContent;
import se.lernia.snowy.report.dto.*;

@RestController
@RequestMapping("/api/v1/reports")
public class ReportController {
    private final ReportService reports;

    public ReportController(ReportService reports) { this.reports = reports; }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ReportResponse> create(@Valid @RequestPart("report") CreateReportRequest report,
            @RequestPart("image") MultipartFile image, HttpServletRequest request)
            throws IOException, ServletException {
        var parts = request.getParts();
        if (parts.size() != 2 || parts.stream().filter(part -> part.getName().equals("report")).count() != 1
                || parts.stream().filter(part -> part.getName().equals("image")).count() != 1
                || request.getQueryString() != null) {
            throw invalidRequest(request);
        }
        try (var input = image.getInputStream()) {
            ReportResponse result = reports.create(report, input, image.getContentType());
            return ResponseEntity.created(URI.create("/api/v1/reports/" + result.id())).body(result);
        }
    }

    @GetMapping
    public PageResponse<ReportResponse> list(HttpServletRequest request) throws IOException {
        requireBodyless(request);
        requireQueries(request, Set.of("page", "size", "sort", "bbox", "surfaceType", "aiStatus",
                "minSnowDepthCm", "maxSnowDepthCm", "createdFrom", "createdTo", "userId"));
        int page = integer(request.getParameter("page"), 0);
        int size = integer(request.getParameter("size"), 20);
        String sort = request.getParameter("sort");
        var filters = ReportFilters.parse(request.getParameter("bbox"), request.getParameter("surfaceType"),
                request.getParameter("aiStatus"), request.getParameter("minSnowDepthCm"),
                request.getParameter("maxSnowDepthCm"), request.getParameter("createdFrom"),
                request.getParameter("createdTo"), request.getParameter("userId"));
        return reports.list(page, size, sort == null ? "createdAt,desc" : sort, filters);
    }

    @GetMapping("/{id}")
    public ReportResponse get(@PathVariable String id, HttpServletRequest request) throws IOException {
        requireBodyless(request);
        requireQueries(request, Set.of());
        return reports.get(id(id));
    }

    @PatchMapping(value = "/{id}", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ReportResponse update(@PathVariable String id, @Valid @RequestBody UpdateReportRequest body,
            HttpServletRequest request) {
        requireQueries(request, Set.of());
        return reports.update(id(id), body);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable String id, HttpServletRequest request) throws IOException {
        requireBodyless(request);
        requireQueries(request, Set.of("version"));
        reports.delete(id(id), version(request.getParameter("version")));
        return ResponseEntity.noContent().build();
    }

    @PutMapping(value = "/{id}/surface-confirmation", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ReportResponse confirm(@PathVariable String id, @Valid @RequestBody ConfirmSurfaceRequest body,
            HttpServletRequest request) {
        requireQueries(request, Set.of());
        return reports.confirm(id(id), body);
    }

    @PutMapping(value = "/{id}/image", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ReportResponse replaceImage(@PathVariable String id, @RequestPart("image") MultipartFile image,
            @RequestPart("version") String version, HttpServletRequest request) throws IOException, ServletException {
        if (request.getQueryString() != null) throw invalidRequest(request);
        // Servlet parameter maps also contain multipart text fields.
        requireQueries(request, Set.of("version"));
        var parts = request.getParts();
        if (parts.size() != 2 || parts.stream().filter(part -> part.getName().equals("image")).count() != 1
                || parts.stream().filter(part -> part.getName().equals("version")).count() != 1) {
            throw invalidRequest(request);
        }
        Long reportId = id(id);
        long expected = version(version);
        try (var input = image.getInputStream()) {
            return reports.replaceImage(reportId, expected, input, image.getContentType());
        }
    }

    private static long version(String value) {
        try {
            if (value == null || !value.matches("[0-9]+")) throw new NumberFormatException();
            long parsed = Long.parseLong(value);
            if (parsed > ApiLimits.MAX_SAFE_INTEGER) throw new NumberFormatException();
            return parsed;
        } catch (NumberFormatException exception) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST); }
    }

    @GetMapping("/{id}/analysis")
    public AnalysisResponse analysis(@PathVariable String id,
            HttpServletRequest request) throws IOException {
        requireBodyless(request);
        requireQueries(request, Set.of());
        return reports.analysis(id(id));
    }

    @PostMapping(value = "/{id}/analysis", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<AnalysisResponse> retryAnalysis(@PathVariable String id,
            @Valid @RequestBody RetryAnalysisRequest body, HttpServletRequest request) {
        requireQueries(request, Set.of());
        return ResponseEntity.accepted().body(reports.retryAnalysis(id(id), body));
    }

    @GetMapping("/{id}/image")
    public void image(@PathVariable String id, HttpServletRequest request, HttpServletResponse response)
            throws IOException {
        requireBodyless(request);
        requireQueries(request, Set.of());
        try (ImageContent content = reports.image(id(id))) {
            response.setContentType(content.mediaType());
            response.setContentLengthLong(content.contentLength());
            response.setHeader("Cache-Control", "private,no-store");
            content.stream().transferTo(response.getOutputStream());
        }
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

    private static HttpMessageNotReadableException invalidRequest(HttpServletRequest request) {
        return new HttpMessageNotReadableException("Invalid report request", new ServletServerHttpRequest(request));
    }
}
