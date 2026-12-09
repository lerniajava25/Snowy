package se.lernia.snowy.image;

import java.io.ByteArrayInputStream;
import java.nio.file.*;
import javax.imageio.ImageIO;
import javax.imageio.metadata.IIOMetadataNode;
import javax.imageio.stream.FileImageInputStream;

/** Small bounded-heap process, launched by ImageCompatibilityTests, never part of production. */
public final class ImageMetadataProbe {
    public static void main(String[] args) throws Exception {
        Path root = Path.of(args[0]);
        var validator = new ImageValidator(root.resolve("staging"), 1);
        for (boolean indexed : new boolean[] {false, true}) {
            byte[] bytes = ImageTestFixtures.compressedTextPng(indexed);
            if (bytes.length >= 1_000_000) throw new AssertionError("Fixture is not bounded");
            try (var validated = validator.validate(new ByteArrayInputStream(bytes), "image/png")) {
                if (!java.util.Arrays.equals(bytes, Files.readAllBytes(validated.path()))) throw new AssertionError("Bytes changed");
                // Inspect actual installed PNG reader behavior, including the palette path.
                try (var input = new FileImageInputStream(validated.path().toFile())) {
                    var reader = ImageIO.getImageReaders(input).next();
                    try {
                        reader.setInput(input, false, true);
                        if (reader.getWidth(0) != 1 || reader.getHeight(0) != 1) throw new AssertionError("Dimensions changed");
                        var decoded = reader.read(0); decoded.flush();
                        var tree = (IIOMetadataNode) reader.getImageMetadata(0).getAsTree("javax_imageio_png_1.0");
                        if (tree.getElementsByTagName("zTXtEntry").getLength() != 0
                                || tree.getElementsByTagName("iTXtEntry").getLength() != 0) {
                            throw new AssertionError("Compressed text was accumulated");
                        }
                    } finally { reader.dispose(); }
                }
            }
        }
        try (var files = Files.list(root.resolve("staging"))) {
            if (files.findAny().isPresent()) throw new AssertionError("Staging leaked");
        }
        System.out.println("PNG_METADATA_PROBE_OK: RGB and indexed PNG, 256 MiB text each, no retained text, original bytes preserved");
    }
}
