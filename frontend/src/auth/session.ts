import { newGeneration } from './sessionCoordination'
import type { CurrentUserResponse, SessionResponse } from '../types/api'

// Why the session ended, shown on the login page. Only this reason is kept: never report data,
// photos or the token. It lives in memory like the rest of the session.
export type SignOutNotice = 'session-expired' | 'report-not-sent' | 'renewal-uncertain' | 'logout-unconfirmed' | 'logout-rejected'

// The session is kept in memory only, as required by docs/api-contract.md.
// Rotation preserves the server UUID. It never authorizes server operations.
let accessToken: string | null = null
let currentUser: CurrentUserResponse | null = null
let signOutNotice: SignOutNotice | null = null
let unconfirmedLogoutId: string | null = null
const listeners = new Set<() => void>()
let revision = 0

export function sessionRevision() {
    return revision
}

let identity: string | null = null
let deadlines: { access: number; session: number; renewAt: number | null } | null = null

export function getSessionId() {
    return identity
}

export function getDeadlines() {
    return deadlines
}

export function acceptSession(response: SessionResponse, end = Infinity) {
    const id = response.sessionId
    if (identity !== id) {
        revision++
        currentUser = null
        deadlines = null
    }
    identity = id
    accessToken = response.accessToken
    unconfirmedLogoutId = null
    signOutNotice = null
    const session = Math.min(end, deadlines?.session ?? Infinity, Date.parse(response.sessionExpiresAt))
    const access = Math.min(Date.parse(response.expiresAt), session)
    // Freeze the margin at receipt. Recomputing it on each wake would move the threshold.
    const lifetime = access - Date.now()
    const margin = Math.min(60_000, Math.floor(lifetime / 2))
    const renewAt = lifetime >= 1000 && access < session - 1000 ? access - margin : null
    deadlines = { access, session, renewAt }
    notify()
}

// Token-only fixtures have no server session and cannot renew or log out.
export function setAccessToken(token: string) {
    revision++
    identity = newGeneration()
    deadlines = null
    accessToken = token
    unconfirmedLogoutId = null
    signOutNotice = null
    notify()
}

export function getAccessToken(): string | null {
    return accessToken
}

export function setCurrentUser(user: CurrentUserResponse) {
    currentUser = user
    notify()
}

export function getCurrentUser(): CurrentUserResponse | null {
    return currentUser
}

// Ends the session: called on logout (no notice) and when the API answers 401 ('session-expired').
export function clearAccessToken(notice: SignOutNotice | null = null, logoutId = identity) {
    revision++
    unconfirmedLogoutId = notice === 'logout-unconfirmed' || notice === 'logout-rejected' ? logoutId : null
    identity = null
    deadlines = null
    accessToken = null
    currentUser = null
    signOutNotice = notice
    notify()
}

export function getUnconfirmedLogoutId() {
    return unconfirmedLogoutId
}

export function getSignOutNotice(): SignOutNotice | null {
    return signOutNotice
}

// Gives a more specific reason after the session has ended, e.g. that a report was not sent.
// Ignored while signed in, so a notice never belongs to a live session.
export function setSignOutNotice(notice: SignOutNotice) {
    if (accessToken !== null || unconfirmedLogoutId !== null) return
    signOutNotice = notice
    notify()
}

// For useSyncExternalStore, so the UI reacts when the session starts or ends.
export function subscribeToSession(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

function notify() {
    listeners.forEach((listener) => listener())
}
