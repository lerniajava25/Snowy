import type { ReportResponse, SurfaceType, UpdateReportRequest } from '../../types/api'
import { parseSnowDepthCm } from '../../utils/snowDepth'
import { buildDescription, splitDescription, surfaceOtherPrefix, type Coordinates } from './types'

// What the edit form of a sent report holds. The "Annat" text and the comment are separate fields here
// but share the report's description.
export type ReportDraft = {
    position: Coordinates
    depthText: string
    surface: SurfaceType | null
    other: string
    comment: string
}

export type ReportChanges = {
    // The fields to PATCH; empty when only the surface changed.
    patch: Omit<UpdateReportRequest, 'version'>
    // The new surface to confirm, or null when it is unchanged.
    surface: SurfaceType | null
    changed: boolean
}

export function toDraft(report: ReportResponse): ReportDraft {
    return {
        position: { latitude: report.latitude, longitude: report.longitude },
        // Older reports may have decimals; they are shown as they are, never rounded.
        depthText: String(report.snowDepthCm).replace('.', ','),
        surface: report.surfaceType,
        ...splitDescription(report),
    }
}

// Without a chosen surface, an "Annat" text that is already in the description is kept as it is.
export function draftOtherPrefix(draft: ReportDraft): string {
    return (draft.surface === 'UNKNOWN' || draft.surface === null) && draft.other.trim() ? surfaceOtherPrefix(draft.other) : ''
}

// The description to save, built like in the report flow. '' means none.
export function draftDescription(draft: ReportDraft): string {
    return buildDescription(draftOtherPrefix(draft), draft.comment)
}

export function isDepthChanged(draft: ReportDraft, report: ReportResponse): boolean {
    const depth = parseSnowDepthCm(draft.depthText)
    return depth.valid ? depth.cm !== report.snowDepthCm : draft.depthText !== toDraft(report).depthText
}

// "05" and "5" are the same depth; text that is not a valid depth is compared as it is.
function isSameDepth(a: string, b: string): boolean {
    const first = parseSnowDepthCm(a)
    const second = parseSnowDepthCm(b)
    return first.valid && second.valid ? first.cm === second.cm : a === b
}

// Only what differs from the saved report. An invalid depth counts as changed but is never in the patch.
export function draftChanges(draft: ReportDraft, report: ReportResponse): ReportChanges {
    const patch: ReportChanges['patch'] = {}
    const depth = parseSnowDepthCm(draft.depthText)
    const depthChanged = isDepthChanged(draft, report)
    const description = draftDescription(draft)

    if (draft.position.latitude !== report.latitude || draft.position.longitude !== report.longitude) {
        patch.latitude = draft.position.latitude
        patch.longitude = draft.position.longitude
    }
    if (depthChanged && depth.valid) patch.snowDepthCm = depth.cm
    if (description !== draftDescription(toDraft(report))) patch.description = description || null

    const surface = draft.surface !== report.surfaceType ? draft.surface : null
    return { patch, surface, changed: depthChanged || surface !== null || Object.keys(patch).length > 0 }
}

// After the report was reloaded: fields the user had not touched (compared with base, the fields as last saved or
// loaded) take the new values; the user's own changes are kept. Also returns the base for the next comparison.
export function rebaseDraft(
    draft: ReportDraft,
    base: ReportDraft,
    latest: ReportResponse,
): { draft: ReportDraft; base: ReportDraft } {
    const positionTouched =
        draft.position.latitude !== base.position.latitude || draft.position.longitude !== base.position.longitude
    // "Annat" and its text belong together: editing the text counts as choosing "Annat", and as long as that
    // choice is not saved the text is the user's too, even if it is already in the description.
    const otherTouched = draft.surface === 'UNKNOWN' && (draft.other !== base.other || base.surface !== 'UNKNOWN')
    const surface = draft.surface !== base.surface || otherTouched ? draft.surface : latest.surfaceType
    // The text and the surface are saved separately, so the description can start with an "Annat" text before
    // the report is UNKNOWN. Split it as the draft will use it.
    const text = surface === 'UNKNOWN' ? splitDescription({ ...latest, surfaceType: 'UNKNOWN' }) : splitDescription(latest)
    const now = { ...toDraft(latest), ...text }

    return {
        draft: {
            position: positionTouched ? draft.position : now.position,
            depthText: isSameDepth(draft.depthText, base.depthText) ? now.depthText : draft.depthText,
            surface,
            other: otherTouched ? draft.other : now.other,
            comment: draft.comment !== base.comment ? draft.comment : now.comment,
        },
        base: now,
    }
}
