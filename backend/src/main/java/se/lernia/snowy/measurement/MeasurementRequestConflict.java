package se.lernia.snowy.measurement;

/** Sanitized domain conflicts; never include recipient or request details. */
public class MeasurementRequestConflict extends RuntimeException {
    private final boolean recipient;

    public MeasurementRequestConflict(boolean recipient) { this.recipient = recipient; }
    public boolean isRecipient() { return recipient; }
}
