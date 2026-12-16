package se.lernia.snowy.user;

public final class PasswordPolicy {

    public static final int MIN_PASSWORD_LENGTH = 8;

    private PasswordPolicy() {
    }

    public static void validateNewPassword(String password) {
        validate(password);
        if (password == null || password.codePointCount(0, password.length()) < MIN_PASSWORD_LENGTH) {
            throw new InvalidPasswordException();
        }
    }

    public static void validate(String password) {
        if (password != null && password.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72) {
            throw new InvalidPasswordException();
        }
    }
}
