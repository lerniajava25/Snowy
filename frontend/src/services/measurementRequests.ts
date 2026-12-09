// Measurement request endpoints (owner: developer 2). All requests go through the shared client in services/api.ts.
import type {
    AssignmentType,
    Id,
    MeasurementRequestPage,
    MeasurementRequestResponse,
    MeasurementRequestStatus,
} from '../types/api'
import { isPage, isSafeIntegerAtLeast, readJson, sendAuthorized } from './api'

export type MeasurementRequestSort = 'createdAt,asc' | 'createdAt,desc' | 'id,asc' | 'id,desc'

// Query parameters of GET /measurement-requests. All are optional and combine with AND.
// There is no bbox filter: callers that need a geographic subset filter the results themselves.
export type ListMeasurementRequestsParams = {
    // Zero-based, default 0.
    page?: number
    // 1..100, default 20.
    size?: number
    // Default createdAt,desc.
    sort?: MeasurementRequestSort
    status?: MeasurementRequestStatus
    assignmentType?: AssignmentType
}

// GET /measurement-requests. One page of the requests the current user may see:
// own assigned requests and available PENDING BROADCAST requests; AGENT/ADMIN see the whole organization.
export async function listMeasurementRequests(
    params: ListMeasurementRequestsParams = {},
    signal?: AbortSignal,
): Promise<MeasurementRequestPage> {
    const response = await sendAuthorized(`/measurement-requests${toQueryString(params)}`, { signal })
    return readJson(response, isMeasurementRequestPage)
}

// Requests every page with the same filters, deduplicated by ID (offset pagination can repeat items).
export async function listAllMeasurementRequests(
    params: Omit<ListMeasurementRequestsParams, 'page' | 'size'> = {},
    signal?: AbortSignal,
): Promise<MeasurementRequestResponse[]> {
    const requestsById = new Map<Id, MeasurementRequestResponse>()

    for (let page = 0; ; page++) {
        const result = await listMeasurementRequests({ ...params, page, size: 100 }, signal)
        for (const request of result.items) {
            requestsById.set(request.id, request)
        }
        if (result.items.length === 0 || page + 1 >= result.totalPages) {
            break
        }
    }

    return [...requestsById.values()]
}

function toQueryString(params: ListMeasurementRequestsParams): string {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined) {
            query.set(key, String(value))
        }
    }
    const text = query.toString()
    return text ? `?${text}` : ''
}

function isMeasurementRequestResponse(data: unknown): data is MeasurementRequestResponse {
    if (typeof data !== 'object' || data === null) return false
    const request = data as Record<string, unknown>

    return (
        isSafeIntegerAtLeast(request.id, 1) &&
        isSafeIntegerAtLeast(request.organizationId, 1) &&
        Number.isFinite(request.latitude) &&
        Number.isFinite(request.longitude) &&
        typeof request.message === 'string' &&
        typeof request.status === 'string' &&
        typeof request.assignmentType === 'string' &&
        typeof request.createdAt === 'string'
    )
}

function isMeasurementRequestPage(data: unknown): data is MeasurementRequestPage {
    return isPage(data, isMeasurementRequestResponse)
}
