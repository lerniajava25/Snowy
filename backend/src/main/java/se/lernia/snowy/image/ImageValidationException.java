package se.lernia.snowy.image;

public final class ImageValidationException extends RuntimeException {
    public enum Reason { INVALID, TOO_LARGE, UNSUPPORTED }
    private final Reason reason;

    public ImageValidationException(Reason reason) {
        super("Image validation failed");
        this.reason = reason;
    }

    public Reason reason() { return reason; }
}
