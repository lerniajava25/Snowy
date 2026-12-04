import { getCurrentUser, subscribeToSession } from '../../auth/session'
import type { Id } from '../../types/api'
import type { Coordinates, ReportPhoto } from './types'

export type PositionOverride = {
    position: Coordinates
    source: 'live' | 'manual'
}

// A report that could not be sent because the session ended (401). It lives in memory outside the
// login-guarded pages, so the user gets everything back, including the photo, after signing in again.
// Only the same user gets it back; it is cleared after a confirmed send or an explicit cancel.
export type ReportDraft = {
    userId: Id
    photo: Omit<ReportPhoto, 'url'>
    depthText: string
    positionOverride: PositionOverride | null
    comment: string
}

let draft: ReportDraft | null = null

export function saveReportDraft(next: ReportDraft) {
    draft = next
}

export function getReportDraft(): ReportDraft | null {
    return draft && getCurrentUser()?.id === draft.userId ? draft : null
}

export function clearReportDraft() {
    draft = null
}

// Another user signing in on this device never sees the draft.
subscribeToSession(() => {
    const user = getCurrentUser()
    if (draft && user && user.id !== draft.userId) {
        draft = null
    }
})
