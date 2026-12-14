import type { ReportResponse, SurfaceType, UpdateReportRequest } from '../../types/api'
import { parseSnowDepthCm } from '../../utils/snowDepth'
import { splitDescription, surfaceOtherPrefix, type Coordinates } from './types'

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

export function draftOtherPrefix(draft: ReportDraft): string {
    return draft.surface === 'UNKNOWN' && draft.other.trim() ? surfaceOtherPrefix(draft.other) : ''
}

// The description to save, built like in the report flow. '' means none.
export function draftDescription(draft: ReportDraft): string {
    return [draftOtherPrefix(draft), draft.comment].filter(Boolean).join(' ')
}

export function isDepthChanged(draft: ReportDraft, report: ReportResponse): boolean {
    const depth = parseSnowDepthCm(draft.depthText)
    return depth.valid ? depth.cm !== report.snowDepthCm : draft.depthText !== toDraft(report).depthText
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

// After the report was reloaded: fields the user had not touched (compared with base, the report the draft
// started from) take the new values; the user's own changes are kept.
export function rebaseDraft(draft: ReportDraft, base: ReportResponse, latest: ReportResponse): ReportDraft {
    const before = toDraft(base)
    const now = toDraft(latest)
    const positionTouched =
        draft.position.latitude !== before.position.latitude || draft.position.longitude !== before.position.longitude
    // The draft's text may already be saved while its surface is not; then it is split differently in `latest`.
    const textSaved = draftDescription(draft) === draftDescription(now)

    return {
        position: positionTouched ? draft.position : now.position,
        depthText: draft.depthText !== before.depthText ? draft.depthText : now.depthText,
        surface: draft.surface !== before.surface ? draft.surface : now.surface,
        other: textSaved || draft.other !== before.other ? draft.other : now.other,
        comment: textSaved || draft.comment !== before.comment ? draft.comment : now.comment,
    }
}
