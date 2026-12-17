package se.lernia.snowy.auth;

import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import java.net.InetAddress;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Base64;

@Component
final class LoginAttemptKey {
    private static final String ALGORITHM = "HmacSHA256";
    private final SecretKey key;

    LoginAttemptKey(@Value("${app.login-rate-limit.secret}") String encoded,
                    @Qualifier("jwtSecretKey") SecretKey jwtKey) {
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(encoded);
        } catch (IllegalArgumentException invalid) {
            throw new IllegalStateException("LOGIN_RATE_LIMIT_SECRET must be Base64 encoded.");
        }
        try {
            if (bytes.length < 32 || MessageDigest.isEqual(bytes, jwtKey.getEncoded())) {
                throw new IllegalStateException(
                        "LOGIN_RATE_LIMIT_SECRET must contain at least 32 bytes and differ from JWT_SECRET.");
            }
            key = new SecretKeySpec(bytes, ALGORITHM);
        } finally {
            Arrays.fill(bytes, (byte) 0);
        }
    }

    byte[] derive(String normalizedEmail, String clientIp) {
        byte[] email = normalizedEmail.getBytes(StandardCharsets.UTF_8);
        byte[] address = InetAddress.ofLiteral(clientIp).getAddress();
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(key);
            mac.update(ByteBuffer.allocate(Integer.BYTES).putInt(email.length).array());
            mac.update(email);
            return mac.doFinal(address);
        } catch (GeneralSecurityException unavailable) {
            throw new IllegalStateException("Login attempt key derivation unavailable.", unavailable);
        }
    }
}
