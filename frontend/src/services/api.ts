import { clearAccessToken, getAccessToken } from '../auth/session'

const API_URL = import.meta.env.VITE_API_URL
const API_BASE = `${API_URL}/api/v1`
const USE_MOCK_API = import.meta.env.VITE_USE_MOCK_API === 'true'

// Transport types from docs/api-contract.md and docs/openapi.yaml.

export type SurfaceType = 'LOOSE_SNOW' | 'PACKED_SNOW' | 'SLUSH' | 'ICE' | 'WET_ASPHALT' | 'DRY_ASPHALT' | 'UNKNOWN'

export type AiStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED'

export type FieldError = {
    field: string
    code: string
    message: string
}

export type LoginResponse = {
    accessToken: string
    tokenType: 'Bearer'
    expiresAt: string
}

export type CreateReportRequest = {
    latitude: number
    longitude: number
    snowDepthCm: number
    description?: string | null
}

// surfaceType/confirmedAt are the user's confirmed values; the ai* fields are suggestions only.
export type ReportResponse = {
    id: number
    organizationId: number
    userId: number
    latitude: number
    longitude: number
    snowDepthCm: number
    description: string | null
    surfaceType: SurfaceType | null
    confirmedAt: string | null
    aiStatus: AiStatus
    aiSurfaceType: SurfaceType | null
    aiAnalysis: string | null
    aiModel: string | null
    aiAnalyzedAt: string | null
    createdAt: string
    updatedAt: string
    version: number
}

export type Page<T> = {
    items: T[]
    page: number
    size: number
    totalElements: number
    totalPages: number
}

export type ReportPage = Page<ReportResponse>

export type ReportSort =
    | 'createdAt,asc'
    | 'createdAt,desc'
    | 'id,asc'
    | 'id,desc'
    | 'snowDepthCm,asc'
    | 'snowDepthCm,desc'

// Longitudes and latitudes in degrees. Crossing the date line is not supported (west <= east).
export type BoundingBox = {
    west: number
    south: number
    east: number
    north: number
}

export type ListReportsParams = {
    page?: number
    size?: number
    sort?: ReportSort
    bbox?: BoundingBox
    surfaceType?: SurfaceType
    aiStatus?: AiStatus
    minSnowDepthCm?: number
    maxSnowDepthCm?: number
    createdFrom?: string
    createdTo?: string
    userId?: number
}

// Error returned by the backend (ProblemDetail). Network failures throw a TypeError from fetch instead,
// and cancelled requests throw a DOMException named AbortError.
export class ApiError extends Error {
    readonly status: number
    readonly code?: string
    readonly fieldErrors: FieldError[]

    constructor(status: number, code?: string, fieldErrors: FieldError[] = []) {
        super(`API request failed with status ${status}`)
        this.name = 'ApiError'
        this.status = status
        this.code = code
        this.fieldErrors = fieldErrors
    }
}

async function toApiError(response: Response): Promise<ApiError> {
    try {
        const problem = await response.json()
        const code = typeof problem?.code === 'string' ? problem.code : undefined
        const fieldErrors = Array.isArray(problem?.errors) ? problem.errors.filter(isFieldError) : []
        return new ApiError(response.status, code, fieldErrors)
    } catch {
        return new ApiError(response.status)
    }
}

function isFieldError(value: unknown): value is FieldError {
    const error = value as FieldError
    return typeof error?.field === 'string' && typeof error.code === 'string'
}

// Every backend call goes through here. With VITE_USE_MOCK_API=true the same Request is answered by the
// in-memory mock in services/mock instead of the network, so nothing else changes when the backend arrives.
async function send(path: string, init?: RequestInit): Promise<Response> {
    const request = new Request(`${API_BASE}${path}`, init)
    if (USE_MOCK_API) {
        const { handleMockRequest } = await import('./mock/mockServer')
        return handleMockRequest(request)
    }
    return fetch(request)
}

