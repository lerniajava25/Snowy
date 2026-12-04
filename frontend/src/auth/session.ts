import type { CurrentUserResponse } from '../types/api'

// The session is kept in memory only, as required by docs/api-contract.md.
// The token is never written to localStorage, URLs or logs, so a page reload requires a new login.
let accessToken: string | null = null
// From GET /users/me after login. Role-based UI uses this, never claims read from the token.
let currentUser: CurrentUserResponse | null = null
const listeners = new Set<() => void>()

export function setAccessToken(token: string) {
    accessToken = token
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

// Ends the session: called on logout and when the API answers 401.
export function clearAccessToken() {
    accessToken = null
    currentUser = null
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
