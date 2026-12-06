package se.lernia.snowy.api;

import java.util.List;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import static se.lernia.snowy.api.validation.ApiLimits.*;

public record PageResponse<T>(List<T> items, int page, int size, long totalElements, int totalPages) {
    public PageResponse {
        requireResponse(items != null && page >= 0 && size >= 1 && size <= 100
                && totalElements >= 0 && totalElements <= MAX_SAFE_INTEGER && totalPages >= 0);
        long count = totalElements / size + (totalElements % size == 0 ? 0 : 1);
        if (count > Integer.MAX_VALUE) {
            // The approved contract classifies an unsupported page count as a client range error.
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        requireResponse(totalPages == count && items.size() <= size);
        items = List.copyOf(items);
    }

    public static <T> PageResponse<T> of(List<T> items, int page, int size, long totalElements) {
        requireResponse(size >= 1 && size <= 100 && totalElements >= 0 && totalElements <= MAX_SAFE_INTEGER);
        long count = totalElements / size + (totalElements % size == 0 ? 0 : 1);
        if (count > Integer.MAX_VALUE) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return new PageResponse<>(items, page, size, totalElements, (int) count);
    }
}
