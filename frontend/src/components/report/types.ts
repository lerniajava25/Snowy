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

export function isValidCoordinates(position: Coordinates | null): position is Coordinates {
    return (
        position !== null &&
        Number.isFinite(position.latitude) &&
        Number.isFinite(position.longitude) &&
        Math.abs(position.latitude) <= 90 &&
        Math.abs(position.longitude) <= 180
    )
}
