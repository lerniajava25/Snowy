package se.lernia.snowy.security;

import org.springframework.core.convert.converter.Converter;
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

@Component
public class JwtCurrentUserConverter implements Converter<Jwt, AbstractAuthenticationToken> {

    private final UserRepository userRepository;

    public JwtCurrentUserConverter(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    @Override
    public AbstractAuthenticationToken convert(Jwt jwt) {
        Long userId;
        try {
            userId = Long.valueOf(jwt.getSubject());
        } catch (NumberFormatException | NullPointerException exception) {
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
                user.getOrganization().getName()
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
