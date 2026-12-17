// Shared HTTP client for the Snowy REST API (docs/api-contract.md). Feature functions live in their own
// modules (services/reports.ts, ...) and send every request through this client. Components never call fetch.
import {
    acceptSession, clearAccessToken, getAccessToken, getDeadlines, getSessionId, getUnconfirmedLogoutId,
    getSignOutNotice, sessionRevision, subscribeToSession,
} from '../auth/session'
import {
    activeMarker, CoordinationError, exclusive, isSessionId, mark, marker, newGeneration, pendingLogoutId,
} from '../auth/sessionCoordination'
import { PROBLEM_CODES, type CreateReportRequest, type FieldError, type SessionResponse, type ProblemCode } from '../types/api'
import { withSessionTimeout } from '../auth/sessionTimeout'

const API_URL = import.meta.env.VITE_API_URL ?? ''
const API_BASE = `${API_URL}/api/v1`
export const USE_MOCK_API = import.meta.env.VITE_USE_MOCK_API === 'true'

// The mock cookie is private to this tab, so it needs no cross-tab lock.
export function canRenewSession() {
    return USE_MOCK_API || !!navigator.locks
}

// An error response from the backend (application/problem+json).
// detail is English server text for debugging only: show getErrorMessage() to users instead.
// Network failures throw a TypeError instead, and cancelled requests a DOMException named AbortError.
export class ApiError extends Error {
    readonly status: number
    readonly code?: ProblemCode
    readonly detail?: string
    readonly fieldErrors: FieldError[]

    constructor(status: number, problem: { code?: ProblemCode; detail?: string; fieldErrors?: FieldError[] } = {}) {
        super(`API request failed with status ${status}`)
        this.name = 'ApiError'
        this.status = status
        this.code = problem.code
        this.detail = problem.detail
        this.fieldErrors = problem.fieldErrors ?? []
    }
}

export async function toApiError(response: Response): Promise<ApiError> {
    const problem: unknown = await response.json().catch(() => null)
    if (typeof problem !== 'object' || problem === null) {
        return new ApiError(response.status)
    }

    const { code, detail, errors } = problem as Record<string, unknown>
    return new ApiError(response.status, {
        code: PROBLEM_CODES.includes(code as ProblemCode) ? (code as ProblemCode) : undefined,
        detail: typeof detail === 'string' ? detail : undefined,
        fieldErrors: Array.isArray(errors) ? errors.filter(isFieldError) : [],
    })
}

function isFieldError(value: unknown): value is FieldError {
    const error = value as FieldError
    return typeof error?.field === 'string' && typeof error.code === 'string' && typeof error.message === 'string'
}

// With VITE_USE_MOCK_API=true the mock answers API requests unless the caller opts into the backend.
export async function send(path: string, init?: RequestInit, { useBackend = false } = {}): Promise<Response> {
    const request = new Request(`${API_BASE}${path}`, init)
    if (USE_MOCK_API && !useBackend) {
        const { handleMockRequest } = await import('./mock/mockServer')
        // In a real fetch the browser supplies Origin at dispatch.
        return handleMockRequest(request, window.location.origin)
    }
    return fetch(request)
}

function unauthorized() {
    return new ApiError(401, { code: 'UNAUTHENTICATED' })
}

export class WriteNotRetriedError extends Error {}

export function renewalTime() {
    const times = getDeadlines()
    if (!times || !canRenewSession() || loggingOut === getSessionId()) return null
    return times.renewAt
}

export function renewalDue() {
    const at = renewalTime()
    return at !== null && Date.now() >= at
}

export function checkDeadline() {
    const times = getDeadlines()
    if (times && Date.now() >= times.access) {
        const pending = pendingLogoutId(marker())
        if (pending) {
            clearAccessToken('logout-unconfirmed', pending)
            return
        }
    }
    if (times && Date.now() >= (renewalTime() === null ? times.access : times.session)) {
        clearAccessToken('session-expired')
    }
}

export async function sendAuthorized(
    path: string,
    init: RequestInit = {},
    options: { useBackend?: boolean } = {},
): Promise<Response> {
    checkDeadline()
    const id = getSessionId()
    if (!id) throw unauthorized()
    const external = USE_MOCK_API && options.useBackend === true
    const renewable = renewalTime() !== null && !external
    if (getDeadlines()) {
        const shared = marker()
        if (shared !== activeMarker(id) && shared !== 'rotating:' + activeMarker(id)) throw new CoordinationError()
    }
    const preemptive = renewable && renewalDue()
    if (preemptive) await renewSession()

    for (let attempt = 0; attempt < 2; attempt++) {
        init.signal?.throwIfAborted()
        const token = getAccessToken()
        if (!token || getSessionId() !== id || loggingOut === id) throw unauthorized()
        const headers = new Headers(init.headers)
        headers.set('Authorization', `Bearer ${token}`)
        const response = await send(path, { ...init, headers }, options)
        init.signal?.throwIfAborted()
        checkDeadline()
        if (id !== getSessionId()) throw unauthorized()
        if (response.ok) return response
        if (response.status !== 401 || external) throw await toApiError(response)
        // Another request may already have renewed this same session.
        if (getAccessToken() === token) {
            if (!renewable || attempt || preemptive) {
                clearAccessToken('session-expired')
                throw await toApiError(response)
            }
            await renewSession()
        }
        if (!['GET', 'HEAD'].includes((init.method ?? 'GET').toUpperCase())) throw new WriteNotRetriedError()
    }
    throw unauthorized()
}

