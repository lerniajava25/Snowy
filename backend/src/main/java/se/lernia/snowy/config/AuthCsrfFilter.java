package se.lernia.snowy.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.net.URI;
import java.util.Collections;
import java.util.List;

// Cookie operations only. Never infer trust from Host or forwarding headers.
final class AuthCsrfFilter extends OncePerRequestFilter {
    static final String HEADER = "X-Snowy-CSRF";
    private final String origin;
    private final AccessDeniedHandler denied;

    AuthCsrfFilter(String origin, AccessDeniedHandler denied) {
        URI uri = URI.create(origin);
        if (!List.of("http", "https").contains(uri.getScheme()) || uri.getHost() == null
                || uri.getUserInfo() != null || !uri.getRawPath().isEmpty()
                || uri.getQuery() != null || uri.getFragment() != null) {
            throw new IllegalArgumentException("Expected a single frontend origin");
        }
        this.origin = origin;
        this.denied = denied;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        if ("POST".equals(request.getMethod())
                && (!Collections.list(request.getHeaders(HttpHeaders.ORIGIN)).equals(List.of(origin))
                || !Collections.list(request.getHeaders(HEADER)).equals(List.of("1")))) {
            denied.handle(request, response, new AccessDeniedException("Invalid session request"));
            return;
        }
        chain.doFilter(request, response);
    }
}
