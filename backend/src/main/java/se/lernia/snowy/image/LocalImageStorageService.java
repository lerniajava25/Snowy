package se.lernia.snowy.image;

import java.io.*;
import java.nio.channels.Channels;
import java.nio.file.*;
import java.util.Set;
import java.util.function.Function;

public final class LocalImageStorageService implements ImageStorageService {
    private final Path directory;
    private final Function<ImageFormat, String> keys;

    public LocalImageStorageService(Path directory) { this(directory, ImageKey::create); }

    // Package-private seam for deterministic collision tests, not caller-selected production keys.
    LocalImageStorageService(Path directory, Function<ImageFormat, String> keys) {
        this.directory = PrivateImageDirectory.prepare(directory);
        this.keys = keys;
    }

    @Override public StoredImage store(ValidatedImage image) {
        PrivateImageDirectory.check(directory);
        Path source = image.path();
        String key = keys.apply(image.format());
        if (ImageKey.format(key) != image.format()) throw failure();
        Path target = directory.resolve(key);
        boolean created = false, complete = false;
        try {
            OutputStream output = Files.newOutputStream(target, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE,
                    LinkOption.NOFOLLOW_LINKS);
            created = true;
            try (output; InputStream input = Files.newInputStream(source, LinkOption.NOFOLLOW_LINKS)) {
                if (input.transferTo(output) != image.contentLength()) throw failure();
            }
            long size = Files.size(target);
            if (size != image.contentLength()) throw failure();
            complete = true;
            return new StoredImage(key, image.mediaType(), size);
        } catch (IOException | SecurityException exception) { throw failure(); }
        finally {
            if (created && !complete) {
                try { Files.deleteIfExists(target); }
                catch (IOException exception) { throw failure(); }
            }
        }
    }

    @Override public ImageContent open(String key) {
        ImageFormat format = ImageKey.format(key);
        PrivateImageDirectory.check(directory);
        Path path = directory.resolve(key);
        try {
            if (!Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)) {
                if (Files.notExists(path, LinkOption.NOFOLLOW_LINKS)) {
                    throw new ImageStorageException(ImageStorageException.Reason.MISSING);
                }
                throw failure();
            }
            var channel = Files.newByteChannel(path, Set.of(StandardOpenOption.READ, LinkOption.NOFOLLOW_LINKS));
            boolean transferred = false;
            try {
                long length = channel.size();
                if (length < 1 || length > ImageValidator.MAX_BYTES) throw failure();
                ImageContent content = new ImageContent(Channels.newInputStream(channel), format.mediaType(), length);
                transferred = true;
                return content;
            } finally { if (!transferred) channel.close(); }
        } catch (NoSuchFileException exception) {
            throw new ImageStorageException(ImageStorageException.Reason.MISSING);
        } catch (IOException | SecurityException exception) { throw failure(); }
    }

    @Override public void delete(String key) {
        ImageKey.format(key);
        PrivateImageDirectory.check(directory);
        Path path = directory.resolve(key);
        if (Files.isSymbolicLink(path) || Files.isDirectory(path, LinkOption.NOFOLLOW_LINKS)) throw failure();
        try { Files.deleteIfExists(path); }
        catch (IOException | SecurityException exception) { throw failure(); }
    }

    private static ImageStorageException failure() {
        return new ImageStorageException(ImageStorageException.Reason.FAILURE);
    }
}
