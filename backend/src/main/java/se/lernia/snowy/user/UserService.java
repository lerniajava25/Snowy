package se.lernia.snowy.user;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.auth.UserAvatarService;
import se.lernia.snowy.auth.AuthSessionService;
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
    private static final int MAX_DELETE_ATTEMPTS = 3;
    private static final Set<String> SORT_FIELDS = Set.of("createdAt", "id", "email", "lastName");

    private final UserRepository userRepository;
    private final OrganizationRepository organizationRepository;
    private final CurrentUserProvider currentUserProvider;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;
    private final int defaultPageSize;
    private final ActiveAdminGuard activeAdminGuard;
    private final TransactionTemplate transactions;
    private final UserAvatarService avatars;
    private final AuthSessionService sessions;

    public UserService(
            UserRepository userRepository,
            OrganizationRepository organizationRepository,
            CurrentUserProvider currentUserProvider,
            PasswordEncoder passwordEncoder,
            Clock clock,
            @Value("${app.users.default-page-size:20}") int defaultPageSize,
            ActiveAdminGuard activeAdminGuard,
            TransactionTemplate transactions,
            UserAvatarService avatars,
            AuthSessionService sessions
    ) {
        this.userRepository = userRepository;
        this.organizationRepository = organizationRepository;
        this.currentUserProvider = currentUserProvider;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
        this.defaultPageSize = defaultPageSize;
        this.activeAdminGuard = activeAdminGuard;
        this.transactions = transactions;
        this.avatars = avatars;
        this.sessions = sessions;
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

    @Transactional(readOnly = true)
    public UserResponse getUser(Long id) {
        CurrentUser currentUser = requireAdmin();
        return userRepository.findByIdAndOrganization_Id(id, currentUser.organizationId())
                .map(UserResponse::from)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @Transactional
    public UserResponse createUser(CreateUserRequest request) {
        CurrentUser currentUser = requireAdmin();
        PasswordPolicy.validateNewPassword(request.password());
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
            throw translateEmailConflict(exception);
        }
    }

    @Transactional
    public UserResponse updateUser(Long id, UpdateUserRequest request) {
        CurrentUser currentUser = requireAdmin();
        if (request == null || (request.email() == null && request.firstName() == null
                && request.lastName() == null && request.role() == null && request.enabled() == null)) {
            throw new InvalidUserUpdateException();
        }
        User user = lockAdministrativeTarget(currentUser, id);
        Role role = request.role() == null ? user.getRole() : request.role();
        boolean enabled = request.enabled() == null ? user.isEnabled() : request.enabled();
        activeAdminGuard.requireAdminAfter(user, role, enabled);
        String email = request.email() == null ? user.getEmail() : request.email().trim();
        String firstName = request.firstName() == null ? user.getFirstName() : request.firstName().trim();
        String lastName = request.lastName() == null ? user.getLastName() : request.lastName().trim();
        if ((request.email() != null && email.isBlank()) || (request.firstName() != null && firstName.isBlank())
                || (request.lastName() != null && lastName.isBlank())) {
            throw new InvalidUserUpdateException();
        }
        if (request.email() != null && userRepository.existsByEmailIgnoreCaseAndIdNot(email, id)) {
            throw new EmailUnavailableException();
        }
        if (user.isEnabled() && !enabled) sessions.revokeAll(id);
        user.updateProfile(email, firstName, lastName, role, enabled, clock.instant());
        try {
            return UserResponse.from(userRepository.saveAndFlush(user));
        } catch (DataIntegrityViolationException exception) {
            throw translateEmailConflict(exception);
        }
    }

    public void deleteUser(Long id) {
        CurrentUser current = requireAdmin();
        if (current.id().equals(id)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("User deletion owns its transaction boundary");
        }

        // PostgreSQL aborts the transaction on a unique violation. Retry with fresh locks and state.
        for (int attempt = 1; ; attempt++) {
            try {
                transactions.executeWithoutResult(status -> {
                    User target = lockAdministrativeTarget(current, id);
                    activeAdminGuard.requireAdminAfter(target, target.getRole(), false);
                    String avatar = target.getAvatarKey();
                    target.softDelete(clock.instant(), userRepository::existsByEmailIgnoreCase);
                    userRepository.flush();
                    sessions.revokeAll(id);
                    avatars.deleteAfterCommit(avatar);
                });
                return;
            } catch (DataIntegrityViolationException failure) {
                if (!isEmailConflict(failure)) {
                    throw failure;
                }
                if (attempt >= MAX_DELETE_ATTEMPTS) {
                    throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
                }
            } catch (AccessDeniedException denied) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN);
            }
        }
    }

    private User lockAdministrativeTarget(CurrentUser current, Long id) {
        activeAdminGuard.lock();
        // As with avatar replacement, lock the active organization before any user row.
        organizationRepository.findActiveForShare(current.organizationId())
                .orElseThrow(() -> new AccessDeniedException("An active organization is required."));
        userRepository.findByIdForUpdate(current.id())
                .filter(User::isEnabled)
                .filter(candidate -> candidate.getRole() == Role.ADMIN)
                .filter(candidate -> current.organizationId().equals(candidate.getOrganization().getId()))
                .orElseThrow(() -> new AccessDeniedException("Administrator access is required."));
        return userRepository.findInOrganizationForUpdate(id, current.organizationId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @Transactional
    public void changeOwnPassword(ChangeOwnPasswordRequest request) {
        CurrentUser currentUser = currentUserProvider.requireCurrentUser();
        organizationRepository.findActiveForShare(currentUser.organizationId())
                .orElseThrow(() -> new AccessDeniedException("An active organization is required."));
        User user = userRepository.findByIdForUpdate(currentUser.id())
                .filter(User::isEnabled)
                .filter(candidate -> currentUser.organizationId().equals(candidate.getOrganization().getId()))
                .filter(candidate -> candidate.getOrganization().isEnabled())
                .orElseThrow(() -> new AccessDeniedException("An active account is required."));

        try {
            PasswordPolicy.validate(request.currentPassword());
        } catch (InvalidPasswordException exception) {
            throw new CurrentPasswordInvalidException();
        }

        if (!passwordEncoder.matches(request.currentPassword(), user.getPasswordHash())) {
            throw new CurrentPasswordInvalidException();
        }

        PasswordPolicy.validateNewPassword(request.newPassword());
        String hash = passwordEncoder.encode(request.newPassword());
        // Check the session under lock after BCrypt, just before changing the credentials.
        try {
            sessions.revokeOthersForLockedUser(currentUser.id(), currentUser.sessionId());
        } catch (BadCredentialsException invalidSession) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        user.changePassword(hash, clock.instant());
        userRepository.saveAndFlush(user);
    }

    private RuntimeException translateEmailConflict(DataIntegrityViolationException exception) {
        return isEmailConflict(exception) ? new EmailUnavailableException() : exception;
    }

    private boolean isEmailConflict(DataIntegrityViolationException exception) {
        Throwable cause = exception;
        while (cause != null) {
            if (cause instanceof org.hibernate.exception.ConstraintViolationException violation
                    && "uq_users_email_lower".equals(violation.getConstraintName())) {
                return true;
            }
            cause = cause.getCause();
        }
        return false;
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
