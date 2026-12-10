package se.lernia.snowy.report;

import java.io.IOException;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.http.server.ServletServerHttpRequest;

/** Shared strict multipart envelope for report creation and measurement completion. */
public final class ReportUpload {
    private ReportUpload() {}

    public static void validate(HttpServletRequest request) throws IOException, ServletException {
        var parts = request.getParts();
        if (parts.size() != 2 || parts.stream().filter(part -> part.getName().equals("report")).count() != 1
                || parts.stream().filter(part -> part.getName().equals("image")).count() != 1
                || request.getQueryString() != null) {
            throw new HttpMessageNotReadableException("Invalid report upload", new ServletServerHttpRequest(request));
        }
    }
}
