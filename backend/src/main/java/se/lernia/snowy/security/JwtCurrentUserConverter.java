package se.lernia.snowy.security;

import org.springframework.core.convert.converter.Converter;
import org.springframework.dao.DataAccessException;
import org.springframework.transaction.TransactionException;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;
import se.lernia.snowy.user.User;
import se.lernia.snowy.user.UserRepository;

import java.util.List;
import java.util.UUID;
import se.lernia.snowy.auth.AuthSessionRepository;

@Component
public class JwtCurrentUserConverter implements Converter<Jwt, AbstractAuthenticationToken> {

    private final UserRepository userRepository;

    private final AuthSessionRepository sessions;

    public JwtCurrentUserConverter(UserRepository userRepository, AuthSessionRepository sessions) {
        this.sessions = sessions;
        this.userRepository = userRepository;
    }

    @Override
    public AbstractAuthenticationToken convert(Jwt jwt) {
        try {
            return authenticate(jwt);
        } catch (DataAccessException | TransactionException unavailable) {
            throw new OAuth2AuthenticationException(new OAuth2Error("temporarily_unavailable"));
        }
    }

    private AbstractAuthenticationToken authenticate(Jwt jwt) {
        Long userId;
        UUID sessionId;
        if (!(jwt.getClaims().get("sid") instanceof String sid) || jwt.getExpiresAt() == null) {
            throw unauthenticated();
        }
        try {
            sessionId = UUID.fromString(sid);
            userId = Long.valueOf(jwt.getSubject());
        } catch (IllegalArgumentException | NullPointerException exception) {
            throw unauthenticated();
        }

        if (!sessionId.toString().equals(sid) || !sessions.permits(sessionId, userId, jwt.getExpiresAt())) {
            throw unauthenticated();
        }

        User user = userRepository.findWithOrganizationById(userId)
                .filter(User::isEnabled)
                .filter(candidate -> candidate.getOrganization().isEnabled())
                .orElseThrow(JwtCurrentUserConverter::unauthenticated);

        CurrentUser currentUser = new CurrentUser(
                user.getId(),
                user.getEmail(),
                user.getFirstName(),
                user.getLastName(),
                user.getRole(),
                user.getOrganization().getId(),
                user.getOrganization().getName(),
                sessionId
        );
        return new UsernamePasswordAuthenticationToken(
                currentUser,
                jwt,
                List.of(new SimpleGrantedAuthority("ROLE_" + user.getRole().name()))
        );
    }

    private static OAuth2AuthenticationException unauthenticated() {
        return new OAuth2AuthenticationException(new OAuth2Error("invalid_token"));
    }
}
