package se.lernia.snowy.user;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.beans.BeanUtils;
import org.springframework.test.util.ReflectionTestUtils;
import se.lernia.snowy.auth.AuthService;
import se.lernia.snowy.auth.LoginAttemptService;
import se.lernia.snowy.auth.LoginResponse;
import se.lernia.snowy.auth.LoginRequest;
import se.lernia.snowy.organization.Organization;

import se.lernia.snowy.auth.AuthSessionService;
import se.lernia.snowy.auth.AuthSessionRepository;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import java.util.Optional;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.verify;

class AuthServiceTests {

    private static final Instant NOW = Instant.parse("2026-12-03T10:00:00Z");

    private UserRepository userRepository;
    private PasswordEncoder passwordEncoder;
    private JwtEncoder jwtEncoder;
    private AuthService authService;
    private AuthSessionService sessions;
    private LoginAttemptService attempts;
    private static final String IP = "192.0.2.1";
    private User user;
    private Organization organization;

    @BeforeEach
    void setUp() {
        userRepository = mock(UserRepository.class);
        passwordEncoder = mock(PasswordEncoder.class);
        jwtEncoder = mock(JwtEncoder.class);
        attempts = mock(LoginAttemptService.class);
        when(attempts.authenticate(any(), eq(IP), any()))
                .thenAnswer(call -> call.<Supplier<LoginResponse>>getArgument(2).get());
        sessions = mock(AuthSessionService.class);
        authService = new AuthService(
                userRepository,
                attempts,
                passwordEncoder,
                jwtEncoder,
                sessions,
                "snowy",
                "snowy-api",
                Duration.ofMinutes(15)
        );

        organization = BeanUtils.instantiateClass(Organization.class);
        ReflectionTestUtils.setField(organization, "id", 1L);
        ReflectionTestUtils.setField(organization, "name", "Example municipality");
        ReflectionTestUtils.setField(organization, "enabled", true);

        user = new User();
        ReflectionTestUtils.setField(user, "id", 7L);
        ReflectionTestUtils.setField(user, "organization", organization);
        ReflectionTestUtils.setField(user, "email", "alex@example.invalid");
        ReflectionTestUtils.setField(user, "passwordHash", "stored-hash");
        ReflectionTestUtils.setField(user, "role", Role.USER);
        ReflectionTestUtils.setField(user, "enabled", true);
    }

    @Test
    void loginIssuesShortLivedBearerTokenForActiveUser() {
        when(userRepository.findByEmailIgnoreCase("alex@example.invalid")).thenReturn(Optional.of(user));
        when(passwordEncoder.matches("password", "stored-hash")).thenReturn(true);
        when(jwtEncoder.encode(any(JwtEncoderParameters.class))).thenReturn(
                Jwt.withTokenValue("signed-token")
                        .header("alg", "HS256")
                        .issuer("snowy")
                        .subject("7")
                        .audience(java.util.List.of("snowy-api"))
                        .issuedAt(NOW)
                        .expiresAt(NOW.plus(Duration.ofMinutes(15)))
                        .build()
        );

        var session = new AuthSessionRepository.Session(UUID.randomUUID(), 7L, NOW,
                NOW.plus(Duration.ofHours(120)), null, null);
        when(sessions.create(7L, "stored-hash")).thenReturn(new AuthSessionService.Grant(session, "dummy"));
        var response = authService.login(new LoginRequest(" alex@example.invalid ", "password"), IP).body();
        verify(attempts).authenticate(eq("alex@example.invalid"), eq(IP), any());

        assertEquals(session.id(), response.sessionId());
        assertEquals("signed-token", response.accessToken());
        assertEquals("Bearer", response.tokenType());
        assertEquals(NOW.plus(Duration.ofMinutes(15)), response.expiresAt());
    }

    @Test
    void loginRejectsInactiveOrganizationWithGenericCredentialsFailure() {
        ReflectionTestUtils.setField(organization, "enabled", false);
        when(userRepository.findByEmailIgnoreCase("alex@example.invalid")).thenReturn(Optional.of(user));
        when(passwordEncoder.matches("password", "stored-hash")).thenReturn(true);

        assertThrows(BadCredentialsException.class,
                () -> authService.login(new LoginRequest("alex@example.invalid", "password"), IP));
    }

    @Test
    void loginUsesCostTwelveDummyHashForUnknownEmail() {
        when(userRepository.findByEmailIgnoreCase("missing@example.invalid")).thenReturn(Optional.empty());
        when(passwordEncoder.matches(any(), any())).thenReturn(false);

        assertThrows(BadCredentialsException.class,
                () -> authService.login(new LoginRequest("missing@example.invalid", "password"), IP));

        ArgumentCaptor<String> hash = ArgumentCaptor.forClass(String.class);
        verify(passwordEncoder).matches(eq("password"), hash.capture());
        assertEquals("$2a$12$", hash.getValue().substring(0, 7));
    }

    @Test
    void loginChecksPasswordEvenWhenItIsWrongForKnownEmail() {
        when(userRepository.findByEmailIgnoreCase("alex@example.invalid")).thenReturn(Optional.of(user));
        when(passwordEncoder.matches("wrong", "stored-hash")).thenReturn(false);

        assertThrows(BadCredentialsException.class,
                () -> authService.login(new LoginRequest("alex@example.invalid", "wrong"), IP));
    }

    @Test
    void loginRejectsPasswordsLongerThanSeventyTwoUtf8Bytes() {
        String password = "é".repeat(37);

        assertThrows(InvalidPasswordException.class,
                () -> authService.login(new LoginRequest("alex@example.invalid", password), IP));
        verifyNoInteractions(attempts, userRepository, passwordEncoder, jwtEncoder);
    }

    @Test
    void loginAcceptsPasswordAtSeventyTwoUtf8BytesForBcryptEvaluation() {
        String password = "é".repeat(36);
        when(userRepository.findByEmailIgnoreCase("alex@example.invalid")).thenReturn(Optional.of(user));
        when(passwordEncoder.matches(password, "stored-hash")).thenReturn(false);

        assertThrows(BadCredentialsException.class,
                () -> authService.login(new LoginRequest("alex@example.invalid", password), IP));
        verify(passwordEncoder).matches(password, "stored-hash");
    }
}
