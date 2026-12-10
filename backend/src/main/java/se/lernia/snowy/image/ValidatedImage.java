package se.lernia.snowy.image;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicBoolean;

/** Caller must close in a try-with-resources block, including when store fails. */
public final class ValidatedImage implements AutoCloseable {
    private final Path path;
    private final ImageFormat format;
    private final long length;
    private final Runnable release;
    private final AtomicBoolean closed = new AtomicBoolean();

    ValidatedImage(Path path, ImageFormat format, long length, Runnable release) {
        this.path = path;
        this.format = format;
        this.length = length;
        this.release = release;
    }

    Path path() {
        if (closed.get()) throw new IllegalStateException("Image resource is closed");
        return path;
    }
    public String mediaType() { return format.mediaType(); }
    public long contentLength() { return length; }
    ImageFormat format() { return format; }

    @Override public void close() {
        if (closed.compareAndSet(false, true)) {
            try { Files.deleteIfExists(path); }
            catch (IOException exception) { throw new ImageStorageException(ImageStorageException.Reason.FAILURE); }
            finally { release.run(); }
        }
    }
}
