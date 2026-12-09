package se.lernia.snowy.image;

import java.io.*;
import java.nio.file.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.core.exception.SdkClientException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.AbortableInputStream;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.any;

class S3ImageStorageServiceTests {
    @TempDir Path root;
    private final S3Client client = mock(S3Client.class);
    private final String key = "00000000-0000-4000-8000-000000000000.png";
    private final S3ImageStorageService storage = new S3ImageStorageService(client, "images", format -> key);

    private ValidatedImage image() throws IOException {
        return new ImageValidator(root.resolve("temp"), 1)
                .validate(new ByteArrayInputStream(ImageTestFixtures.png(2, 3)), "image/png");
    }

    @Test void storesOriginalBytesAndLeavesStagingOwnershipWithCaller() throws Exception {
        Path staged;
        try (var image = image()) {
            staged = image.path();
            when(client.putObject(any(PutObjectRequest.class), any(RequestBody.class))).thenAnswer(call -> {
                PutObjectRequest request = call.getArgument(0);
                assertThat(request.ifNoneMatch()).isEqualTo("*");
                assertThat(request.acl()).isNull();
                assertThat(request.bucket()).isEqualTo("images");
                assertThat(request.contentType()).isEqualTo("image/png");
                RequestBody body = call.getArgument(1);
                try (var input = body.contentStreamProvider().newStream()) {
                    assertThat(input.readAllBytes()).isEqualTo(Files.readAllBytes(staged));
                }
                return PutObjectResponse.builder().build();
            });
            assertThat(storage.store(image)).isEqualTo(new StoredImage(key, "image/png", image.contentLength()));
            assertThat(staged).exists();
        }
        assertThat(staged).doesNotExist();
    }

    @ParameterizedTest @ValueSource(ints = {409, 412, 403, 500})
    void failedUploadNeverDeletesAnything(int status) throws Exception {
        when(client.putObject(any(PutObjectRequest.class), any(RequestBody.class)))
                .thenThrow(S3Exception.builder().statusCode(status).message("sensitive").build());
        assertFailedUploadCleanup();
    }

    @Test void ambiguousNetworkFailureNeverDeletesAnything() throws Exception {
        when(client.putObject(any(PutObjectRequest.class), any(RequestBody.class)))
                .thenThrow(SdkClientException.create("sensitive"));
        assertFailedUploadCleanup();
    }

    private void assertFailedUploadCleanup() throws Exception {
        Path staged;
        try (var image = image()) {
            staged = image.path();
            failure(() -> storage.store(image), ImageStorageException.Reason.FAILURE);
            assertThat(staged).exists();
        }
        assertThat(staged).doesNotExist();
        verify(client, never()).deleteObject(any(DeleteObjectRequest.class));
    }

    @Test void rejectsChangedStagingLengthBeforeUploading() throws Exception {
        try (var image = image()) {
            Files.write(image.path(), new byte[] {1});
            failure(() -> storage.store(image), ImageStorageException.Reason.FAILURE);
        }
        verifyNoInteractions(client);
    }

    @Test void openTransfersStreamAndCloseReleasesItExactlyOnce() throws Exception {
        var source = spy(new ByteArrayInputStream(new byte[] {1, 2}));
        var response = new ResponseInputStream<>(GetObjectResponse.builder().contentLength(2L).build(),
                AbortableInputStream.create(source));
        when(client.getObject(any(GetObjectRequest.class))).thenReturn(response);
        var content = storage.open(key);
        assertThat(content.mediaType()).isEqualTo("image/png");
        assertThat(content.contentLength()).isEqualTo(2);
        assertThat(content.stream().readAllBytes()).containsExactly(1, 2);
        content.close(); content.close();
        verify(source, times(1)).close();
    }

    @Test void invalidResponseLengthAbortsStream() {
        ResponseInputStream<GetObjectResponse> response = spy(new ResponseInputStream<>(
                GetObjectResponse.builder().contentLength(0L).build(),
                AbortableInputStream.create(new ByteArrayInputStream(new byte[0]))));
        when(response.response()).thenReturn(GetObjectResponse.builder().contentLength(0L).build());
        when(client.getObject(any(GetObjectRequest.class))).thenReturn(response);
        failure(() -> storage.open(key), ImageStorageException.Reason.FAILURE);
        verify(response).abort();
    }

    @Test void missingObjectsAndServiceFailuresAreMappedWithoutLeakingDetails() {
        when(client.getObject(any(GetObjectRequest.class)))
                .thenThrow(NoSuchKeyException.builder().message("sensitive").build())
                .thenThrow(S3Exception.builder().statusCode(403).message("sensitive").build());
        failure(() -> storage.open(key), ImageStorageException.Reason.MISSING);
        failure(() -> storage.open(key), ImageStorageException.Reason.FAILURE);
        when(client.deleteObject(any(DeleteObjectRequest.class)))
                .thenReturn(DeleteObjectResponse.builder().build())
                .thenThrow(NoSuchKeyException.builder().build())
                .thenThrow(SdkClientException.create("sensitive"));
        storage.delete(key); storage.delete(key);
        failure(() -> storage.delete(key), ImageStorageException.Reason.FAILURE);
    }

    @Test void invalidKeysNeverReachS3() {
        failure(() -> storage.open("../image.png"), ImageStorageException.Reason.FAILURE);
        failure(() -> storage.delete("../image.png"), ImageStorageException.Reason.FAILURE);
        verifyNoInteractions(client);
    }

    private void failure(org.assertj.core.api.ThrowableAssert.ThrowingCallable operation, ImageStorageException.Reason reason) {
        assertThatThrownBy(operation).isInstanceOfSatisfying(ImageStorageException.class,
                error -> assertThat(error.reason()).isEqualTo(reason)).hasMessageNotContaining("sensitive");
    }
}
