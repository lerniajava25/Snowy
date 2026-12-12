package se.lernia.snowy.image;

import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import java.util.Locale;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.FileImageInputStream;

public final class ImageValidator {
    public static final long MAX_BYTES = 10_000_000;
    private final Path temporaryDirectory;
    private final Semaphore capacity;
    private final ImageStructureValidator structure = new ImageStructureValidator();

    public ImageValidator(Path temporaryDirectory, int maxConcurrent) {
        if (maxConcurrent < 1) throw new IllegalArgumentException("Image validation capacity must be positive");
        this.temporaryDirectory = PrivateImageDirectory.prepare(temporaryDirectory);
        this.capacity = new Semaphore(maxConcurrent);
        for (String format : new String[] {"JPEG", "PNG", "WebP"}) {
            var readers = ImageIO.getImageReadersByFormatName(format);
            if (!readers.hasNext()) throw new IllegalStateException("Required image decoder is unavailable");
            readers.next().dispose();
        }
    }

    public ValidatedImage validate(InputStream input, String declaredMediaType) {
        ImageFormat declared = ImageFormat.declared(declaredMediaType);
        if (input == null) throw invalid();
        if (!capacity.tryAcquire()) throw new ImageStorageException(ImageStorageException.Reason.UNAVAILABLE);
        Path temporary = null;
        boolean transferred = false;
        try {
            PrivateImageDirectory.check(temporaryDirectory);
            temporary = Files.createTempFile(temporaryDirectory, "image-", ".tmp");
            long length = copyInput(input, temporary);
            if (length == 0) throw invalid();
            ImageFormat detected;
            try { detected = structure.validate(temporary); }
            catch (EOFException exception) { throw invalid(); }
            if (detected != declared) throw invalid();
            decode(temporary, detected);
            ValidatedImage result = new ValidatedImage(temporary, detected, length, capacity::release);
            transferred = true;
            return result;
        } catch (IOException exception) {
            throw new ImageStorageException(ImageStorageException.Reason.FAILURE);
        } finally {
            if (!transferred) {
                try { if (temporary != null) Files.deleteIfExists(temporary); }
                catch (IOException exception) { throw new ImageStorageException(ImageStorageException.Reason.FAILURE); }
                finally { capacity.release(); }
            }
        }
    }

    private long copyInput(InputStream input, Path target) throws IOException {
        byte[] buffer = new byte[8192];
        long length = 0;
        try (OutputStream output = Files.newOutputStream(target, StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS)) {
            while (true) {
                int count = input.read(buffer, 0, (int) Math.min(buffer.length, MAX_BYTES + 1 - length));
                if (count < 0) return length;
                if (count == 0) {
                    int value = input.read();
                    if (value < 0) return length;
                    buffer[0] = (byte) value;
                    count = 1;
                }
                length += count;
                if (length > MAX_BYTES) throw new ImageValidationException(ImageValidationException.Reason.TOO_LARGE);
                output.write(buffer, 0, count);
            }
        }
    }

    private void decode(Path path, ImageFormat format) throws IOException {
        try (var input = new FileImageInputStream(path.toFile())) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw invalid();
            ImageReader reader = readers.next();
            AtomicBoolean corruption = new AtomicBoolean();
            reader.addIIOReadWarningListener((source, warning) -> {
                // Never log warning text. Metadata/color-profile warnings are not blanket-rejected.
                String text = warning.toLowerCase(Locale.ROOT);
                if (text.contains("truncat") || text.contains("premature") || text.contains("corrupt jpeg data")) {
                    corruption.set(true);
                }
            });
            try {
                if (!reader.getFormatName().equalsIgnoreCase(format.name())) throw invalid();
                // We retain original bytes, not decoded metadata. In particular, PNG text
                // chunks must not be inflated and accumulated just to validate the pixels.
                reader.setInput(input, false, true);
                int width = reader.getWidth(0), height = reader.getHeight(0);
                if (width < 1 || height < 1 || width > 10_000 || height > 10_000
                        || (long) width * height > 25_000_000) throw invalid();
                BufferedImage decoded = reader.read(0);
                if (decoded == null) throw invalid();
                try {
                    if (decoded.getWidth() != width || decoded.getHeight() != height || corruption.get()) throw invalid();
                } finally { decoded.flush(); }
            } catch (IOException | IllegalArgumentException | IndexOutOfBoundsException exception) {
                throw invalid();
            } finally { reader.dispose(); }
        }
    }

    private static ImageValidationException invalid() {
        return new ImageValidationException(ImageValidationException.Reason.INVALID);
    }
}
