package se.lernia.snowy.api.error;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import org.slf4j.LoggerFactory;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.*;
import se.lernia.snowy.image.*;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest
@ContextConfiguration(classes = ImageErrorHandlingTests.Probe.class)
@Import({ApiExceptionHandler.class, ApiProblemFactory.class})
class ImageErrorHandlingTests {
    @Autowired MockMvc mvc;

    @ParameterizedTest @CsvSource({"INVALID,400,INVALID_IMAGE", "TOO_LARGE,413,IMAGE_TOO_LARGE", "UNSUPPORTED,415,UNSUPPORTED_MEDIA_TYPE", "MISSING,500,INTERNAL_ERROR", "FAILURE,500,INTERNAL_ERROR", "UNAVAILABLE,503,SERVICE_UNAVAILABLE"})
    void mapsOnlyApprovedCodesAndDoesNotLeakDetails(String reason, int status, String code) throws Exception {
        String body = mvc.perform(get("/image-probe").param("reason", reason).param("secret", "sensitive-key"))
                .andExpect(status().is(status)).andExpect(content().contentTypeCompatibleWith("application/problem+json"))
                .andExpect(jsonPath("$.type").value("about:blank"))
                .andExpect(jsonPath("$.status").value(status)).andExpect(jsonPath("$.code").value(code))
                .andExpect(jsonPath("$.instance").value("/image-probe"))
                .andExpect(jsonPath("$.errors").doesNotExist()).andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContain("sensitive", "Exception", "storage", "C:\\");
    }

    @Test void logsSafeMetadataWithoutRawCauseOrSensitiveRequest() throws Exception {
        Logger logger = (Logger) LoggerFactory.getLogger(ApiExceptionHandler.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>(); appender.start(); logger.addAppender(appender);
        try {
            mvc.perform(get("/image-probe").param("reason", "FAILURE").param("secret", "credential-secret"))
                    .andExpect(status().isInternalServerError()).andExpect(jsonPath("$.code").value("INTERNAL_ERROR"));
            assertThat(appender.list).hasSize(1);
            assertThat(appender.list.getFirst().getFormattedMessage()).contains("ImageStorageException", "location=")
                    .doesNotContain("credential-secret", "secret-path", "private-key", "provider-secret");
            assertThat(appender.list.getFirst().getThrowableProxy()).isNull();
        } finally { logger.detachAppender(appender); appender.stop(); }
    }

    @RestController static class Probe {
        @GetMapping("/image-probe") void fail(@RequestParam String reason) {
            if (reason.equals("INVALID") || reason.equals("TOO_LARGE") || reason.equals("UNSUPPORTED")) {
                throw new ImageValidationException(ImageValidationException.Reason.valueOf(reason));
            }
            var failure = new ImageStorageException(ImageStorageException.Reason.valueOf(reason));
            failure.initCause(new java.io.IOException("secret-path private-key provider-secret"));
            throw failure;
        }
    }
}
