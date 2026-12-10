package se.lernia.snowy.api;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.assertj.core.api.Assertions.*;

class PageResponseTests {
    @Test void supportsEmptyAndBeyondLastPages() {
        assertThat(PageResponse.of(List.of(), 0, 20, 0)).isEqualTo(new PageResponse<>(List.of(), 0, 20, 0, 0));
        assertThat(PageResponse.of(List.of(), 10, 20, 21).totalPages()).isEqualTo(2);
    }

    @Test void calculatesUsingIntegerArithmeticAndRejectsUnsupportedPageCount() {
        assertThat(PageResponse.of(List.of(), 0, 1, Integer.MAX_VALUE).totalPages()).isEqualTo(Integer.MAX_VALUE);
        assertThatThrownBy(() -> PageResponse.of(List.of(), 0, 1, (long) Integer.MAX_VALUE + 1))
                .isInstanceOfSatisfying(ResponseStatusException.class, error -> assertThat(error.getStatusCode().value()).isEqualTo(400));
    }

    @Test void rejectsInvalidResponseMetadata() {
        assertThatIllegalStateException().isThrownBy(() -> PageResponse.of(List.of(), -1, 20, 0));
        assertThatIllegalStateException().isThrownBy(() -> PageResponse.of(List.of(), 0, 0, 0));
        assertThatIllegalStateException().isThrownBy(() -> PageResponse.of(List.of(), 0, 101, 0));
        assertThatIllegalStateException().isThrownBy(() -> PageResponse.of(List.of(), 0, 20, -1));
        assertThatIllegalStateException().isThrownBy(() -> PageResponse.of(List.of(), 0, 20, 9007199254740992L));
        assertThatIllegalStateException().isThrownBy(() -> new PageResponse<>(List.of(), 0, 20, 21, 1));
    }
}
