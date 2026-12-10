package se.lernia.snowy.image;

import java.io.*;
import java.nio.file.*;
import java.util.Arrays;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;
import static org.assertj.core.api.Assertions.*;

class ImageValidatorTests {
    @TempDir Path root;
    ImageValidator validator;
    @BeforeEach void setup() { validator = new ImageValidator(root.resolve("temp"), 1); }

    @ParameterizedTest @ValueSource(strings = {"lossy.webp", "lossless.webp", "transparent.webp"})
    void webpReaderActuallyDecodesFixtures(String name) throws Exception {
        byte[] bytes = ImageTestFixtures.resource(name);
        assertThat(ImageIO.getImageReadersByFormatName("WebP").hasNext()).isTrue();
        try (var image = validator.validate(new ByteArrayInputStream(bytes), "image/webp")) {
            assertThat(Files.readAllBytes(image.path())).isEqualTo(bytes);
        }
        var decoded = ImageIO.read(new ByteArrayInputStream(bytes));
        assertThat(decoded).isNotNull();
        if (name.equals("transparent.webp")) {
            assertThat(decoded.getColorModel().hasAlpha()).isTrue();
            boolean transparent = false;
            for (int y = 0; y < decoded.getHeight(); y++) for (int x = 0; x < decoded.getWidth(); x++) {
                transparent |= (decoded.getRGB(x, y) >>> 24) < 255;
            }
            assertThat(transparent).isTrue();
        }
        decoded.flush();
    }

    @ParameterizedTest @ValueSource(ints = {10_000_000})
    void acceptsValidImagesAtExactByteBoundaries(int size) throws Exception {
        byte[] bytes = ImageTestFixtures.sizedPng(size);
        assertThat(bytes).hasSize(size);
        try (var image = validator.validate(new ByteArrayInputStream(bytes), "image/png")) {
            assertThat(image.contentLength()).isEqualTo(size);
            assertThat(Files.readAllBytes(image.path())).isEqualTo(bytes);
        }
    }

    @Test void rejectsFirstExcessByteWithoutReadingAnUnboundedStream() throws Exception {
        byte[] bytes = ImageTestFixtures.sizedPng(10_000_001);
        ByteArrayInputStream input = new ByteArrayInputStream(bytes);
        assertReason(input, "image/png", ImageValidationException.Reason.TOO_LARGE);
        assertThat(input.available()).isZero();
        var endless = new InputStream() {
            long count;
            @Override public int read() { count++; return 0; }
            @Override public int read(byte[] b, int offset, int length) {
                assertThat(count + length).isLessThanOrEqualTo(10_000_001);
                Arrays.fill(b, offset, offset + length, (byte) 0); count += length; return length;
            }
        };
        assertReason(endless, "image/png", ImageValidationException.Reason.TOO_LARGE);
        assertThat(endless.count).isEqualTo(10_000_001);
        assertEmpty();
        validAfterFailure();
    }

    @ParameterizedTest @NullSource @ValueSource(strings = {"image/gif"})
    void rejectsMissingOrUnsupportedMediaTypes(String type) throws Exception {
        assertReason(new ByteArrayInputStream(ImageTestFixtures.png(1, 1)), type, ImageValidationException.Reason.UNSUPPORTED);
        assertEmpty(); validAfterFailure();
    }

    @ParameterizedTest @ValueSource(strings = {"jpeg", "png"})
    void rejectsTruncationAtSeveralPositions(String format) throws Exception {
        byte[] bytes = ImageTestFixtures.image(format, 4, 4);
        for (int length : new int[] {0, 1, 8, bytes.length / 2, bytes.length - 1, bytes.length - 2}) {
            assertReason(new ByteArrayInputStream(Arrays.copyOf(bytes, length)), "image/" + format, ImageValidationException.Reason.INVALID);
            assertEmpty(); validAfterFailure();
        }
    }

