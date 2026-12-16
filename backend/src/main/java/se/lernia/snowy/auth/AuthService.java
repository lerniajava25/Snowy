package se.lernia.snowy.auth;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Service;
import se.lernia.snowy.user.User;
import se.lernia.snowy.user.UserRepository;
import se.lernia.snowy.user.PasswordPolicy;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

@Service
public class AuthService {

    private static final String DUMMY_PASSWORD_HASH = "$2a$12$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxel8eJc5w5wG8N3C";

    private final UserRepository userRepository;
    private final LoginAttemptService attempts;
    private final PasswordEncoder passwordEncoder;
    private final JwtEncoder jwtEncoder;
    private final Clock clock;
    private final String issuer;
    private final String audience;
    private final Duration tokenTtl;

    public AuthService(
            UserRepository userRepository,
            LoginAttemptService attempts,
            PasswordEncoder passwordEncoder,
            JwtEncoder jwtEncoder,
            Clock clock,
            @Value("${app.jwt.issuer}") String issuer,
            @Value("${app.jwt.audience}") String audience,
            @Value("${app.jwt.access-token-ttl}") Duration tokenTtl
    ) {
        this.userRepository = userRepository;
        this.attempts = attempts;
        this.passwordEncoder = passwordEncoder;
        this.jwtEncoder = jwtEncoder;
        this.clock = clock;
        this.issuer = issuer;
        this.audience = audience;
        this.tokenTtl = tokenTtl;
    }

    public LoginResponse login(LoginRequest request, String clientIp) {
        PasswordPolicy.validate(request.password());
        return attempts.authenticate(request.email(), clientIp, () -> verifyCredentials(request));
    }

    private LoginResponse verifyCredentials(LoginRequest request) {
        User user = userRepository.findByEmailIgnoreCase(request.email()).orElse(null);
        boolean passwordMatches = passwordEncoder.matches(
                request.password(), user == null ? DUMMY_PASSWORD_HASH : user.getPasswordHash());
        if (user == null || !passwordMatches || !user.isEnabled() || !user.getOrganization().isEnabled()) {
            throw new BadCredentialsException("Unable to authenticate with the supplied credentials.");
        }

        Instant issuedAt = clock.instant();
        Instant expiresAt = issuedAt.plus(tokenTtl);
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(issuer)
                .audience(java.util.List.of(audience))
                .subject(user.getId().toString())
                .issuedAt(issuedAt)
                .expiresAt(expiresAt)
                .build();
        String token = jwtEncoder.encode(JwtEncoderParameters.from(
                org.springframework.security.oauth2.jwt.JwsHeader.with(MacAlgorithm.HS256).build(), claims
        )).getTokenValue();

        return new LoginResponse(token, "Bearer", expiresAt);
    }
}
