package se.lernia.snowy.image;

import java.io.*;
import java.nio.*;
import java.nio.file.*;
import java.util.Arrays;
import javax.imageio.ImageIO;
import javax.imageio.stream.FileImageInputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.assertj.core.api.Assertions.*;

class ImageStructureValidatorTests {
    @TempDir Path root;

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

    @Test void permitsHarmlessPrivateMetadataAndRejectsJpegWithoutEndMarker() throws Exception {
        byte[] png = ImageTestFixtures.insertPngChunk(ImageTestFixtures.png(1, 1), "snOw", new byte[] {1,2,3});
        var validator = new ImageValidator(root.resolve("temp"), 1);
        try (var image = validator.validate(new ByteArrayInputStream(png), "image/png")) {
            assertThat(Files.readAllBytes(image.path())).isEqualTo(png);
        }
        byte[] jpeg = ImageTestFixtures.image("jpeg", 1, 1);
        assertInvalid(Arrays.copyOf(jpeg, jpeg.length - 2), "image/jpeg");
    }

    private void assertInvalid(byte[] bytes, String type) {
        var validator = new ImageValidator(root.resolve("temp"), 1);
        assertThatThrownBy(() -> validator.validate(new ByteArrayInputStream(bytes), type))
                .isInstanceOfSatisfying(ImageValidationException.class,
                        exception -> assertThat(exception.reason()).isEqualTo(ImageValidationException.Reason.INVALID));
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