    @ParameterizedTest @CsvSource({"0,1", "1,0", "2147483647,2147483647"})
    void rejectsDimensionsAndPixelCountBeforeDecoding(int width, int height) throws Exception {
        assertReason(new ByteArrayInputStream(ImageTestFixtures.headerDimensions(width, height)), "image/png", ImageValidationException.Reason.INVALID);
        assertEmpty(); validAfterFailure();
    }

    @ParameterizedTest @CsvSource({"10000,1", "1,10000", "5000,5000"})
    void acceptsIndependentDimensionAndPixelBoundaries(int width, int height) throws Exception {
        try (var image = validator.validate(new ByteArrayInputStream(ImageTestFixtures.png(width, height)), "image/png")) {
            assertThat(image.contentLength()).isPositive();
        }
    }

    @Test void capacityIsHeldUntilCloseAndRepeatedCloseDoesNotOverRelease() throws Exception {
        byte[] bytes = ImageTestFixtures.png(1, 1);
        var first = validator.validate(new ByteArrayInputStream(bytes), "image/png");
        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(bytes), "image/png"))
                .isInstanceOfSatisfying(ImageStorageException.class, e -> assertThat(e.reason()).isEqualTo(ImageStorageException.Reason.UNAVAILABLE));
        Path path = first.path(); first.close(); first.close();
        assertThat(path).doesNotExist();
        try (var second = validator.validate(new ByteArrayInputStream(bytes), "image/png")) {
            assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(bytes), "image/png")).isInstanceOf(ImageStorageException.class);
        }
        assertEmpty();
    }

    @Test void configurableCapacityAndInvalidCapacity() throws Exception {
        assertThatThrownBy(() -> new ImageValidator(root.resolve("bad"), 0)).isInstanceOf(IllegalArgumentException.class);
        var two = new ImageValidator(root.resolve("two"), 2);
        byte[] bytes = ImageTestFixtures.png(1, 1);
        try (var first = two.validate(new ByteArrayInputStream(bytes), "image/png");
             var second = two.validate(new ByteArrayInputStream(bytes), "image/png")) {
            assertThatThrownBy(() -> two.validate(new ByteArrayInputStream(bytes), "image/png")).isInstanceOf(ImageStorageException.class);
        }
    }

    @Test void inputOwnershipAndReadFailureCleanup() throws Exception {
        var failing = new InputStream() {
            boolean closed;
            @Override public int read() throws IOException { throw new IOException("sensitive-value"); }
            @Override public void close() { closed = true; }
        };
        assertThatThrownBy(() -> validator.validate(failing, "image/png")).isInstanceOf(ImageStorageException.class).hasMessageNotContaining("sensitive");
        assertThat(failing.closed).isFalse(); assertEmpty(); validAfterFailure();
        var input = new ByteArrayInputStream(ImageTestFixtures.png(1, 1)) {
            boolean closed;
            @Override public int available() { return 0; }
            @Override public void close() { closed = true; }
        };
        try (var image = validator.validate(input, "image/png")) { assertThat(image.contentLength()).isPositive(); }
        assertThat(input.closed).isFalse();
    }

    private void assertReason(InputStream input, String type, ImageValidationException.Reason reason) {
        assertThatThrownBy(() -> validator.validate(input, type)).isInstanceOfSatisfying(ImageValidationException.class,
                e -> assertThat(e.reason()).isEqualTo(reason));
    }

    @Test void temporaryStorageFailureDoesNotLeakCapacity() throws Exception {
        Files.delete(root.resolve("temp"));
        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(new byte[] {1}), "image/png"))
                .isInstanceOf(ImageStorageException.class);
        Files.createDirectory(root.resolve("temp")); validAfterFailure();
    }
    private void validAfterFailure() throws Exception {
        try (var image = validator.validate(new ByteArrayInputStream(ImageTestFixtures.png(1, 1)), "image/png")) { }
    }
    private void assertEmpty() throws IOException {
        try (var files = Files.list(root.resolve("temp"))) { assertThat(files.toList()).isEmpty(); }
    }
}
