// The access token is kept in memory only, as required by docs/api-contract.md.
// It is never written to localStorage, URLs or logs, so a page reload requires a new login.
let accessToken: string | null = null
const listeners = new Set<() => void>()

export function setAccessToken(token: string) {
    accessToken = token
    notify()
}

export function getAccessToken(): string | null {
    return accessToken
}

// Called on logout and when the API answers 401.
export function clearAccessToken() {
    accessToken = null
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
