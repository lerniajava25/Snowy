package se.lernia.snowy.image;

public final class ImageStorageException extends RuntimeException {
    public enum Reason { MISSING, FAILURE, UNAVAILABLE }
    private final Reason reason;

    public ImageStorageException(Reason reason) {
        super("Image storage operation failed");
        this.reason = reason;
    }

    public Reason reason() { return reason; }
}
