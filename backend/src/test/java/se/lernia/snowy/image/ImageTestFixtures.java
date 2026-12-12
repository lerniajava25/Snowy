package se.lernia.snowy.image;

import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.zip.CRC32;
import javax.imageio.ImageIO;

final class ImageTestFixtures {
    private ImageTestFixtures() { }

    static byte[] image(String format, int width, int height) throws IOException {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        try (var output = new ByteArrayOutputStream()) {
            if (!ImageIO.write(image, format, output)) throw new IllegalStateException("Fixture writer unavailable");
            return output.toByteArray();
        } finally { image.flush(); }
    }

    static byte[] png(int width, int height) throws IOException { return image("png", width, height); }

    static byte[] resource(String name) throws IOException {
        try (InputStream input = ImageTestFixtures.class.getResourceAsStream("/images/" + name)) {
            if (input == null) throw new IllegalStateException("Missing image fixture");
            return input.readAllBytes(); // Small, trusted test resource, never request input.
        }
    }

    static byte[] pngChunk(String type, byte[] data) throws IOException {
        try (var bytes = new ByteArrayOutputStream(); var output = new DataOutputStream(bytes)) {
            byte[] name = type.getBytes(StandardCharsets.US_ASCII);
            CRC32 crc = new CRC32(); crc.update(name); crc.update(data);
            output.writeInt(data.length); output.write(name); output.write(data); output.writeInt((int) crc.getValue());
            return bytes.toByteArray();
        }
    }

    static byte[] insertPngChunk(byte[] png, String name, byte[] data) throws IOException {
        try (var output = new ByteArrayOutputStream()) {
            output.write(png, 0, 33);
            output.write(pngChunk(name, data));
            output.write(png, 33, png.length - 33);
            return output.toByteArray();
        }
    }

    static byte[] sizedPng(int size) throws IOException {
        byte[] image = png(1, 1);
        // Legal private ancillary chunk; CRC is correct and bytes are inside the PNG container.
        return insertPngChunk(image, "snOw", new byte[size - image.length - 12]);
    }

    static byte[] headerDimensions(int width, int height) throws IOException {
        byte[] image = png(1, 1);
        byte[] header = java.util.Arrays.copyOfRange(image, 16, 29);
        ByteBuffer.wrap(header).putInt(width).putInt(height);
        byte[] chunk = pngChunk("IHDR", header);
        System.arraycopy(chunk, 0, image, 8, chunk.length);
        return image;
    }

    static byte[] webpChunk(String name, byte[] data) throws IOException {
        try (var output = new ByteArrayOutputStream()) {
            output.write(name.getBytes(StandardCharsets.US_ASCII));
            output.write(ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(data.length).array());
            output.write(data);
            if ((data.length & 1) != 0) output.write(0);
            return output.toByteArray();
        }
    }

    static byte[] compressedTextPng(boolean indexed) throws IOException {
        BufferedImage image = new BufferedImage(1, 1, indexed ? BufferedImage.TYPE_BYTE_INDEXED : BufferedImage.TYPE_INT_RGB);
        byte[] png;
        try (var bytes = new ByteArrayOutputStream()) {
            ImageIO.write(image, "png", bytes); png = bytes.toByteArray();
        } finally { image.flush(); }
        byte[] text = new byte[128 * 1024]; java.util.Arrays.fill(text, (byte) 'a');
        byte[] compressed;
        try (var bytes = new ByteArrayOutputStream()) {
            try (var deflater = new java.util.zip.DeflaterOutputStream(bytes)) { deflater.write(text); }
            compressed = bytes.toByteArray();
        }
        var ztext = new ByteArrayOutputStream(); ztext.write(new byte[] {'n',0,0}); ztext.write(compressed);
        var itext = new ByteArrayOutputStream(); itext.write(new byte[] {'n',0,1,0,0,0}); itext.write(compressed);
        byte[] zchunk = pngChunk("zTXt", ztext.toByteArray()), ichunk = pngChunk("iTXt", itext.toByteArray());
        try (var result = new ByteArrayOutputStream()) {
            result.write(png, 0, 33);
            // < 1 MB input; retaining decoded text would require at least 256 MB.
            for (int i = 0; i < 1024; i++) { result.write(zchunk); result.write(ichunk); }
            result.write(png, 33, png.length - 33);
            return result.toByteArray();
        }
    }

    static byte[] jpegWithMetadata(boolean progressive) throws IOException {
        var image = new BufferedImage(16, 12, BufferedImage.TYPE_INT_RGB);
        var writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        byte[] jpeg;
        try (var bytes = new ByteArrayOutputStream(); var output = new javax.imageio.stream.MemoryCacheImageOutputStream(bytes)) {
            writer.setOutput(output);
            var param = writer.getDefaultWriteParam();
            param.setProgressiveMode(progressive ? javax.imageio.ImageWriteParam.MODE_DEFAULT : javax.imageio.ImageWriteParam.MODE_DISABLED);
            writer.write(null, new javax.imageio.IIOImage(image, null, null), param);
            output.flush(); jpeg = bytes.toByteArray();
        } finally { writer.dispose(); image.flush(); }
        // Ordinary little-endian EXIF IFD with orientation 6, followed by a single-part sRGB ICC profile.
        byte[] exif = new byte[] {'E','x','i','f',0,0,'I','I',42,0,8,0,0,0,1,0,0x12,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0};
        var icc = new ByteArrayOutputStream();
        icc.write("ICC_PROFILE\0".getBytes(StandardCharsets.US_ASCII)); icc.write(1); icc.write(1);
        icc.write(java.awt.color.ICC_Profile.getInstance(java.awt.color.ColorSpace.CS_sRGB).getData());
        // Keep JFIF APP0 first. All lengths are derived from the JDK-generated fixture.
        int insertion = 4 + ((jpeg[4] & 255) << 8 | (jpeg[5] & 255));
        try (var bytes = new ByteArrayOutputStream(); var output = new DataOutputStream(bytes)) {
            output.write(jpeg, 0, insertion);
            output.writeShort(0xffe1); output.writeShort(exif.length + 2); output.write(exif);
            output.writeShort(0xffe2); output.writeShort(icc.size() + 2); output.write(icc.toByteArray());
            output.write(jpeg, insertion, jpeg.length - insertion);
            return bytes.toByteArray();
        }
    }

    static byte[] profiledTransparentWebp() throws IOException {
        byte[] webp = resource("transparent.webp");
        if (!new String(webp, 12, 4, StandardCharsets.US_ASCII).equals("VP8X")) throw new IllegalStateException("Expected extended fixture");
        webp[20] |= 0x20; // ICCP flag, leaving alpha enabled.
        byte[] icc = webpChunk("ICCP", java.awt.color.ICC_Profile.getInstance(java.awt.color.ColorSpace.CS_sRGB).getData());
        try (var bytes = new ByteArrayOutputStream()) {
            bytes.write(webp, 0, 30); bytes.write(icc); bytes.write(webp, 30, webp.length - 30);
            byte[] result = bytes.toByteArray();
            ByteBuffer.wrap(result, 4, 4).order(ByteOrder.LITTLE_ENDIAN).putInt(result.length - 8);
            return result;
        }
    }
}
