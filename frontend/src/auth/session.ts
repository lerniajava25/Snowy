// The access token is kept in memory only, as required by docs/api-contract.md.
// It is never written to localStorage, URLs or logs, so a page reload requires a new login.
let accessToken: string | null = null

export function setAccessToken(token: string) {
    accessToken = token
}

export function getAccessToken(): string | null {
    return accessToken
}

export function clearAccessToken() {
    accessToken = null
}
