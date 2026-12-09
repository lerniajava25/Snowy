package se.lernia.snowy.image;

import java.io.IOException;
import java.io.InputStream;
import java.util.concurrent.atomic.AtomicBoolean;

public final class ImageContent implements AutoCloseable {
    private final InputStream stream;
    private final String mediaType;
    private final long contentLength;
    private final AtomicBoolean closed = new AtomicBoolean();

    ImageContent(InputStream stream, String mediaType, long contentLength) {
        this.stream = stream;
        this.mediaType = mediaType;
        this.contentLength = contentLength;
    }

    public InputStream stream() { return stream; }
    public String mediaType() { return mediaType; }
    public long contentLength() { return contentLength; }

    @Override public void close() {
        if (closed.compareAndSet(false, true)) {
            try { stream.close(); }
            catch (IOException exception) { throw new ImageStorageException(ImageStorageException.Reason.FAILURE); }
        }
    }
}
