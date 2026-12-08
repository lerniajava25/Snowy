package se.lernia.snowy.ai;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.util.MimeTypeUtils;
import se.lernia.snowy.report.SurfaceType;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ImageAnalysisServiceTests {

    private final ByteArrayResource image = new ByteArrayResource(new byte[] {1, 2, 3});

    @Test
    void attachesImageAndMapsStructuredResponseToSurfaceType() {
        ChatModel model = prompt -> {
            assertThat(prompt.getUserMessage().getMedia()).singleElement().satisfies(media -> {
                assertThat(media.getMimeType()).isEqualTo(MimeTypeUtils.IMAGE_PNG);
                assertThat(media.getDataAsByteArray()).isEqualTo(image.getByteArray());
            });
            return response("""
                    {"aiSurfaceType":"SLUSH","aiAnalysis":"Snöslask syns i körbanan."}
                    """);
        };
        ImageAnalysisService service = new ImageAnalysisService(ChatClient.builder(model));

        ImageAnalysisResult result = service.analyze(image, MimeTypeUtils.IMAGE_PNG);

        assertThat(result).isEqualTo(new ImageAnalysisResult(SurfaceType.SLUSH, "Snöslask syns i körbanan."));
    }

    @Test
    void rejectsResponseWithoutClassification() {
        ChatModel model = prompt -> response("""
                {"aiAnalysis":"Bilden är mörk."}
                """);
        ImageAnalysisService service = new ImageAnalysisService(ChatClient.builder(model));

        assertThatThrownBy(() -> service.analyze(image, MimeTypeUtils.IMAGE_PNG))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("Image analysis returned no surface classification");
    }

    private static ChatResponse response(String json) {
        return new ChatResponse(List.of(new Generation(new AssistantMessage(json))));
    }
}
