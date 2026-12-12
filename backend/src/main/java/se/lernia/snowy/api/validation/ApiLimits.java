package se.lernia.snowy.api.validation;

public final class ApiLimits {
    public static final long MAX_SAFE_INTEGER = 9007199254740991L;

    private ApiLimits() {
    }

    public static boolean validId(Long value) {
        return value != null && value >= 1 && value <= MAX_SAFE_INTEGER;
    }

    public static boolean validVersion(Long value) {
        return value != null && value >= 0 && value <= MAX_SAFE_INTEGER;
    }

    public static void requireResponse(boolean valid) {
        if (!valid) {
            throw new IllegalStateException("Invalid API response data");
        }
    }
}
