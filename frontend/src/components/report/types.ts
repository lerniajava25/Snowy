export type Coordinates = {
    latitude: number
    longitude: number
}

// Where the photo came from. A gallery picture can be old and taken elsewhere, so it never gets
// the current time and position; the user chooses the position in the summary.
export type PhotoSource = 'camera' | 'gallery'

// The photo and what was known when it was taken. url is a local object URL for previews;
// whoever replaces or drops the photo revokes it.
export type ReportPhoto = {
    file: File
    url: string
    source: PhotoSource
    // When the photo was chosen; shown only for camera photos.
    takenAt: string
    // Always null for gallery photos.
    position: Coordinates | null
    // Metres, from the device.
    accuracy: number | null
}

// "Annat": the API only stores the fixed SurfaceType values, so an own description is sent as UNKNOWN
// with the text at the start of the report description.
export const MAX_SURFACE_OTHER_LENGTH = 50

// "Grus" -> "Väglag: Grus." The comment, if any, follows after a space.
export function surfaceOtherPrefix(other: string): string {
    return `Väglag: ${other.trim()}.`
}

export function isValidCoordinates(position: Coordinates | null): position is Coordinates {
    return (
        position !== null &&
        Number.isFinite(position.latitude) &&
        Number.isFinite(position.longitude) &&
        Math.abs(position.latitude) <= 90 &&
        Math.abs(position.longitude) <= 180
    )
}
