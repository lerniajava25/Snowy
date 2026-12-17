import { newGeneration } from './sessionCoordination'
import type { CurrentUserResponse, SessionResponse } from '../types/api'

// Why the session ended, shown on the login page. Only this reason is kept: never report data,
// photos or the token. It lives in memory like the rest of the session.
export type SignOutNotice = 'session-expired' | 'report-not-sent' | 'renewal-uncertain' | 'logout-unconfirmed'

// The session is kept in memory only, as required by docs/api-contract.md.
// Rotation preserves identity. Neither this generation nor the role authorizes server operations.
let accessToken: string | null = null
let currentUser: CurrentUserResponse | null = null
let signOutNotice: SignOutNotice | null = null
const listeners = new Set<() => void>()
let revision = 0

export function sessionRevision() {
    return revision
}

let identity: string | null = null
let deadlines: { access: number; session: number } | null = null

export function getSessionId() {
    return identity
}

export function getDeadlines() {
    return deadlines
}

export function acceptSession(id: string, response: SessionResponse) {
    if (identity !== id) {
        revision++
        currentUser = null
        deadlines = null
    }
    identity = id
    accessToken = response.accessToken
    signOutNotice = null
    deadlines = {
        access: Date.parse(response.expiresAt),
        session: Math.min(deadlines?.session ?? Infinity, Date.parse(response.sessionExpiresAt)),
    }
    notify()
}

export function setAccessToken(token: string) {
    revision++
    identity = newGeneration()
    deadlines = null
    accessToken = token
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
export function clearAccessToken(notice: SignOutNotice | null = null) {
    revision++
    identity = null
    deadlines = null
    accessToken = null
    currentUser = null
    signOutNotice = notice
    notify()
}

export function getSignOutNotice(): SignOutNotice | null {
    return signOutNotice
}

// Gives a more specific reason after the session has ended, e.g. that a report was not sent.
// Ignored while signed in, so a notice never belongs to a live session.
export function setSignOutNotice(notice: SignOutNotice) {
    if (accessToken !== null) return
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
