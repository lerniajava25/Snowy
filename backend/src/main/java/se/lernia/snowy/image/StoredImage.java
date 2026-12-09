package se.lernia.snowy.image;

/** Internal storage metadata, never an API response. */
public record StoredImage(String key, String mediaType, long contentLength) { }
