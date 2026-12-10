package se.lernia.snowy.image;

import java.io.IOException;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.nio.file.attribute.BasicFileAttributes;

/** Ancestors must remain under trusted OS ownership throughout the application's lifetime. */
final class PrivateImageDirectory {
    private PrivateImageDirectory() { }

    static Path prepare(Path configured) {
        if (configured == null) throw failure();
        Path root = configured.toAbsolutePath().normalize();
        try {
            checkAncestors(root);
            if (!Files.exists(root, LinkOption.NOFOLLOW_LINKS)) {
                if (root.getFileSystem().supportedFileAttributeViews().contains("posix")) {
                    Files.createDirectories(root, PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));
                } else Files.createDirectories(root);
            }
            check(root);
            return root;
        } catch (IOException | SecurityException exception) { throw failure(); }
    }

    static void check(Path root) {
        checkAncestors(root);
        if (!Files.isDirectory(root, LinkOption.NOFOLLOW_LINKS) || !Files.isWritable(root)) throw failure();
    }

    private static void checkAncestors(Path path) {
        for (Path current = path; current != null; current = current.getParent()) {
            if (Files.isSymbolicLink(current)) throw failure();
            if (Files.exists(current, LinkOption.NOFOLLOW_LINKS)) {
                try {
                    if (Files.readAttributes(current, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS).isOther()) {
                        throw failure();
                    }
                } catch (IOException exception) { throw failure(); }
            }
        }
    }

    private static ImageStorageException failure() {
        return new ImageStorageException(ImageStorageException.Reason.FAILURE);
    }
}
