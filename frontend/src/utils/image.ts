export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

// Scales the photo so the longest side is at most maxSide pixels and re-encodes it as JPEG.
// Keeps uploads small on mobile networks. The camera's EXIF orientation is applied, so the
// result is upright. Transparent areas (PNG/WebP) become white instead of black.
// Throws if the browser cannot decode the file.
export async function toResizedJpeg(file: File, maxSide = 1600, quality = 0.85): Promise<File> {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    const width = Math.round(bitmap.width * scale)
    const height = Math.round(bitmap.height * scale)
    return encodeJpeg(bitmap, { x: 0, y: 0, width: bitmap.width, height: bitmap.height }, width, height, quality, 'matning.jpg')
}

// Crops the centre square, at most side × side pixels (never enlarged), for a profile picture.
// Otherwise like toResizedJpeg.
export async function toSquareJpeg(file: File, side = 512, quality = 0.85): Promise<File> {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const crop = Math.min(bitmap.width, bitmap.height)
    const source = { x: (bitmap.width - crop) / 2, y: (bitmap.height - crop) / 2, width: crop, height: crop }
    const size = Math.min(side, crop)
    return encodeJpeg(bitmap, source, size, size, quality, 'profilbild.jpg')
}

type Area = { x: number; y: number; width: number; height: number }

// Draws one area of the bitmap at the given size and encodes it. Closes the bitmap.
async function encodeJpeg(
    bitmap: ImageBitmap,
    source: Area,
    width: number,
    height: number,
    quality: number,
    name: string,
): Promise<File> {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) {
        bitmap.close()
        throw new Error('Canvas is not available')
    }
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.drawImage(bitmap, source.x, source.y, source.width, source.height, 0, 0, width, height)
    bitmap.close()

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!blob) {
        throw new Error('Could not encode JPEG')
    }
    return new File([blob], name, { type: 'image/jpeg' })
}
