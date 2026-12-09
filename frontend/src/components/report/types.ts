export type Coordinates = {
    latitude: number
    longitude: number
}

// The photo and what was known when it was taken. url is a local object URL for previews;
// whoever replaces or drops the photo revokes it.
export type ReportPhoto = {
    file: File
    url: string
    takenAt: string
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
