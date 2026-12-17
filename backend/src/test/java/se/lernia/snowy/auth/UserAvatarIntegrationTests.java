package se.lernia.snowy.auth;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpMethod;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import se.lernia.snowy.image.*;
import se.lernia.snowy.support.LocalImageStorageTestInitializer;
import se.lernia.snowy.user.*;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@Testcontainers
@SpringBootTest(properties = {"app.jwt.secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        "app.jwt.issuer=test-issuer", "app.jwt.audience=test-audience",
        "app.frontend-url=http://localhost:5173", "management.endpoints.web.cors.allowed-origins=http://localhost:5173"})
@AutoConfigureMockMvc
@ContextConfiguration(initializers = LocalImageStorageTestInitializer.class)
class UserAvatarIntegrationTests {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
        registry.add("app.image-storage.max-concurrent", () -> 2);
    }

    @Autowired MockMvc mvc;
    @Autowired JwtEncoder encoder;
    @Autowired JdbcTemplate jdbc;
    @Autowired UserRepository users;
    @MockitoSpyBean ImageStorageService images;
    @MockitoSpyBean UserAvatarService avatars;

    private Long id;
    private Long organization;
    private String email;
    private String bearer;
    private byte[] bytes;

    @BeforeEach
    void setUp() throws Exception {
        organization = jdbc.queryForObject("insert into organizations(name) values ('Test') returning id", Long.class);
        email = UUID.randomUUID() + "@example.test";
        id = jdbc.queryForObject("""
                insert into users(organization_id,email,password_hash,first_name,last_name,role)
                values (?,?,'hash','Anna','Test','USER') returning id
                """, Long.class, organization, email);
        bearer = token(id);
        bytes = new ClassPathResource("images/lossless.webp").getContentAsByteArray();
    }

    private String token(Long accountId) {
        Instant now = Instant.now();
        UUID sessionId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO auth_sessions(id, user_id, refresh_token_hash, created_at, expires_at)
                VALUES (?, ?, sha256(uuid_send(?)), now(), now() + interval '120 hours')
                """, sessionId, accountId, sessionId);
        var claims = JwtClaimsSet.builder().issuer("test-issuer").audience(List.of("test-audience"))
                .subject(accountId.toString()).claim("sid", sessionId.toString()).issuedAt(now).expiresAt(now.plusSeconds(120)).build();
        return "Bearer " + encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }

    private ResultActions deleteAccount() throws Exception {
        Long admin = jdbc.queryForObject("""
                insert into users(organization_id,email,password_hash,first_name,last_name,role)
                values (?,?,'hash','Admin','Test','ADMIN') returning id
                """, Long.class, organization, UUID.randomUUID() + "@example.test");
        return mvc.perform(delete("/api/v1/users/{id}", id).header("Authorization", token(admin)));
    }

    private ResultActions upload() throws Exception {
        return mvc.perform(multipart(HttpMethod.PUT, "/api/v1/users/me/avatar")
                .file(new MockMultipartFile("image", "avatar.webp", "image/webp", bytes))
                .header("Authorization", bearer));
    }

    private User persisted() {
        return users.findById(id).orElseThrow();
    }

    @ParameterizedTest
    @EnumSource(Role.class)
    void firstUploadReturnsCompleteProfile(Role role) throws Exception {
        jdbc.update("update users set role = ? where id = ?", role.name(), id);
        var result = upload().andExpect(status().isOk());
        User user = persisted();
        assertNotNull(user.getAvatarUpdatedAt());
        assertEquals(user.getUpdatedAt(), user.getAvatarUpdatedAt());
        result.andExpect(jsonPath("$.id").value(id.intValue()))
                .andExpect(jsonPath("$.email").value(email))
                .andExpect(jsonPath("$.firstName").value("Anna"))
                .andExpect(jsonPath("$.lastName").value("Test"))
                .andExpect(jsonPath("$.role").value(role.name()))
                .andExpect(jsonPath("$.organization.id").value(organization.intValue()))
                .andExpect(jsonPath("$.organization.name").value("Test"))
                .andExpect(jsonPath("$.avatarUpdatedAt").value(user.getAvatarUpdatedAt().toString()))
                .andExpect(jsonPath("$.avatarKey").doesNotHaveJsonPath());
        try (ImageContent image = images.open(user.getAvatarKey())) {
            assertArrayEquals(bytes, image.stream().readAllBytes());
        }
    }

    @Test
    void jpegUploadStillReturnsSuccessWhenOldImageCleanupFails() throws Exception {
        upload().andExpect(status().isOk());
        String old = persisted().getAvatarKey();
        doThrow(new ImageStorageException(ImageStorageException.Reason.FAILURE)).when(images).delete(old);
        var jpeg = new ByteArrayOutputStream();
        assertTrue(ImageIO.write(new BufferedImage(8, 8, BufferedImage.TYPE_INT_RGB), "jpeg", jpeg));
        mvc.perform(multipart(HttpMethod.PUT, "/api/v1/users/me/avatar")
                        .file(new MockMultipartFile("image", "profilbild.jpg", "image/jpeg", jpeg.toByteArray()))
                        .header("Authorization", bearer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.avatarUpdatedAt").isString())
                .andExpect(jsonPath("$.avatarKey").doesNotHaveJsonPath());
        verify(images).delete(old);
        String current = persisted().getAvatarKey();
        assertNotEquals(old, current);
        try (ImageContent image = images.open(current)) {
            assertArrayEquals(jpeg.toByteArray(), image.stream().readAllBytes());
        }
    }

    @Test
    void replacementIsVisibleToIndependentConnectionBeforeDeletion() throws Exception {
        upload().andExpect(status().isOk());
        String old = persisted().getAvatarKey();
        var observed = new AtomicReference<String>();
        doAnswer(call -> {
            try (var connection = POSTGRES.createConnection("");
                 var statement = connection.prepareStatement("select avatar_key from users where id = ?")) {
                statement.setLong(1, id);
                try (var result = statement.executeQuery()) {
                    assertTrue(result.next());
                    observed.set(result.getString(1));
                }
            }
            return call.callRealMethod();
        }).when(images).delete(old);
        upload().andExpect(status().isOk());
        assertNotEquals(old, observed.get());
        assertEquals(persisted().getAvatarKey(), observed.get());
        assertMissing(old);
    }

    enum Change { DISABLE_USER, DISABLE_ORGANIZATION, MOVE_USER }

    @ParameterizedTest
    @EnumSource(Change.class)
    void authorizationChangeDuringStorageRollsBackAndRemovesOnlyNewImage(Change change) throws Exception {
        upload().andExpect(status().isOk());
        String old = persisted().getAvatarKey();
        var staged = new AtomicReference<String>();
        doAnswer(call -> {
            assertFalse(TransactionSynchronizationManager.isActualTransactionActive());
            StoredImage image = (StoredImage) call.callRealMethod();
            staged.set(image.key());
            switch (change) {
                case DISABLE_USER -> jdbc.update("update users set enabled=false where id=?", id);
                case DISABLE_ORGANIZATION -> jdbc.update("update organizations set enabled=false where id=?", organization);
                case MOVE_USER -> {
                    Long other = jdbc.queryForObject("insert into organizations(name) values ('Other') returning id", Long.class);
                    jdbc.update("update users set organization_id=? where id=?", other, id);
                }
            }
            return image;
        }).when(images).store(any());
        upload().andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
        assertEquals(old, persisted().getAvatarKey());
        assertMissing(staged.get());
        try (ImageContent image = images.open(old)) {
            assertArrayEquals(bytes, image.stream().readAllBytes());
        }
    }

    @Test
    void simultaneousReplacementsRetainOnlyTheCommittedWinner() throws Exception {
        upload().andExpect(status().isOk());
        String old = persisted().getAvatarKey();
        var staged = new ConcurrentLinkedQueue<String>();
        var ready = new CyclicBarrier(2);
        doAnswer(call -> {
            StoredImage image = (StoredImage) call.callRealMethod();
            staged.add(image.key());
            ready.await(15, TimeUnit.SECONDS);
            return image;
        }).when(images).store(any());
        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(this::upload);
            var second = executor.submit(this::upload);
            first.get(30, TimeUnit.SECONDS).andExpect(status().isOk());
            second.get(30, TimeUnit.SECONDS).andExpect(status().isOk());
        }
        String winner = persisted().getAvatarKey();
        assertEquals(2, staged.size());
        assertTrue(staged.remove(winner));
        assertMissing(old);
        assertMissing(staged.remove());
        try (ImageContent image = images.open(winner)) {
            assertArrayEquals(bytes, image.stream().readAllBytes());
        }
    }

    @Test
    void accountRemovalDeletesAvatarOnlyAfterCommitIsVisible() throws Exception {
        upload().andExpect(status().isOk());
        String old = persisted().getAvatarKey();
        doAnswer(call -> {
            try (var connection = POSTGRES.createConnection("");
                 var statement = connection.prepareStatement("""
                         select deleted_at is not null and not enabled and avatar_key is null
                             and avatar_updated_at is null from users where id = ?
                         """)) {
                statement.setLong(1, id);
                try (var result = statement.executeQuery()) {
                    assertTrue(result.next());
                    assertTrue(result.getBoolean(1));
                }
            }
            return call.callRealMethod();
        }).when(images).delete(old);
        deleteAccount().andExpect(status().isNoContent());
        verify(images).delete(old);
        assertMissing(old);
    }

    @Test
    void rollbackAfterCleanupRegistrationPreservesAvatarAndAccount() throws Exception {
        upload().andExpect(status().isOk());
        String old = persisted().getAvatarKey();
        doAnswer(call -> {
            call.callRealMethod();
            throw new IllegalStateException("Simulated failure before commit");
        }).when(avatars).deleteAfterCommit(old);
        deleteAccount().andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value("INTERNAL_ERROR"));
        verify(images, never()).delete(old);
        User retained = persisted();
        assertTrue(retained.isEnabled());
        assertNull(retained.getDeletedAt());
        assertEquals(old, retained.getAvatarKey());
        try (ImageContent image = images.open(old)) {
            assertArrayEquals(bytes, image.stream().readAllBytes());
        }
    }

    @Test
    void cleanupFailureDoesNotUndoCommittedAccountDeletion() throws Exception {
        upload().andExpect(status().isOk());
        String old = persisted().getAvatarKey();
        doThrow(new ImageStorageException(ImageStorageException.Reason.FAILURE)).when(images).delete(old);
        deleteAccount().andExpect(status().isNoContent());
        verify(images).delete(old);
        assertNotNull(persisted().getDeletedAt());
        assertNull(persisted().getAvatarKey());
    }

    @Test
    void deletionDuringUploadRemovesPreviousAndStagedAvatars() throws Exception {
        upload().andExpect(status().isOk());
        String old = persisted().getAvatarKey();
        var stored = new CompletableFuture<String>();
        var resume = new CountDownLatch(1);
        doAnswer(call -> {
            StoredImage staged = (StoredImage) call.callRealMethod();
            stored.complete(staged.key());
            assertTrue(resume.await(30, TimeUnit.SECONDS));
            return staged;
        }).when(images).store(any());
        try (var executor = Executors.newSingleThreadExecutor()) {
            var uploading = executor.submit(this::upload);
            String staged = stored.get(30, TimeUnit.SECONDS);
            try {
                deleteAccount().andExpect(status().isNoContent());
            } finally {
                resume.countDown();
            }
            uploading.get(30, TimeUnit.SECONDS).andExpect(status().isUnauthorized());
            assertMissing(old);
            assertMissing(staged);
            assertNull(persisted().getAvatarKey());
        }
    }

    private void assertMissing(String key) {
        var failure = assertThrows(ImageStorageException.class, () -> images.open(key));
        assertEquals(ImageStorageException.Reason.MISSING, failure.reason());
    }
}
