package se.lernia.snowy.image;

import java.util.UUID;
import java.util.regex.Pattern;

final class ImageKey {
    private static final Pattern VALID = Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.(jpg|png|webp)");

    private ImageKey() { }
    static String create(ImageFormat format) { return UUID.randomUUID() + format.suffix(); }
    static ImageFormat format(String key) {
        if (key == null || !VALID.matcher(key).matches()) {
            throw new ImageStorageException(ImageStorageException.Reason.FAILURE);
        }
        for (ImageFormat format : ImageFormat.values()) if (key.endsWith(format.suffix())) return format;
        throw new ImageStorageException(ImageStorageException.Reason.FAILURE);
    }
}
