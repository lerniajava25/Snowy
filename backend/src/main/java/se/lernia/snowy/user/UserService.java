package se.lernia.snowy.user;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.organization.OrganizationRepository;
import se.lernia.snowy.security.CurrentUser;
import se.lernia.snowy.security.CurrentUserProvider;

import java.time.Clock;
import java.time.Instant;
import java.util.Set;

@Service
public class UserService {

    private static final long MAX_SAFE_INTEGER = 9_007_199_254_740_991L;
    private static final long MAX_JPA_OFFSET = Integer.MAX_VALUE;
    private static final Set<String> SORT_FIELDS = Set.of("createdAt", "id", "email", "lastName");

    private final UserRepository userRepository;
    private final OrganizationRepository organizationRepository;
    private final CurrentUserProvider currentUserProvider;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;
    private final int defaultPageSize;

    public UserService(
            UserRepository userRepository,
            OrganizationRepository organizationRepository,
            CurrentUserProvider currentUserProvider,
            PasswordEncoder passwordEncoder,
            Clock clock,
            @Value("${app.users.default-page-size:20}") int defaultPageSize
    ) {
        this.userRepository = userRepository;
        this.organizationRepository = organizationRepository;
        this.currentUserProvider = currentUserProvider;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
        this.defaultPageSize = defaultPageSize;
    }

    @Transactional(readOnly = true)
    public UserPageResponse listUsers(Integer requestedPage, Integer requestedSize, String requestedSort, Boolean enabled) {
        CurrentUser currentUser = requireAdmin();
        int page = requestedPage == null ? 0 : requestedPage;
        int size = requestedSize == null ? defaultPageSize : requestedSize;
        String sortText = requestedSort == null ? "createdAt,desc" : requestedSort;

        if (page < 0 || size < 1 || size > 100) {
            throw new InvalidUserQueryException();
        }
        long offset = Math.multiplyExact((long) page, size);
        if (offset > MAX_JPA_OFFSET) {
            throw new InvalidUserQueryException();
        }

        Sort sort = parseSort(sortText);
        PageRequest pageRequest = PageRequest.of(page, size, sort);
        Page<User> users = enabled == null
                ? userRepository.findByOrganization_Id(currentUser.organizationId(), pageRequest)
                : userRepository.findByOrganization_IdAndEnabled(
                        currentUser.organizationId(), enabled, pageRequest);

        long totalElements = users.getTotalElements();
        long totalPagesLong = totalElements == 0 ? 0 : 1 + (totalElements - 1) / size;
        if (totalElements > MAX_SAFE_INTEGER || totalPagesLong > Integer.MAX_VALUE) {
            throw new InvalidUserQueryException();
        }

        return new UserPageResponse(
                users.getContent().stream().map(UserResponse::from).toList(),
                page,
                size,
                totalElements,
                (int) totalPagesLong
        );
    }

    @Transactional
    public UserResponse createUser(CreateUserRequest request) {
        CurrentUser currentUser = requireAdmin();
        PasswordPolicy.validate(request.password());
        Organization organization = organizationRepository.findById(currentUser.organizationId())
                .filter(Organization::isEnabled)
                .orElseThrow(() -> new AccessDeniedException("An active organization is required."));

        String email = request.email().trim();
        if (userRepository.existsByEmailIgnoreCase(email)) {
            throw new EmailUnavailableException();
        }

        Instant now = clock.instant();
        User user = new User(
                organization,
                email,
                passwordEncoder.encode(request.password()),
                request.firstName(),
                request.lastName(),
                request.role(),
                Boolean.TRUE.equals(request.enabled()),
                now
        );

        try {
            return UserResponse.from(userRepository.saveAndFlush(user));
        } catch (DataIntegrityViolationException exception) {
            // The database's lower(email) unique index also protects concurrent registrations.
            Throwable cause = exception;
            while (cause != null) {
                if (cause instanceof org.hibernate.exception.ConstraintViolationException violation
                        && "uq_users_email_lower".equals(violation.getConstraintName())) {
                    throw new EmailUnavailableException();
                }
                cause = cause.getCause();
            }
            throw exception;
        }
    }

    private CurrentUser requireAdmin() {
        CurrentUser currentUser = currentUserProvider.requireCurrentUser();
        if (currentUser.role() != Role.ADMIN) {
            throw new AccessDeniedException("Administrator access is required.");
        }
        return currentUser;
    }

    private Sort parseSort(String value) {
        String[] parts = value.split(",", -1);
        if (parts.length != 2 || !SORT_FIELDS.contains(parts[0])) {
            throw new InvalidUserQueryException();
        }

        Sort.Direction direction;
        if (parts[1].equals("asc")) {
            direction = Sort.Direction.ASC;
        } else if (parts[1].equals("desc")) {
            direction = Sort.Direction.DESC;
        } else {
            throw new InvalidUserQueryException();
        }

        Sort sort = Sort.by(direction, parts[0]);
        return parts[0].equals("id") ? sort : sort.and(Sort.by(direction, "id"));
    }
}