// Reads a JSON body and checks its shape, so unexpected replies (e.g. an HTML page) become an ApiError.
export async function readJson<T>(response: Response, isValid: (data: unknown) => data is T): Promise<T> {
    const data: unknown = await response.json().catch(() => null)
    if (!isValid(data)) {
        throw new ApiError(response.status)
    }
    return data
}

// Multipart ReportUpload: the report as an application/json part plus exactly one image part.
// No Content-Type header is set: the browser adds multipart/form-data with its boundary.
// Also used for completing measurement requests, which take the same parts.
export function toReportFormData(report: CreateReportRequest, image: File): FormData {
    const body = new FormData()
    body.append('report', new Blob([JSON.stringify(report)], { type: 'application/json' }))
    body.append('image', image, image.name)
    return body
}

// Object URLs for private images. All of them are revoked when the session ends (logout or 401),
// so no image stays reachable for the next user. Callers revoke earlier with revokeObjectUrl.
const objectUrls = new Set<string>()

// sessionId is the identity the request started with. If that session has ended in the meantime,
// no URL is created, so the image cannot outlive the session.
export function createSessionObjectUrl(blob: Blob, sessionId: string | null): string {
    if (sessionId === null || getSessionId() !== sessionId) {
        throw new ApiError(401, { code: 'UNAUTHENTICATED' })
    }
    const url = URL.createObjectURL(blob)
    objectUrls.add(url)
    return url
}

export function revokeObjectUrl(url: string) {
    URL.revokeObjectURL(url)
    objectUrls.delete(url)
}

let imageOwner = getSessionId()
subscribeToSession(() => {
    if (imageOwner !== getSessionId()) {
        imageOwner = getSessionId()
        objectUrls.forEach(revokeObjectUrl)
    }
})

// IDs and versions must be JavaScript-safe integers; anything else is rejected rather than rounded.
export function isSafeIntegerAtLeast(value: unknown, min: number): boolean {
    return Number.isSafeInteger(value) && (value as number) >= min
}

export function isPage(data: unknown, isItem: (item: unknown) => boolean): boolean {
    if (typeof data !== 'object' || data === null) return false
    const page = data as Record<string, unknown>

    return (
        Array.isArray(page.items) &&
        page.items.every(isItem) &&
        isSafeIntegerAtLeast(page.page, 0) &&
        isSafeIntegerAtLeast(page.size, 1) &&
        isSafeIntegerAtLeast(page.totalElements, 0) &&
        isSafeIntegerAtLeast(page.totalPages, 0)
    )
}

export async function checkBackendHealth(): Promise<boolean> {
    const response = await fetch(`${API_URL}/actuator/health`)

    if (!response.ok) {
        throw new Error('Backend request failed')
    }

    const data = await response.json()

    return data.status === 'UP'
}

// Auth endpoints use only the browser's HttpOnly cookie. Never attach a stale bearer.
async function authRequest(action: 'login' | 'refresh' | 'logout', value: string, signal?: AbortSignal) {
    const body = action === 'login' ? value : undefined
    const response = await send('/auth/' + action, {
        signal,
        method: 'POST',
        credentials: 'include',
        headers: {
            'X-Snowy-CSRF': '1',
            ...(action === 'login' ? { 'Content-Type': 'application/json' } : { 'X-Snowy-Session-Id': value }),
        },
        cache: 'no-store',
        redirect: 'error',
        body,
    })
    if (!response.ok) throw await toApiError(response)
    return response
}

function isSessionResponse(data: unknown): data is SessionResponse {
    const value = data as SessionResponse
    return isSessionId(value?.sessionId) && typeof value.accessToken === 'string' && value.accessToken.length > 0 &&
        value.tokenType === 'Bearer' && typeof value.expiresAt === 'string' &&
        Number.isFinite(Date.parse(value.expiresAt)) &&
        typeof value.sessionExpiresAt === 'string' &&
        Date.parse(value.sessionExpiresAt) >= Date.parse(value.expiresAt)
}

