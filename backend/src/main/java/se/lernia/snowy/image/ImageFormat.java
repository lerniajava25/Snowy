package se.lernia.snowy.image;

import java.util.Locale;

public enum ImageFormat {
    JPEG("image/jpeg", ".jpg"), PNG("image/png", ".png"), WEBP("image/webp", ".webp");

    private final String mediaType;
    private final String suffix;

    ImageFormat(String mediaType, String suffix) {
        this.mediaType = mediaType;
        this.suffix = suffix;
    }

    public String mediaType() { return mediaType; }
    public String suffix() { return suffix; }

    static ImageFormat declared(String value) {
        // Media type tokens are case-insensitive; parameters do not identify the image format.
        String type = value == null ? "" : value.split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
        for (ImageFormat format : values()) if (format.mediaType.equals(type)) return format;
        throw new ImageValidationException(ImageValidationException.Reason.UNSUPPORTED);
    }
}