// Protected calls: adds the bearer token and ends the session on 401, as the contract requires.
async function sendAuthorized(path: string, init: RequestInit = {}): Promise<Response> {
    const token = getAccessToken()
    if (!token) {
        throw new ApiError(401, 'UNAUTHENTICATED')
    }

    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${token}`)
    const response = await send(path, { ...init, headers })

    if (!response.ok) {
        // Only clear the token this request used, not one from a newer login.
        if (response.status === 401 && getAccessToken() === token) {
            clearAccessToken()
        }
        throw await toApiError(response)
    }
    return response
}

// Guards against unexpected replies (e.g. an HTML page) that do not match the contract.
async function readJson<T>(response: Response, isValid: (data: unknown) => data is T): Promise<T> {
    const data: unknown = await response.json().catch(() => null)
    if (!isValid(data)) {
        throw new ApiError(response.status)
    }
    return data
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

// POST /reports. Multipart with a JSON "report" part and exactly one "image" part.
// The browser sets the multipart Content-Type with its boundary, so no header is set here.
// Not retried automatically: a lost response may still have created the report.
export async function createReport(report: CreateReportRequest, image: File): Promise<ReportResponse> {
    const body = new FormData()
    body.append('report', new Blob([JSON.stringify(report)], { type: 'application/json' }))
    body.append('image', image, image.name)

    const response = await sendAuthorized('/reports', { method: 'POST', body })
    return readJson(response, isReportResponse)
}

// GET /reports. One page; use listAllReports for maps.
export async function listReports(params: ListReportsParams = {}, signal?: AbortSignal): Promise<ReportPage> {
    const response = await sendAuthorized(`/reports${toReportQuery(params)}`, { signal })
    return readJson(response, isReportPage)
}

// Requests every page with the same filters, since page 0 is never assumed to be everything.
// Offset pagination can repeat a report when others are created meanwhile, so results are deduplicated by ID.
export async function listAllReports(
    params: Omit<ListReportsParams, 'page' | 'size'> = {},
    signal?: AbortSignal,
): Promise<ReportResponse[]> {
    const reportsById = new Map<number, ReportResponse>()

    for (let page = 0; ; page++) {
        const result = await listReports({ ...params, page, size: 100 }, signal)
        for (const report of result.items) {
            reportsById.set(report.id, report)
        }
        if (result.items.length === 0 || page + 1 >= result.totalPages) {
            break
        }
    }

    return [...reportsById.values()]
}

// GET /reports/{id}
export async function getReport(id: number, signal?: AbortSignal): Promise<ReportResponse> {
    const response = await sendAuthorized(`/reports/${id}`, { signal })
    return readJson(response, isReportResponse)
}

// GET /reports/{id}/image. Returns the image bytes; show them with URL.createObjectURL
// and revoke the URL when it is no longer shown or the user signs out.
export async function getReportImage(id: number, signal?: AbortSignal): Promise<Blob> {
    const response = await sendAuthorized(`/reports/${id}/image`, { signal, cache: 'no-store' })
    return response.blob()
}

function toReportQuery(params: ListReportsParams): string {
    const query = new URLSearchParams()
    const { bbox, ...rest } = params

    if (bbox) {
        query.set('bbox', [bbox.west, bbox.south, bbox.east, bbox.north].join(','))
    }
    for (const [key, value] of Object.entries(rest)) {
        if (value !== undefined) {
            query.set(key, String(value))
        }
    }

    const text = query.toString()
    return text ? `?${text}` : ''
}

function isLoginResponse(data: unknown): data is LoginResponse {
    return (
        typeof data === 'object' &&
        data !== null &&
        typeof (data as LoginResponse).accessToken === 'string' &&
        (data as LoginResponse).accessToken.length > 0
    )
}

// IDs and versions must be JavaScript-safe integers; anything else is rejected rather than rounded.
function isSafeInteger(value: unknown, min: number): boolean {
    return Number.isSafeInteger(value) && (value as number) >= min
}

function isReportResponse(data: unknown): data is ReportResponse {
    if (typeof data !== 'object' || data === null) return false
    const report = data as Record<string, unknown>

    return (
        isSafeInteger(report.id, 1) &&
        isSafeInteger(report.organizationId, 1) &&
        isSafeInteger(report.userId, 1) &&
        isSafeInteger(report.version, 0) &&
        Number.isFinite(report.latitude) &&
        Number.isFinite(report.longitude) &&
        Number.isFinite(report.snowDepthCm) &&
        typeof report.aiStatus === 'string' &&
        typeof report.createdAt === 'string'
    )
}

function isReportPage(data: unknown): data is ReportPage {
    if (typeof data !== 'object' || data === null) return false
    const page = data as Record<string, unknown>

    return (
        Array.isArray(page.items) &&
        page.items.every(isReportResponse) &&
        isSafeInteger(page.page, 0) &&
        isSafeInteger(page.totalPages, 0) &&
        isSafeInteger(page.totalElements, 0)
    )
}
