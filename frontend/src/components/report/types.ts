import type { SurfaceType } from '../../types/api'
import { surfaceChoiceLabels, surfaceTypeLabels } from '../../types/labels'
import { codePointLength } from '../../utils/text'

export type Coordinates = {
    latitude: number
    longitude: number
}

// Where the photo came from. A gallery picture can be old and taken elsewhere, so it never gets
// the current position; the user chooses the position in the summary.
export type PhotoSource = 'camera' | 'gallery'

// The photo and what was known when it was taken. url is a local object URL for previews;
// whoever replaces or drops the photo revokes it.
export type ReportPhoto = {
    file: File
    url: string
    source: PhotoSource
    // Always null for gallery photos.
    position: Coordinates | null
    // Metres, from the device.
    accuracy: number | null
}

// "Annat": the API only stores the fixed SurfaceType values, so an own description is sent as UNKNOWN
// with the text at the start of the report description.
export const MAX_SURFACE_OTHER_LENGTH = 50

const SURFACE_OTHER_START = 'Väglag:\n'
// Reports sent before the text got its own line: "Väglag: Grus. Vid bron".
const LEGACY_SURFACE_OTHER_START = 'Väglag: '

// Contract: a report description is at most 1000 characters.
export const MAX_COMMENT_LENGTH = 1000

// "Grus" -> "Väglag:" and "Grus" on lines of their own. The text comes from a one-line field, so the line
// break after it always ends it, whatever punctuation it has.
export function surfaceOtherPrefix(other: string): string {
    return `${SURFACE_OTHER_START}${other.trim()}`
}

// The description to send; '' means none. otherPrefix is '' unless the surface is "Annat".
export function buildDescription(otherPrefix: string, comment: string): string {
    return [otherPrefix, comment].filter(Boolean).join('\n')
}

// Characters left for the comment: an "Annat" description (otherPrefix, or '') shares the 1000 characters.
export function commentLimitWith(otherPrefix: string): number {
    return MAX_COMMENT_LENGTH - (otherPrefix ? codePointLength(otherPrefix) + 1 : 0)
}

// The reverse of buildDescription. For UNKNOWN, and for a surface that is not confirmed (any more): the "Annat" text
// stays in the description when the image is replaced. With any other surface the whole description is the comment.
// Without a surface only the current format counts: its "Väglag:" line on its own is a marker nobody types in a
// comment, while "Väglag: halt." could just as well be the user's own words.
export function splitDescription(report: { surfaceType: SurfaceType | null; description: string | null }): {
    other: string
    comment: string
} {
    const description = report.description ?? ''
    const whole = { other: '', comment: description }
    if (report.surfaceType !== 'UNKNOWN' && report.surfaceType !== null) return whole
    if (report.surfaceType === 'UNKNOWN' && description.startsWith(LEGACY_SURFACE_OTHER_START)) return splitLegacyDescription(description) ?? whole

    const match = /^Väglag:\n([^\n]+)(?:\n|$)/.exec(description)
    return match ? { other: match[1], comment: description.slice(match[0].length) } : whole
}

// "Väglag: Grus. Vid bron" -> "Grus" and "Vid bron". A period ended the text but could also be part of it, so
// this is null, and the description is kept whole, unless exactly one period can be the end.
function splitLegacyDescription(description: string): { other: string; comment: string } | null {
    const text = description.slice(LEGACY_SURFACE_OTHER_START.length)
    const firstLine = text.split('\n', 1)[0]
    const ends = [...text.matchAll(/\.(?= |$)/g)]
        .map((match) => match.index)
        .filter((index) => index > 0 && index <= MAX_SURFACE_OTHER_LENGTH && index < firstLine.length)
    return ends.length === 1 ? { other: text.slice(0, ends[0]), comment: text.slice(ends[0] + 2) } : null
}

// The user's confirmed surface as shown in lists: UNKNOWN with an own description from the report flow is
// "Annat"; a bare UNKNOWN keeps the neutral "Okänt". null when not confirmed. Never the AI suggestion.
export function confirmedSurfaceLabel(report: { surfaceType: SurfaceType | null; description: string | null }): string | null {
    if (!report.surfaceType) return null
    const starts = [SURFACE_OTHER_START, LEGACY_SURFACE_OTHER_START]
    if (report.surfaceType === 'UNKNOWN' && starts.some((start) => report.description?.startsWith(start))) {
        return surfaceChoiceLabels.UNKNOWN
    }
    return surfaceTypeLabels[report.surfaceType]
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
