package se.lernia.snowy.auth;

import org.junit.jupiter.api.Test;

import javax.crypto.spec.SecretKeySpec;
import java.util.Arrays;
import java.util.Base64;
import java.util.HexFormat;

import static org.junit.jupiter.api.Assertions.*;

class LoginAttemptKeyTests {
    private static final SecretKeySpec JWT = new SecretKeySpec(new byte[32], "HmacSHA256");

    static LoginAttemptKey testKey(int value) {
        byte[] bytes = new byte[32];
        Arrays.fill(bytes, (byte) value);
        return new LoginAttemptKey(Base64.getEncoder().encodeToString(bytes), JWT);
    }

    @Test
    void rejectsMissingMalformedShortAndReusedKeysWithoutEchoingTheInput() {
        var encoder = Base64.getEncoder();
        for (String value : new String[]{"", "not-base64!", encoder.encodeToString(new byte[31]),
                encoder.encodeToString(JWT.getEncoded()), encoder.withoutPadding().encodeToString(JWT.getEncoded())}) {
            var failure = assertThrows(IllegalStateException.class, () -> new LoginAttemptKey(value, JWT));
            assertTrue(failure.getMessage().contains("LOGIN_RATE_LIMIT_SECRET"));
            if (!value.isEmpty()) assertFalse(failure.toString().contains(value));
            assertNull(failure.getCause());
        }
    }

    @Test
    void matchesIndependentHmacSha256VectorAndSeparatesKeysAndAddresses() {
        var key = testKey(1);
        byte[] digest = key.derive("å@example.test", "192.0.2.1");
        assertEquals("488846db1a4ecf73f2e3a59e5d13c1925686012c1104a1e038552fe0f9e971e5",
                HexFormat.of().formatHex(digest));
        assertFalse(Arrays.equals(digest, testKey(2).derive("å@example.test", "192.0.2.1")));
        assertFalse(Arrays.equals(digest, key.derive("å@example.test", "192.0.2.2")));
        assertFalse(Arrays.equals(digest, key.derive("a@example.test", "192.0.2.1")));
    }

    @Test
    void canonicalizesIpLiteralsWithoutResolvingHostNames() {
        var key = testKey(1);
        assertArrayEquals(key.derive("a", "2001:DB8:0:0:0:0:0:1"), key.derive("a", "2001:db8::1"));
        assertArrayEquals(key.derive("a", "::ffff:192.0.2.1"), key.derive("a", "192.0.2.1"));
        assertThrows(IllegalArgumentException.class, () -> key.derive("a", "localhost"));
    }
}
