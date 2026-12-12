package se.lernia.snowy.image;

public interface ImageStorageService {
    StoredImage store(ValidatedImage image);
    ImageContent open(String key);
    void delete(String key);
}
