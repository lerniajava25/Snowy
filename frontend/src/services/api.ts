// Shared HTTP client for the Snowy REST API (docs/api-contract.md). Feature functions live in their own
// modules (services/reports.ts, ...) and send every request through this client. Components never call fetch.
import { clearAccessToken, getAccessToken, subscribeToSession } from '../auth/session'
import { PROBLEM_CODES, type CreateReportRequest, type FieldError, type LoginResponse, type ProblemCode } from '../types/api'

const API_URL = import.meta.env.VITE_API_URL ?? ''
const API_BASE = `${API_URL}/api/v1`
const USE_MOCK_API = import.meta.env.VITE_USE_MOCK_API === 'true'

// True when the in-memory mock answers API requests. Lets features that exist only as a proposal in the
// mock (never in the contract) stay hidden from the real backend.
export const isMockApi = USE_MOCK_API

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

// Protected requests: adds the bearer token, throws ApiError on failure and ends the session on 401.
// Clearing the token notifies session listeners (RequireAuth shows the login page).
// options.useBackend sends the request to the backend even in mock mode (see send).
export async function sendAuthorized(
    path: string,
    init: RequestInit = {},
    options: { useBackend?: boolean } = {},
): Promise<Response> {
    const token = getAccessToken()
    if (!token) {
        throw new ApiError(401, { code: 'UNAUTHENTICATED' })
    }

    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${token}`)
    const response = await send(path, { ...init, headers }, options)
    // In mock mode the token comes from the mock, so the real backend rejecting it says nothing about the session.
    const tokenFromOtherServer = USE_MOCK_API && options.useBackend === true

    if (!response.ok) {
        // Only clear the token this request used, not one from a newer login.
        if (response.status === 401 && !tokenFromOtherServer && getAccessToken() === token) {
            clearAccessToken('session-expired')
        }
        throw await toApiError(response)
    }
    return response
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

// sessionToken is the token the request started with. If that session has ended in the meantime,
// no URL is created, so the image cannot outlive the session.
export function createSessionObjectUrl(blob: Blob, sessionToken: string | null): string {
    if (sessionToken === null || getAccessToken() !== sessionToken) {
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

subscribeToSession(() => {
    if (getAccessToken() === null) {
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

// POST /auth/login. Email is trimmed; the password is sent exactly as entered.
export async function login(email: string, password: string): Promise<LoginResponse> {
    const response = await send('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
    })

    if (!response.ok) {
        throw await toApiError(response)
    }

    return readJson(response, isLoginResponse)
}

function isLoginResponse(data: unknown): data is LoginResponse {
    const response = data as LoginResponse
    return (
        typeof response?.accessToken === 'string' &&
        response.accessToken.length > 0 &&
        response.tokenType === 'Bearer' &&
        typeof response.expiresAt === 'string'
    )
}
