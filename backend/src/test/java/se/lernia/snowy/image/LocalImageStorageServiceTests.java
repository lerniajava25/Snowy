package se.lernia.snowy.image;

import java.io.*;
import java.nio.file.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;
import static org.assertj.core.api.Assertions.*;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

class LocalImageStorageServiceTests {
    @TempDir Path root;
    ImageValidator validator;
    LocalImageStorageService storage;
    @BeforeEach void setup() {
        validator = new ImageValidator(root.resolve("temp"), 1);
        storage = new LocalImageStorageService(root.resolve("images"));
    }

    @Test void uniqueKeysRoundTripMetadataDeletionAndMissing() throws Exception {
        byte[] bytes = ImageTestFixtures.png(2, 3);
        StoredImage first, second;
        try (var image = validator.validate(new ByteArrayInputStream(bytes), "image/png")) {
            first = storage.store(image); second = storage.store(image);
            assertThat(image.path()).exists(); // Storage did not take ownership.
        }
        assertThat(first.key()).isNotEqualTo(second.key()).endsWith(".png").hasSizeLessThan(500);
        try (var content = storage.open(first.key())) {
            assertThat(content.mediaType()).isEqualTo("image/png");
            assertThat(content.contentLength()).isEqualTo(bytes.length);
            assertThat(content.stream().readAllBytes()).isEqualTo(bytes);
        }
        storage.delete(first.key()); storage.delete(first.key());
        assertThatThrownBy(() -> storage.open(first.key())).isInstanceOfSatisfying(ImageStorageException.class,
                e -> assertThat(e.reason()).isEqualTo(ImageStorageException.Reason.MISSING));
        try (var content = storage.open(second.key())) { assertThat(content.contentLength()).isPositive(); }
    }

    @ParameterizedTest @NullAndEmptySource @ValueSource(strings = {"../outside", "..\\outside", "/etc/passwd", "C:\\secret", "abc.png", "report.jpg", "00000000-0000-4000-8000-000000000000.png/../x"})
    void rejectsUntrustedKeys(String key) {
        assertThatThrownBy(() -> storage.open(key)).isInstanceOf(ImageStorageException.class);
        assertThatThrownBy(() -> storage.delete(key)).isInstanceOf(ImageStorageException.class);
    }

    @Test void collisionNeverChangesOrDeletesPreexistingFileAndCallerReleasesCapacity() throws Exception {
        String key = "00000000-0000-4000-8000-000000000000.png";
        Path target = root.resolve("images").resolve(key);
        byte[] original = {3, 4, 5}; Files.write(target, original);
        var colliding = new LocalImageStorageService(root.resolve("images"), format -> key);
        try (var image = valid()) {
            assertThatThrownBy(() -> colliding.store(image)).isInstanceOf(ImageStorageException.class);
            assertThat(Files.readAllBytes(target)).isEqualTo(original);
            assertThat(image.path()).exists();
        }
        try (var next = valid()) { assertThat(next.path()).exists(); }
        assertThat(Files.readAllBytes(target)).isEqualTo(original);
    }

    @Test void failedWriteOnlyCleansFileCreatedByThatOperation() throws Exception {
        String key = "00000000-0000-4000-8000-000000000001.png";
        Path unrelated = root.resolve("images/unrelated"); Files.writeString(unrelated, "keep");
        var target = new LocalImageStorageService(root.resolve("images"), format -> key);
        try (var image = valid()) {
            // Simulate storage-side staging damage after validation; length mismatch follows a partial write.
            Files.write(image.path(), new byte[] {1});
            assertThatThrownBy(() -> target.store(image)).isInstanceOf(ImageStorageException.class);
            assertThat(root.resolve("images").resolve(key)).doesNotExist();
        }
        assertThat(Files.readString(unrelated)).isEqualTo("keep");
        try (var next = valid()) { }
    }

    @Test void closeIsIdempotentEvenWhenUnderlyingCloseFails() {
        AtomicInteger closes = new AtomicInteger();
        var content = new ImageContent(new ByteArrayInputStream(new byte[] {1}) {
            @Override public void close() throws IOException { closes.incrementAndGet(); throw new IOException("sensitive"); }
        }, "image/png", 1);
        assertThatThrownBy(content::close).isInstanceOf(ImageStorageException.class).hasMessageNotContaining("sensitive");
        content.close(); assertThat(closes).hasValue(1);
    }