export async function login(email: string, password: string, confirmedReplacement?: string): Promise<SessionResponse> {
    const body = JSON.stringify({ email: email.trim(), password })
    const before = marker()
    const previous = sessionRevision()
    return exclusive(async guard => {
        if (before !== marker() || previous !== sessionRevision() || loggingOut) throw new CoordinationError()
        const target = pendingLogoutId(before)
        // Only a logout 401 observed in this tab and explicit consent for that exact ID allow replacement.
        if (target || getUnconfirmedLogoutId() || confirmedReplacement !== undefined) {
            if (!target || target !== confirmedReplacement || target !== getUnconfirmedLogoutId() ||
                getSignOutNotice() !== 'logout-rejected') throw new CoordinationError()
        }
        const pending = target ? before : 'login:' + newGeneration()
        if (!target) mark(pending, false)
        try {
            const result = await guard(async signal => readJson(await authRequest('login', body, signal), isSessionResponse))
            if (marker() !== pending || previous !== sessionRevision()) throw new CoordinationError()
            mark(activeMarker(result.sessionId))
            acceptSession(result)
            return result
        } catch (error) {
            if (!target && marker() === pending) {
                const rejected = error instanceof ApiError && error.status >= 400 && error.status < 500
                mark(rejected ? before : 'uncertain:' + pending)
            }
            throw error
        }
    })
}

let flight: { id: string; revision: number; promise: Promise<void> } | undefined
let loggingOut: string | null = null

export function renewSession(expected = getSessionId(), parent?: AbortSignal, end = Infinity): Promise<void> {
    const id = getSessionId()
    if (!canRenewSession() || !isSessionId(expected) || (id && id !== expected) || loggingOut === expected) {
        return Promise.reject(unauthorized())
    }
    const revision = sessionRevision()
    if (flight?.id === expected && flight.revision === revision) return flight.promise
    const active = activeMarker(expected)
    const promise = withSessionTimeout((signal, cancelled) => exclusive(async guard => {
        signal.throwIfAborted()
        if (revision !== sessionRevision() || loggingOut === expected || Date.now() >= end) throw unauthorized()
        const shared = marker()
        if (shared !== active) {
            if (shared === 'logout:' + active) clearAccessToken('logout-unconfirmed', expected)
            else if (shared.startsWith('uncertain:') || shared.startsWith('rotating:')) clearAccessToken('renewal-uncertain')
            else clearAccessToken()
            throw unauthorized()
        }
        // If this tab dies after sending, the next holder must not retry a possibly spent token.
        const pending = 'rotating:' + active
        mark(pending, false)
        try {
            const response = await Promise.race([
                guard(async () => readJson(await authRequest('refresh', expected, signal), isSessionResponse)),
                cancelled,
            ])
            signal.throwIfAborted()
            if (marker() !== pending) throw new CoordinationError()
            const limit = Math.min(end, getDeadlines()?.session ?? Infinity)
            if (response.sessionId !== expected || sessionRevision() !== revision ||
                Date.parse(response.expiresAt) <= Date.now() || limit <= Date.now()) {
                throw unauthorized()
            }
            mark(active, false)
            if (loggingOut === expected) throw unauthorized()
            acceptSession(response, limit)
        } catch (error) {
            if (marker() === pending) {
                const invalid = error instanceof ApiError && error.status === 401
                mark((invalid ? 'out:' : 'uncertain:') + active)
                if (sessionRevision() === revision) {
                    clearAccessToken(invalid ? (id ? 'session-expired' : null) : 'renewal-uncertain')
                }
            } else if (sessionRevision() === revision && loggingOut !== expected) clearAccessToken()
            throw error
        }
    }), parent).finally(() => {
        if (flight?.promise === promise) flight = undefined
    })
    flight = { id: expected, revision, promise }
    return promise
}

export async function logout() {
    const id = getSessionId()
    const expected = id ?? getUnconfirmedLogoutId()
    if (!isSessionId(expected) || loggingOut) throw new CoordinationError()
    const active = activeMarker(expected)
    const pending = 'logout:' + active
    loggingOut = expected
    try {
        await exclusive(async guard => {
            const shared = marker()
            if (id !== getSessionId() || (shared !== pending && (!id || shared !== active))) {
                if (id && id === getSessionId()) clearAccessToken('logout-unconfirmed')
                throw new CoordinationError()
            }
            mark(pending)
            if (!id) clearAccessToken('logout-unconfirmed', expected)
            try {
                const response = await guard(signal => authRequest('logout', expected, signal))
                if (response.status !== 204 || marker() !== pending || (getSessionId() && getSessionId() !== expected)) {
                    throw new CoordinationError()
                }
            } catch (error) {
                if (marker() === pending && (getSessionId() === expected || getUnconfirmedLogoutId() === expected)) {
                    const rejected = error instanceof ApiError && error.status === 401
                    clearAccessToken(rejected ? 'logout-rejected' : 'logout-unconfirmed', expected)
                } else if (id && id === getSessionId()) {
                    clearAccessToken('logout-unconfirmed', expected)
                }
                throw error
            }
            mark('out:' + newGeneration())
            clearAccessToken()
        })
    } finally {
        loggingOut = null
    }
}
