import type { CurrentUserResponse } from '../types/api'

// Why the session ended, shown on the login page. Only this reason is kept: never report data,
// photos or the token. It lives in memory like the rest of the session.
export type SignOutNotice = 'session-expired' | 'report-not-sent'

// The session is kept in memory only, as required by docs/api-contract.md.
// The token is never written to localStorage, URLs or logs, so a page reload requires a new login.
let accessToken: string | null = null
// From GET /users/me after login. Role-based UI uses this, never claims read from the token.
let currentUser: CurrentUserResponse | null = null
let signOutNotice: SignOutNotice | null = null
const listeners = new Set<() => void>()

export function setAccessToken(token: string) {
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