    @Test void sourceOpenFailureClosesDestinationAndCleansOnlyOwnedFile() throws Exception {
        String key = "00000000-0000-4000-8000-000000000002.png";
        var target = new LocalImageStorageService(root.resolve("images"), format -> key);
        Path unrelated = root.resolve("images/unrelated"); Files.writeString(unrelated, "keep");
        try (var image = valid()) {
            Files.delete(image.path()); // Forces real IOException after CREATE_NEW succeeds.
            assertThatThrownBy(() -> target.store(image)).isInstanceOf(ImageStorageException.class);
            assertThat(root.resolve("images").resolve(key)).doesNotExist();
        }
        try (var files = Files.list(root.resolve("temp"))) { assertThat(files.toList()).isEmpty(); }
        assertThat(Files.readString(unrelated)).isEqualTo("keep");
        try (var recovered = valid()) { assertThat(recovered.path()).exists(); }
    }

    @Test void validatedImageCleanupFailureStillReleasesCapacityExactlyOnce() throws Exception {
        var image = valid(); Path path = image.path();
        Files.delete(path); Files.createDirectory(path); Files.writeString(path.resolve("blocker"), "x");
        assertThatThrownBy(image::close).isInstanceOf(ImageStorageException.class);
        image.close();
        try (var next = valid()) {
            assertThatThrownBy(this::valid).isInstanceOf(ImageStorageException.class);
        }
        Files.delete(path.resolve("blocker")); Files.delete(path);
    }

    @Test void closedStagingCannotBeStored() throws Exception {
        var image = valid(); image.close();
        assertThatThrownBy(() -> storage.store(image)).isInstanceOf(IllegalStateException.class);
        try (var files = Files.list(root.resolve("images"))) { assertThat(files.toList()).isEmpty(); }
    }

    @Test void invalidRootsAndStoredFileLengthsAreInternalFailures() throws Exception {
        Path file = root.resolve("file"); Files.writeString(file, "x");
        assertThatThrownBy(() -> new LocalImageStorageService(file)).isInstanceOf(ImageStorageException.class);
        String key = ImageKey.create(ImageFormat.PNG); Files.createFile(root.resolve("images").resolve(key));
        assertThatThrownBy(() -> storage.open(key)).isInstanceOfSatisfying(ImageStorageException.class,
                e -> assertThat(e.reason()).isEqualTo(ImageStorageException.Reason.FAILURE));
    }

    @Test void rejectsSymbolicLinksInRootsAncestorsAndObjects() throws Exception {
        Path outside = Files.createDirectory(root.resolve("outside"));
        Path link = root.resolve("link");
        try { Files.createSymbolicLink(link, outside); }
        catch (IOException | UnsupportedOperationException | SecurityException exception) {
            assumeTrue(false, "Platform does not permit symbolic link creation");
        }
        assertThatThrownBy(() -> new LocalImageStorageService(link)).isInstanceOf(ImageStorageException.class);
        assertThatThrownBy(() -> new ImageValidator(link.resolve("child"), 1)).isInstanceOf(ImageStorageException.class);
        Path original = outside.resolve("keep"); Files.writeString(original, "keep");
        String key = ImageKey.create(ImageFormat.PNG);
        Path object = root.resolve("images").resolve(key); Files.createSymbolicLink(object, original);
        assertThatThrownBy(() -> storage.open(key)).isInstanceOf(ImageStorageException.class);
        assertThatThrownBy(() -> storage.delete(key)).isInstanceOf(ImageStorageException.class);
        var colliding = new LocalImageStorageService(root.resolve("images"), format -> key);
        try (var image = valid()) { assertThatThrownBy(() -> colliding.store(image)).isInstanceOf(ImageStorageException.class); }
        assertThat(Files.isSymbolicLink(object)).isTrue();
        assertThat(Files.readString(original)).isEqualTo("keep");
    }

    private ValidatedImage valid() throws IOException {
        return validator.validate(new ByteArrayInputStream(ImageTestFixtures.png(1, 1)), "image/png");
    }
}
