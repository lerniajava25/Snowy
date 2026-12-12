package se.lernia.snowy.image;

import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.file.Path;
import java.nio.charset.StandardCharsets;
import java.util.zip.CRC32;
import java.util.Set;
import javax.imageio.ImageIO;
import javax.imageio.stream.FileImageInputStream;

/** Container boundaries only; pixel decoding remains the ImageIO reader's responsibility. */
final class ImageStructureValidator {
    private static final Set<String> PNG_CRITICAL_CHUNKS = Set.of("IHDR", "PLTE", "IDAT", "IEND");
    ImageFormat validate(Path path) throws IOException {
        try (RandomAccessFile file = new RandomAccessFile(path.toFile(), "r")) {
            if (file.length() < 2) throw invalid();
            int first = file.readUnsignedShort();
            file.seek(0);
            if (first == 0xffd8) { jpeg(file); return ImageFormat.JPEG; }
            if (file.length() >= 8 && file.readLong() == 0x89504e470d0a1a0aL) {
                png(file); return ImageFormat.PNG;
            }
            file.seek(0);
            if (file.length() >= 12 && file.readInt() == 0x52494646) {
                long length = littleUnsignedInt(file);
                if (file.readInt() == 0x57454250) {
                    webp(file, length); return ImageFormat.WEBP;
                }
            }
            // Known other formats are unsupported; arbitrary data is not a valid image.
            file.seek(0);
            byte[] signature = new byte[(int) Math.min(12, file.length())];
            file.readFully(signature);
            String header = new String(signature, StandardCharsets.ISO_8859_1);
            if (header.startsWith("GIF8") || header.startsWith("BM")
                    || header.startsWith("II") || header.startsWith("MM")
                    || header.contains("ftyp")) {
                throw new ImageValidationException(ImageValidationException.Reason.UNSUPPORTED);
            }
            // Reader SPI identification inspects the already bounded file without decoding
            // pixels or loading metadata. Keep corrupt supported formats classified as invalid.
            try (var input = new FileImageInputStream(path.toFile())) {
                var readers = ImageIO.getImageReaders(input);
                if (readers.hasNext()) {
                    var reader = readers.next();
                    try {
                        String name = reader.getFormatName();
                        boolean supported = name.equalsIgnoreCase("jpeg") || name.equalsIgnoreCase("png")
                                || name.equalsIgnoreCase("webp");
                        if (!supported) throw new ImageValidationException(ImageValidationException.Reason.UNSUPPORTED);
                    } finally { reader.dispose(); }
                }
            }
            throw invalid();
        }
    }

    private void png(RandomAccessFile file) throws IOException {
        boolean header = false, data = false;
        byte[] buffer = new byte[8192];
        while (file.getFilePointer() < file.length()) {
            requireRemaining(file, 12);
            long length = Integer.toUnsignedLong(file.readInt());
            byte[] type = new byte[4];
            file.readFully(type);
            String name = new String(type, StandardCharsets.US_ASCII);
            if ((type[0] & 0x20) == 0 && !PNG_CRITICAL_CHUNKS.contains(name)) throw invalid();
            if (!header && (!name.equals("IHDR") || length != 13)) throw invalid();
            if (name.equals("acTL") || name.equals("fcTL") || name.equals("fdAT")) throw invalid();
            if (name.equals("IHDR")) {
                if (header || length != 13) throw invalid();
                header = true;
            }
            if (name.equals("IDAT")) data = true;
            requireRemaining(file, length + 4);
            CRC32 crc = new CRC32();
            crc.update(type);
            long remaining = length;
            while (remaining > 0) {
                int count = (int) Math.min(buffer.length, remaining);
                file.readFully(buffer, 0, count);
                crc.update(buffer, 0, count);
                remaining -= count;
            }
            if (Integer.toUnsignedLong(file.readInt()) != crc.getValue()) throw invalid();
            if (name.equals("IEND")) {
                if (length != 0 || !data || file.getFilePointer() != file.length()) throw invalid();
                return;
            }
        }
        throw invalid();
    }

    private void webp(RandomAccessFile file, long length) throws IOException {
        if (length + 8 != file.length()) throw invalid();
        boolean pixels = false, extended = false;
        while (file.getFilePointer() < file.length()) {
            requireRemaining(file, 8);
            int type = file.readInt();
            long size = littleUnsignedInt(file);
            long end = file.getFilePointer() + size + (size & 1);
            requireRemaining(file, size + (size & 1));
            if (type == 0x414e494d || type == 0x414e4d46) throw invalid(); // ANIM, ANMF
            if (type == 0x56503858) { // VP8X
                if (extended || pixels || size != 10 || file.getFilePointer() != 20) throw invalid();
                extended = true;
                if ((file.readUnsignedByte() & 2) != 0) throw invalid();
            }
            if (type == 0x56503820 || type == 0x5650384c) { // VP8, VP8L
                if (pixels || size == 0) throw invalid();
                pixels = true;
            }
            file.seek(end);
        }
        if (!pixels) throw invalid();
    }

    private void jpeg(RandomAccessFile file) throws IOException {
        file.seek(2);
        boolean scan = false;
        while (file.getFilePointer() < file.length()) {
            if (file.readUnsignedByte() != 0xff) throw invalid();
            int marker;
            do { marker = file.readUnsignedByte(); } while (marker == 0xff);
            if (marker == 0xd9) {
                if (!scan || file.getFilePointer() != file.length()) throw invalid();
                return;
            }
            if (marker == 0 || marker == 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) throw invalid();
            if (marker == 0x01) continue;
            requireRemaining(file, 2);
            int length = file.readUnsignedShort();
            if (length < 2) throw invalid();
            requireRemaining(file, length - 2);
            file.seek(file.getFilePointer() + length - 2);
            if (marker == 0xda) {
                scan = true;
                skipJpegScan(file);
            }
        }
        throw invalid();
    }

    private void skipJpegScan(RandomAccessFile file) throws IOException {
        byte[] buffer = new byte[8192];
        long markerStart = -1;
        while (true) {
            long start = file.getFilePointer();
            int count = file.read(buffer);
            if (count < 0) throw invalid();
            for (int i = 0; i < count; i++) {
                int value = buffer[i] & 255;
                if (markerStart >= 0) {
                    if (value == 0xff) continue;
                    if (value == 0 || (value >= 0xd0 && value <= 0xd7)) markerStart = -1;
                    else { file.seek(markerStart); return; }
                } else if (value == 0xff) markerStart = start + i;
            }
        }
    }

    private static long littleUnsignedInt(RandomAccessFile file) throws IOException {
        return Integer.toUnsignedLong(Integer.reverseBytes(file.readInt()));
    }
    private static void requireRemaining(RandomAccessFile file, long length) throws IOException {
        if (length < 0 || length > file.length() - file.getFilePointer()) throw invalid();
    }
    private static ImageValidationException invalid() {
        return new ImageValidationException(ImageValidationException.Reason.INVALID);
    }
}
