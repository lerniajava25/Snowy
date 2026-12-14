// Report endpoints (owner: developer 2). All requests go through the shared client in services/api.ts.
import { getAccessToken } from '../auth/session'
import type {
    AiStatus,
    ConfirmSurfaceRequest,
    CreateReportRequest,
    Id,
    Instant,
    ReportPage,
    ReportResponse,
    SnowDepth,
    SurfaceType,
    UpdateReportRequest,
    Version,
} from '../types/api'
import { createSessionObjectUrl, isPage, isSafeIntegerAtLeast, readJson, sendAuthorized, toReportFormData } from './api'

export type ReportSort =
    | 'createdAt,asc'
    | 'createdAt,desc'
    | 'id,asc'
    | 'id,desc'
    | 'snowDepthCm,asc'
    | 'snowDepthCm,desc'

// Degrees, inclusive. Crossing the date line is not supported (west <= east, south <= north).
export type BoundingBox = {
    west: number
    south: number
    east: number
    north: number
}

// Query parameters of GET /reports. All are optional and combine with AND.
export type ListReportsParams = {
    // Zero-based, default 0.
    page?: number
    // 1..100, default 20.
    size?: number
    // Default createdAt,desc.
    sort?: ReportSort
    bbox?: BoundingBox
    // Human-confirmed classification only.
    surfaceType?: SurfaceType
    aiStatus?: AiStatus
    minSnowDepthCm?: SnowDepth
    maxSnowDepthCm?: SnowDepth
    createdFrom?: Instant
    createdTo?: Instant
    // AGENT/ADMIN: any author in the organization. USER: only their own ID (otherwise 403).
    userId?: Id
}

// POST /reports. Returns the saved report with aiStatus PENDING; AI analysis runs afterwards.
// Never retried automatically: if the response is lost, the report may still have been created.
export async function createReport(report: CreateReportRequest, image: File): Promise<ReportResponse> {
    const response = await sendAuthorized('/reports', { method: 'POST', body: toReportFormData(report, image) })
    return readJson(response, isReportResponse)
}

// PUT /reports/{id}/surface-confirmation. The author's own surface choice; 409 when the version is stale.
export async function confirmReportSurface(id: Id, body: ConfirmSurfaceRequest): Promise<ReportResponse> {
    const response = await sendAuthorized(`/reports/${id}/surface-confirmation`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    })
    return readJson(response, isReportResponse)
}

// PATCH /reports/{id}. Only the fields to change, plus the version they are based on; 409 when it is stale.
export async function updateReport(id: Id, body: UpdateReportRequest): Promise<ReportResponse> {
    const response = await sendAuthorized(`/reports/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    })
    return readJson(response, isReportResponse)
}

// PUT /reports/{id}/image. The author or an ADMIN; 409 when the version is stale. The server then clears the
// confirmed surface and the AI result, since both were about the old image.
export async function replaceReportImage(id: Id, version: Version, image: File): Promise<ReportResponse> {
    const body = new FormData()
    body.append('version', String(version))
    body.append('image', image, image.name)
    const response = await sendAuthorized(`/reports/${id}/image`, { method: 'PUT', body })
    return readJson(response, isReportResponse)
}

// DELETE /reports/{id}?version=. ADMIN only; 409 when the version is stale. The report is then gone for everyone.
export async function deleteReport(id: Id, version: Version): Promise<void> {
    await sendAuthorized(`/reports/${id}?version=${version}`, { method: 'DELETE' })
}

// GET /reports. One page of the reports the current user may see.
export async function listReports(params: ListReportsParams = {}, signal?: AbortSignal): Promise<ReportPage> {
    const response = await sendAuthorized(`/reports${toQueryString(params)}`, { signal })
    return readJson(response, isReportPage)
}

// Requests every page with the same filters. Maps must use this: page 0 is never assumed to be everything.
// Offset pagination can repeat a report when others are created meanwhile, so results are deduplicated by ID.
export async function listAllReports(
    params: Omit<ListReportsParams, 'page' | 'size'> = {},
    signal?: AbortSignal,
): Promise<ReportResponse[]> {
    const reportsById = new Map<Id, ReportResponse>()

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
export async function getReport(id: Id, signal?: AbortSignal): Promise<ReportResponse> {
    const response = await sendAuthorized(`/reports/${id}`, { signal })
    return readJson(response, isReportResponse)
}

// GET /reports/{id}/image. Fetched with the bearer token and returned as a local blob URL.
// The caller must call revokeObjectUrl(url) when the image is no longer shown;
// any URL still open is revoked automatically when the session ends.
export async function getReportImage(id: Id, signal?: AbortSignal): Promise<string> {
    const sessionToken = getAccessToken()
    const response = await sendAuthorized(`/reports/${id}/image`, { signal, cache: 'no-store' })
    return createSessionObjectUrl(await response.blob(), sessionToken)
}

function toQueryString(params: ListReportsParams): string {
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

// Also used for the report in the answer to a completed measurement request.
export function isReportResponse(data: unknown): data is ReportResponse {
    if (typeof data !== 'object' || data === null) return false
    const report = data as Record<string, unknown>

    return (
        isSafeIntegerAtLeast(report.id, 1) &&
        isSafeIntegerAtLeast(report.organizationId, 1) &&
        isSafeIntegerAtLeast(report.userId, 1) &&
        isSafeIntegerAtLeast(report.version, 0) &&
        Number.isFinite(report.latitude) &&
        Number.isFinite(report.longitude) &&
        Number.isFinite(report.snowDepthCm) &&
        typeof report.aiStatus === 'string' &&
        typeof report.createdAt === 'string'
    )
}

function isReportPage(data: unknown): data is ReportPage {
    return isPage(data, isReportResponse)
}
