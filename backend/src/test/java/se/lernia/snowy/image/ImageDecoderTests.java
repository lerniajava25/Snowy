package se.lernia.snowy.image;

import java.nio.*;
import javax.imageio.stream.FileImageInputStream;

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

class ImageDecoderTests {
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

    @Test void recognizesUnsupportedFormatsWithoutDecoding() throws Exception {
        byte[] bytes = ImageTestFixtures.image("gif", 2, 2);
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

    @Test void rejectsValidAnimatedWebpRatherThanDecodingOnlyItsFirstFrame() throws Exception {
        byte[] still = ImageTestFixtures.resource("lossy.webp");
        var frames = new ByteArrayOutputStream();
        byte[] vp8x = new byte[10]; vp8x[0] = 2;
        var decoded = ImageIO.read(new ByteArrayInputStream(still));
        int width = decoded.getWidth(), height = decoded.getHeight(); decoded.flush();
        little24(vp8x, 4, width - 1); little24(vp8x, 7, height - 1);
        frames.write(ImageTestFixtures.webpChunk("VP8X", vp8x));
        frames.write(ImageTestFixtures.webpChunk("ANIM", new byte[6]));
        byte[] frameHeader = new byte[16];
        little24(frameHeader, 6, width - 1); little24(frameHeader, 9, height - 1);
        little24(frameHeader, 12, 100); frameHeader[15] = 2;
        var frame = new ByteArrayOutputStream(); frame.write(frameHeader); frame.write(still, 12, still.length - 12);
        frames.write(ImageTestFixtures.webpChunk("ANMF", frame.toByteArray()));
        var animation = new ByteArrayOutputStream(); animation.write(new byte[] {'R','I','F','F'});
        animation.write(ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(frames.size() + 4).array());
        animation.write(new byte[] {'W','E','B','P'}); animation.write(frames.toByteArray());
        byte[] bytes = animation.toByteArray();
        // Establish that the fixture itself can be decoded, independently of our animation policy.
        var firstFrame = ImageIO.read(new ByteArrayInputStream(bytes));
        assertThat(firstFrame).isNotNull(); firstFrame.flush();
        assertInvalid(bytes, "image/webp");
    }

    @Test void rejectsApngEvenWhenStandardPngReaderAcceptsDefaultImage() throws Exception {
        byte[] control = ByteBuffer.allocate(26).putInt(0).putInt(1).putInt(1)
                .putInt(0).putInt(0).putShort((short) 1).putShort((short) 1).put((byte) 0).put((byte) 0).array();
        byte[] bytes = ImageTestFixtures.insertPngChunk(ImageTestFixtures.png(1, 1), "fcTL", control);
        bytes = ImageTestFixtures.insertPngChunk(bytes, "acTL", ByteBuffer.allocate(8).putInt(1).putInt(0).array());
        var decoded = ImageIO.read(new ByteArrayInputStream(bytes)); assertThat(decoded).isNotNull(); decoded.flush();
        assertInvalid(bytes, "image/png");
    }

    @Test void preservesTwelveMonkeysExpansionProtection() throws Exception {
        byte[] bytes = ImageTestFixtures.resource("lossless.webp");
        int offset = 12;
        boolean found = false;
        while (offset + 8 < bytes.length) {
            int size = ByteBuffer.wrap(bytes, offset + 4, 4).order(ByteOrder.LITTLE_ENDIAN).getInt();
            if (bytes[offset] == 'V' && bytes[offset + 1] == 'P' && bytes[offset + 2] == '8' && bytes[offset + 3] == 'L') {
                int dimensionBits = 4999 | (4999 << 14) | (1 << 28);
                ByteBuffer.wrap(bytes, offset + 9, 4).order(ByteOrder.LITTLE_ENDIAN).putInt(dimensionBits);
                found = true; break;
            }
            offset += 8 + size + (size & 1);
        }
        assertThat(found).isTrue();
        Path file = root.resolve("expansion.webp"); Files.write(file, bytes);
        try (var input = new FileImageInputStream(file.toFile())) {
            var reader = ImageIO.getImageReaders(input).next();
            try {
                reader.setInput(input);
                assertThat(reader.getWidth(0)).isEqualTo(5000);
                assertThat(reader.getHeight(0)).isEqualTo(5000);
                assertThatThrownBy(() -> reader.read(0)).isInstanceOf(IOException.class).hasMessageContaining("expansion ratio");
            } finally { reader.dispose(); }
        }
        assertInvalid(bytes, "image/webp");
    }

    @Test void rejectsTruncatedWebpAndInconsistentRiffLengths() throws Exception {
        byte[] bytes = ImageTestFixtures.resource("lossy.webp");
        for (int length : new int[] {12, bytes.length / 2, bytes.length - 1}) {
            assertInvalid(Arrays.copyOf(bytes, length), "image/webp");
        }
        bytes[4] ^= 1; assertInvalid(bytes, "image/webp");
    }



    @Test void rejectsJpegDecoderRecoveryWarningEvenWithIntactContainerBoundaries() throws Exception {
        byte[] jpeg = ImageTestFixtures.image("jpeg", 4, 4);
        byte[] corrupt = new byte[jpeg.length + 20];
        System.arraycopy(jpeg, 0, corrupt, 0, jpeg.length - 2);
        System.arraycopy(jpeg, jpeg.length - 2, corrupt, corrupt.length - 2, 2);
        Path file = root.resolve("recovered.jpg"); Files.write(file, corrupt);
        java.util.concurrent.atomic.AtomicBoolean warned = new java.util.concurrent.atomic.AtomicBoolean();
        try (var input = new FileImageInputStream(file.toFile())) {
            var reader = ImageIO.getImageReaders(input).next();
            try {
                reader.addIIOReadWarningListener((source, warning) -> warned.set(true));
                reader.setInput(input); var recovered = reader.read(0); recovered.flush();
            } finally { reader.dispose(); }
        }
        assertThat(warned).isTrue();
        assertInvalid(corrupt, "image/jpeg");
    }

    private static void little24(byte[] bytes, int offset, int value) {
        bytes[offset] = (byte) value; bytes[offset + 1] = (byte) (value >>> 8); bytes[offset + 2] = (byte) (value >>> 16);
    }
}
