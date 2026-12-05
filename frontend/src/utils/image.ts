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
    context.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!blob) {
        throw new Error('Could not encode JPEG')
    }
    return new File([blob], 'matning.jpg', { type: 'image/jpeg' })
}
