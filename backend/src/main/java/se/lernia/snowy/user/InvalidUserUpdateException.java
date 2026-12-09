package se.lernia.snowy.user;

public class InvalidUserUpdateException extends RuntimeException {
    public InvalidUserUpdateException() {
        super("Updated user fields must not be blank.");
    }
}
