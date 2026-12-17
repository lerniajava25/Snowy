// Shared HTTP client for the Snowy REST API (docs/api-contract.md). Feature functions live in their own
// modules (services/reports.ts, ...) and send every request through this client. Components never call fetch.
import {
    acceptSession, clearAccessToken, getAccessToken, getDeadlines, getSessionId, sessionRevision, setAccessToken, subscribeToSession,
} from '../auth/session'
import { CoordinationError, exclusive, mark, marker, newGeneration } from '../auth/sessionCoordination'
import { PROBLEM_CODES, type CreateReportRequest, type FieldError, type SessionResponse, type ProblemCode } from '../types/api'

const API_URL = import.meta.env.VITE_API_URL ?? ''
const API_BASE = `${API_URL}/api/v1`
export const USE_MOCK_API = import.meta.env.VITE_USE_MOCK_API === 'true'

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
        return handleMockRequest(request)
    }
    return fetch(request)
}

function unauthorized() {
    return new ApiError(401, { code: 'UNAUTHENTICATED' })
}

export class WriteNotRetriedError extends Error {}

export function renewalDue() {
    const times = getDeadlines()
    return times && times.access < times.session - 1000 && Date.now() >= times.access - 60_000
}

export function checkDeadline() {
    const times = getDeadlines()
    if (times && Date.now() >= (navigator.locks ? times.session : times.access)) {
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
    const renewable = !!getDeadlines() && !!navigator.locks && !USE_MOCK_API
    if (getDeadlines()) {
        const shared = marker()
        if (shared !== id && shared !== 'rotating:' + id) throw new CoordinationError()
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
async function authRequest(action: 'login' | 'refresh' | 'logout', body?: string) {
    const response = await send('/auth/' + action, {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Snowy-CSRF': '1', ...(body && { 'Content-Type': 'application/json' }) },
        cache: 'no-store',
        redirect: 'error',
        body,
    })
    if (!response.ok) throw await toApiError(response)
    return response
}

function isSessionResponse(data: unknown): data is SessionResponse {
    const value = data as SessionResponse
    return typeof value?.accessToken === 'string' && value.accessToken.length > 0 &&
        value.tokenType === 'Bearer' && typeof value.expiresAt === 'string' &&
        Number.isFinite(Date.parse(value.expiresAt)) &&
        (USE_MOCK_API || (typeof value.sessionExpiresAt === 'string' &&
            Date.parse(value.sessionExpiresAt) >= Date.parse(value.expiresAt)))
}

export async function login(email: string, password: string): Promise<SessionResponse> {
    const body = JSON.stringify({ email: email.trim(), password })
    if (USE_MOCK_API) {
        const response = await readJson(await authRequest('login', body), isSessionResponse)
        setAccessToken(response.accessToken)
        return { ...response, sessionExpiresAt: response.expiresAt }
    }
    const before = marker()
    const previous = sessionRevision()
    return exclusive(async () => {
        if (before !== marker() || previous !== sessionRevision()) throw new CoordinationError()
        const id = 'active:' + newGeneration()
        const pending = 'login:' + id
        mark(pending, false)
        try {
            const result = await readJson(await authRequest('login', body), isSessionResponse)
            if (marker() !== pending || previous !== sessionRevision()) throw new CoordinationError()
            mark(id)
            acceptSession(id, result)
            return result
        } catch (error) {
            if (marker() === pending) {
                const rejected = error instanceof ApiError && error.status >= 400 && error.status < 500
                mark(rejected ? before : 'uncertain:' + id)
            }
            throw error
        }
    })
}

let flight: { id: string | null; promise: Promise<void> } | undefined
let loggingOut: string | null = null

export function renewSession(): Promise<void> {
    const id = getSessionId()
    if (USE_MOCK_API || !navigator.locks || (id && loggingOut === id)) return Promise.reject(unauthorized())
    if (flight?.id === id) return flight.promise
    const revision = sessionRevision()
    const promise = exclusive(async () => {
        if (revision !== sessionRevision() || (id && loggingOut === id)) throw unauthorized()
        const shared = marker()
        if (shared && !shared.startsWith('active:')) {
            if (shared.startsWith('logout:')) clearAccessToken('logout-unconfirmed')
            else if (!shared.startsWith('out:')) clearAccessToken('renewal-uncertain')
            else clearAccessToken()
            throw unauthorized()
        }
        if (id && id !== shared) throw unauthorized()
        const generation = shared || 'active:' + newGeneration()
        // If this tab dies after sending, the next holder must not retry a possibly spent token.
        const pending = 'rotating:' + generation
        mark(pending, false)
        try {
            const response = await readJson(await authRequest('refresh'), isSessionResponse)
            if (marker() !== pending) throw new CoordinationError()
            if (sessionRevision() !== revision || Date.parse(response.sessionExpiresAt) <= Date.now()) {
                throw unauthorized()
            }
            mark(generation, false)
            if (id && loggingOut === id) throw unauthorized()
            acceptSession(generation, response)
        } catch (error) {
            if (marker() === pending) {
                const invalid = error instanceof ApiError && error.status === 401
                mark((invalid ? 'out:' : 'uncertain:') + generation)
                if (sessionRevision() === revision) {
                    clearAccessToken(invalid ? (id ? 'session-expired' : null) : 'renewal-uncertain')
                }
            }
            throw error
        }
    }).finally(() => {
        if (flight?.promise === promise) flight = undefined
    })
    flight = { id, promise }
    return promise
}

export async function logout() {
    if (USE_MOCK_API) return clearAccessToken()
    const id = getSessionId()
    const expected = marker()
    loggingOut = id
    try {
        await exclusive(async () => {
            const shared = marker()
            if (id !== getSessionId() || (id ? shared !== id && shared !== 'logout:' + id :
                shared !== expected || !shared.startsWith('logout:'))) throw new CoordinationError()
            const pending = id ? 'logout:' + id : shared
            mark(pending, false)
            const response = await authRequest('logout')
            if (response.status !== 204 || marker() !== pending) throw new CoordinationError()
            mark('out:' + newGeneration())
            if (id === getSessionId()) clearAccessToken()
        })
    } finally {
        loggingOut = null
    }
}
