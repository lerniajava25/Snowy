package se.lernia.snowy.image;

import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.Stream;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class ImageCompatibilityTests {
    @TempDir Path root;

    @Test void compressedPngMetadataDoesNotAccumulateInBoundedHeap() throws Exception {
        String testClasses = Path.of(ImageMetadataProbe.class.getProtectionDomain().getCodeSource().getLocation().toURI()).toString();
        String classes = Path.of(ImageValidator.class.getProtectionDomain().getCodeSource().getLocation().toURI()).toString();
        String dependencies = System.getProperty("surefire.test.class.path", System.getProperty("java.class.path"));
        String classpath = String.join(File.pathSeparator, Stream.concat(Stream.of(testClasses, classes),
                Arrays.stream(dependencies.split(java.util.regex.Pattern.quote(File.pathSeparator)))
                        .filter(path -> path.contains("twelvemonkeys"))).distinct().toList());
        Path log = root.resolve("metadata-probe.log");
        Process process = new ProcessBuilder(Path.of(System.getProperty("java.home"), "bin", "java").toString(),
                "-Xmx64m", "-Djava.awt.headless=true", "-cp", classpath,
                ImageMetadataProbe.class.getName(), root.toString()).redirectErrorStream(true).redirectOutput(log.toFile()).start();
        try {
            assertThat(process.waitFor(30, TimeUnit.SECONDS)).as("Bounded-heap probe finished").isTrue();
            assertThat(process.exitValue()).withFailMessage(Files.readString(log)).isZero();
            assertThat(Files.readString(log)).contains("PNG_METADATA_PROBE_OK");
        } finally { if (process.isAlive()) { process.destroyForcibly(); process.waitFor(5, TimeUnit.SECONDS); } }
    }

    @Test void distinguishesUnknownCriticalAndAncillaryChunks() throws Exception {
        byte[] base = ImageTestFixtures.png(1, 1);
        assertInvalid(ImageTestFixtures.insertPngChunk(base, "ABCD", new byte[] {1}), "image/png");
        byte[] ancillary = ImageTestFixtures.insertPngChunk(base, "abCd", new byte[] {1});
        assertPreserved(ancillary, "image/png");
    }

    @ParameterizedTest @ValueSource(strings = {"gif", "bmp", "tiff", "wbmp"})
    void recognizesUnsupportedFormatsWithoutDecoding(String format) throws Exception {
        byte[] bytes = format.equals("wbmp") ? new byte[] {0,0,1,1,(byte) 128} : ImageTestFixtures.image(format, 2, 2);
        var validator = new ImageValidator(root.resolve("staging"), 1);
        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(bytes), "image/png"))
                .isInstanceOfSatisfying(ImageValidationException.class, e -> assertThat(e.reason()).isEqualTo(ImageValidationException.Reason.UNSUPPORTED));
    }

    @Test void randomCorruptAndMismatchedSupportedImagesRemainInvalid() throws Exception {
        assertInvalid(new byte[] {51,23,19,17,91,37}, "image/png");
        assertInvalid(new byte[] {(byte) 255,(byte) 216,0,0}, "image/jpeg");
        byte[] png = ImageTestFixtures.png(2, 2);
        assertInvalid(png, "image/jpeg");
        png[29] ^= 1; assertInvalid(png, "image/png");
    }

    @ParameterizedTest @ValueSource(booleans = {false, true})
    void acceptsBaselineAndProgressiveJpegWithExifAndIcc(boolean progressive) throws Exception {
        byte[] jpeg = ImageTestFixtures.jpegWithMetadata(progressive);
        int scans = 0;
        for (int i = 0; i < jpeg.length - 1; i++) if ((jpeg[i] & 255) == 255 && (jpeg[i + 1] & 255) == 218) scans++;
        assertThat(scans).isGreaterThanOrEqualTo(progressive ? 2 : 1);
        assertPreserved(jpeg, "image/jpeg");
        assertInvalid(Arrays.copyOf(jpeg, jpeg.length - 2), "image/jpeg");
        byte[] trailing = Arrays.copyOf(jpeg, jpeg.length + 3);
        assertInvalid(trailing, "image/jpeg"); // No speculative Ultra HDR/trailing-byte bypass.
    }

    @Test void webpStillReadsRequiredIccProfileAndPreservesTransparency() throws Exception {
        byte[] webp = ImageTestFixtures.profiledTransparentWebp();
        assertPreserved(webp, "image/webp");
        try (var input = ImageIO.createImageInputStream(new ByteArrayInputStream(webp))) {
            var reader = ImageIO.getImageReaders(input).next();
            try {
                reader.setInput(input, false, true);
                assertThat(reader.getWidth(0)).isPositive();
                var decoded = reader.read(0);
                try {
                    assertThat(decoded.getColorModel().hasAlpha()).isTrue();
                    boolean transparent = false;
                    for (int y = 0; y < decoded.getHeight(); y++) for (int x = 0; x < decoded.getWidth(); x++) {
                        transparent |= (decoded.getRGB(x, y) >>> 24) < 255;
                    }
                    assertThat(transparent).isTrue();
                } finally { decoded.flush(); }
            } finally { reader.dispose(); }
        }
    }

    @ParameterizedTest @ValueSource(booleans = {false, true})
    void pngTransparencyAndOrdinaryIccRemainCompatible(boolean indexed) throws Exception {
        var image = indexed ? new java.awt.image.BufferedImage(2, 1, java.awt.image.BufferedImage.TYPE_BYTE_INDEXED,
                new java.awt.image.IndexColorModel(8, 2, new byte[] {0,(byte) 255}, new byte[2], new byte[2], new byte[] {0,(byte) 255}))
                : new java.awt.image.BufferedImage(2, 1, java.awt.image.BufferedImage.TYPE_INT_ARGB);
        image.setRGB(0, 0, 0); image.setRGB(1, 0, 0xffff0000);
        byte[] png;
        try (var bytes = new ByteArrayOutputStream()) { ImageIO.write(image, "png", bytes); png = bytes.toByteArray(); }
        finally { image.flush(); }
        var profile = new ByteArrayOutputStream(); profile.write(new byte[] {'s','R','G','B',0,0});
        try (var deflater = new java.util.zip.DeflaterOutputStream(profile)) {
            deflater.write(java.awt.color.ICC_Profile.getInstance(java.awt.color.ColorSpace.CS_sRGB).getData());
        }
        png = ImageTestFixtures.insertPngChunk(png, "iCCP", profile.toByteArray());
        assertPreserved(png, "image/png");
        try (var input = ImageIO.createImageInputStream(new ByteArrayInputStream(png))) {
            var reader = ImageIO.getImageReaders(input).next();
            try {
                reader.setInput(input, false, true);
                var decoded = reader.read(0);
                try { assertThat(decoded.getRGB(0, 0) >>> 24).isZero(); assertThat(decoded.getRGB(1, 0)).isEqualTo(0xffff0000); }
                finally { decoded.flush(); }
            } finally { reader.dispose(); }
        }
    }

    @ParameterizedTest @CsvSource({"10001,1", "1,10001", "5001,5000"})
    void dimensionRejectionNeverCallsFullDecoder(int width, int height) throws Exception {
        byte[] png = ImageTestFixtures.png(1, 1);
        var validator = new ImageValidator(root.resolve("staging"), 1);
        var reader = mock(ImageReader.class);
        when(reader.getFormatName()).thenReturn("png");
        when(reader.getWidth(0)).thenReturn(width); when(reader.getHeight(0)).thenReturn(height);
        try (var imageIO = mockStatic(ImageIO.class, CALLS_REAL_METHODS)) {
            imageIO.when(() -> ImageIO.getImageReaders(any(ImageInputStream.class))).thenReturn(List.of(reader).iterator());
            assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(png), "image/png"))
                    .isInstanceOfSatisfying(ImageValidationException.class, e -> assertThat(e.reason()).isEqualTo(ImageValidationException.Reason.INVALID));
            verify(reader, never()).read(anyInt()); verify(reader).dispose();
        }
        assertPreserved(png, "image/png");
    }

    @Test void concurrentCapacityIsReleasedAfterFailedValidation() throws Exception {
        var validator = new ImageValidator(root.resolve("staging"), 1);
        CountDownLatch reading = new CountDownLatch(1), release = new CountDownLatch(1);
        InputStream input = new InputStream() {
            @Override public int read() throws IOException {
                reading.countDown();
                try { if (!release.await(10, TimeUnit.SECONDS)) throw new IOException("Test synchronization timed out"); }
                catch (InterruptedException exception) { Thread.currentThread().interrupt(); throw new IOException("Interrupted"); }
                return -1; // Empty image causes validation failure after the competing request.
            }
        };
        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(() -> {
                assertThatThrownBy(() -> validator.validate(input, "image/png")).isInstanceOf(ImageValidationException.class);
            });
            try {
                assertThat(reading.await(5, TimeUnit.SECONDS)).isTrue();
                var second = executor.submit(() -> {
                    assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(new byte[] {1}), "image/png"))
                            .isInstanceOfSatisfying(ImageStorageException.class, e -> assertThat(e.reason()).isEqualTo(ImageStorageException.Reason.UNAVAILABLE));
                });
                second.get(5, TimeUnit.SECONDS);
            } finally { release.countDown(); }
            first.get(5, TimeUnit.SECONDS);
        }
        try (var image = validator.validate(new ByteArrayInputStream(ImageTestFixtures.png(1, 1)), "image/png")) { }
        try (var files = Files.list(root.resolve("staging"))) { assertThat(files.toList()).isEmpty(); }
    }

    private void assertPreserved(byte[] bytes, String type) throws Exception {
        var validator = new ImageValidator(root.resolve("staging"), 1);
        try (var image = validator.validate(new ByteArrayInputStream(bytes), type)) {
            assertThat(Files.readAllBytes(image.path())).isEqualTo(bytes);
        }
    }
    private void assertInvalid(byte[] bytes, String type) {
        var validator = new ImageValidator(root.resolve("staging"), 1);
        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(bytes), type))
                .isInstanceOfSatisfying(ImageValidationException.class, e -> assertThat(e.reason()).isEqualTo(ImageValidationException.Reason.INVALID));
    }
}
