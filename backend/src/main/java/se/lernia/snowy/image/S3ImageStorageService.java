package se.lernia.snowy.image;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.util.function.Function;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.*;

public final class S3ImageStorageService implements ImageStorageService {
    private final S3Client client;
    private final String bucket;
    private final Function<ImageFormat, String> keys;

    public S3ImageStorageService(S3Client client, String bucket) { this(client, bucket, ImageKey::create); }

    S3ImageStorageService(S3Client client, String bucket, Function<ImageFormat, String> keys) {
        this.client = client;
        this.bucket = bucket;
        this.keys = keys;
    }

    @Override public StoredImage store(ValidatedImage image) {
        String key = keys.apply(image.format());
        if (ImageKey.format(key) != image.format()) throw failure();
        if (image.contentLength() < 1 || image.contentLength() > ImageValidator.MAX_BYTES) throw failure();
        // Bounded by the existing 10 MB limit; repeatable bytes make SDK retries safe.
        try (var input = Files.newInputStream(image.path(), LinkOption.NOFOLLOW_LINKS)) {
            byte[] bytes = input.readNBytes((int) image.contentLength() + 1);
            if (bytes.length != image.contentLength()) throw failure();
            client.putObject(PutObjectRequest.builder().bucket(bucket).key(key)
                    .contentType(image.mediaType()).contentLength(image.contentLength()).ifNoneMatch("*").build(),
                    RequestBody.fromBytes(bytes));
            return new StoredImage(key, image.mediaType(), image.contentLength());
        } catch (IOException | SecurityException | SdkException exception) {
            // A failed response may follow a successful write. Never compensate with DELETE.
            throw failure();
        }
    }

    @Override public ImageContent open(String key) {
        ImageFormat format = ImageKey.format(key);
        try {
            var stream = client.getObject(GetObjectRequest.builder().bucket(bucket).key(key).build());
            boolean transferred = false;
            try {
                Long length = stream.response().contentLength();
                if (length == null || length < 1 || length > ImageValidator.MAX_BYTES) throw failure();
                var content = new ImageContent(stream, format.mediaType(), length);
                transferred = true;
                return content;
            } finally { if (!transferred) stream.abort(); }
        } catch (NoSuchKeyException exception) {
            throw new ImageStorageException(ImageStorageException.Reason.MISSING);
        } catch (SdkException exception) { throw failure(); }
    }

    @Override public void delete(String key) {
        ImageKey.format(key);
        try { client.deleteObject(DeleteObjectRequest.builder().bucket(bucket).key(key).build()); }
        catch (NoSuchKeyException exception) { /* Already absent. */ }
        catch (SdkException exception) { throw failure(); }
    }

    private static ImageStorageException failure() {
        return new ImageStorageException(ImageStorageException.Reason.FAILURE);
    }
}
