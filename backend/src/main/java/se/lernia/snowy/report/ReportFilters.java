package se.lernia.snowy.report;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.api.validation.ApiLimits;

public record ReportFilters(Bounds bbox, SurfaceType surfaceType, AiStatus aiStatus,
        BigDecimal minSnowDepthCm, BigDecimal maxSnowDepthCm, Instant createdFrom,
        Instant createdTo, Long userId) {

    public ReportFilters {
        require(validDepth(minSnowDepthCm) && validDepth(maxSnowDepthCm));
        require(minSnowDepthCm == null || maxSnowDepthCm == null || minSnowDepthCm.compareTo(maxSnowDepthCm) <= 0);
        require(createdFrom == null || createdTo == null || !createdFrom.isAfter(createdTo));
        require(userId == null || ApiLimits.validId(userId));
    }

    public static ReportFilters parse(String bbox, String surfaceType, String aiStatus, String min,
            String max, String from, String to, String author) {
        try {
            if (author != null) require(author.matches("[0-9]+"));
            return new ReportFilters(bbox == null ? null : Bounds.parse(bbox),
                    surfaceType == null ? null : SurfaceType.valueOf(surfaceType),
                    aiStatus == null ? null : AiStatus.valueOf(aiStatus),
                    min == null ? null : new BigDecimal(min), max == null ? null : new BigDecimal(max),
                    from == null ? null : Instant.parse(from), to == null ? null : Instant.parse(to),
                    author == null ? null : Long.valueOf(author));
        } catch (IllegalArgumentException | DateTimeParseException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
    }

    private static boolean validDepth(BigDecimal value) {
        return value == null || (value.signum() >= 0 && value.compareTo(new BigDecimal("9999.99")) <= 0
                && value.scale() <= 2);
    }

    private static void require(boolean valid) {
        if (!valid) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }

    public record Bounds(BigDecimal west, BigDecimal south, BigDecimal east, BigDecimal north) {
        public Bounds {
            require(west.abs().compareTo(BigDecimal.valueOf(180)) <= 0
                    && east.abs().compareTo(BigDecimal.valueOf(180)) <= 0
                    && south.abs().compareTo(BigDecimal.valueOf(90)) <= 0
                    && north.abs().compareTo(BigDecimal.valueOf(90)) <= 0);
            require(west.compareTo(east) <= 0 && south.compareTo(north) <= 0);
        }

        private static Bounds parse(String value) {
            String[] parts = value.split(",", -1);
            require(parts.length == 4);
            return new Bounds(new BigDecimal(parts[0]), new BigDecimal(parts[1]),
                    new BigDecimal(parts[2]), new BigDecimal(parts[3]));
        }
    }
}
