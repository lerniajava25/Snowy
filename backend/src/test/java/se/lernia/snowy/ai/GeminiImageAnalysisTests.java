package se.lernia.snowy.ai;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.ai.model.chat.client.autoconfigure.ChatClientAutoConfiguration;
import org.springframework.ai.model.google.genai.autoconfigure.chat.GoogleGenAiChatAutoConfiguration;
import org.springframework.ai.model.tool.autoconfigure.ToolCallingAutoConfiguration;
import org.springframework.ai.retry.autoconfigure.SpringAiRetryAutoConfiguration;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.ImportAutoConfiguration;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.FileSystemResource;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.junit.jupiter.SpringJUnitConfig;
import org.springframework.util.MimeTypeUtils;

import static org.assertj.core.api.Assertions.assertThat;

@EnabledIfEnvironmentVariable(named = "SNOWY_TEST_IMAGE", matches = ".+")
@ActiveProfiles("gemini")
@SpringJUnitConfig(classes = GeminiImageAnalysisTests.GeminiConfiguration.class,
        initializers = ConfigDataApplicationContextInitializer.class)
class GeminiImageAnalysisTests {

    @Autowired
    private ImageAnalysisService service;

    @Test
    void analyzesLocalImage() throws IOException {
        Path image = Path.of(System.getenv("SNOWY_TEST_IMAGE"));
        assertThat(image).isRegularFile();
        String contentType = Files.probeContentType(image);
        assertThat(contentType).isIn("image/jpeg", "image/png", "image/webp");

        ImageAnalysisResult result = service.analyze(new FileSystemResource(image),
                MimeTypeUtils.parseMimeType(contentType));

        assertThat(result.aiSurfaceType()).isNotNull();
        System.out.println(result);
    }

    @TestConfiguration(proxyBeanMethods = false)
    @Import(ImageAnalysisService.class)
    @ImportAutoConfiguration({GoogleGenAiChatAutoConfiguration.class, ChatClientAutoConfiguration.class,
            ToolCallingAutoConfiguration.class, SpringAiRetryAutoConfiguration.class})
    static class GeminiConfiguration {
    }
}
