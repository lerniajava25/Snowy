package se.lernia.snowy.user;

public class ActiveAdminRequiredException extends RuntimeException {
    public ActiveAdminRequiredException() {
        super("At least one active ADMIN must remain in the system.");
    }
}
