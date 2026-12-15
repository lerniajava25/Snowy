// Measurement request endpoints (owner: developer 2). All requests go through the shared client in services/api.ts.
import type {
    AssignmentType,
    CompleteMeasurementResponse,
    CreateMeasurementRequest,
    CreateReportRequest,
    Id,
    MeasurementRequestPage,
    MeasurementRequestResponse,
    MeasurementRequestStatus,
    Page,
    RecipientResponse,
    RecipientPage,
} from '../types/api'
import { isPage, isSafeIntegerAtLeast, readJson, sendAuthorized, toReportFormData } from './api'
import { isReportResponse } from './reports'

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
    return loadEveryPage((page, size) => listMeasurementRequests({ ...params, page, size }, signal))
}

// GET /measurement-requests/{id}
export async function getMeasurementRequest(id: Id, signal?: AbortSignal): Promise<MeasurementRequestResponse> {
    const response = await sendAuthorized(`/measurement-requests/${id}`, { signal })
    return readJson(response, isMeasurementRequestResponse)
}

// POST /measurement-requests. AGENT and ADMIN only. Never retried automatically: if the response is lost,
// the request may still have been created.
export async function createMeasurementRequest(body: CreateMeasurementRequest): Promise<MeasurementRequestResponse> {
    const response = await sendAuthorized('/measurement-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    })
    return readJson(response, isMeasurementRequestResponse)
}

// POST /measurement-requests/{id}/accept. PENDING -> IN_PROGRESS; the server assigns a broadcast to the caller.
// 409 when it is no longer PENDING, e.g. because someone else took the broadcast first.
export async function acceptMeasurementRequest(id: Id): Promise<MeasurementRequestResponse> {
    const response = await sendAuthorized(`/measurement-requests/${id}/accept`, { method: 'POST' })
    return readJson(response, isMeasurementRequestResponse)
}

// POST /measurement-requests/{id}/cancel. The creator or an ADMIN; 409 when it is already completed or cancelled.
export async function cancelMeasurementRequest(id: Id): Promise<MeasurementRequestResponse> {
    const response = await sendAuthorized(`/measurement-requests/${id}/cancel`, { method: 'POST' })
    return readJson(response, isMeasurementRequestResponse)
}

// POST /measurement-requests/{id}/complete. The assigned user only. Creates the report and completes the
// request together, so it succeeds at most once; afterwards the surface is confirmed like for any new report.
export async function completeMeasurementRequest(
    id: Id,
    report: CreateReportRequest,
    image: File,
): Promise<CompleteMeasurementResponse> {
    const response = await sendAuthorized(`/measurement-requests/${id}/complete`, {
        method: 'POST',
        body: toReportFormData(report, image),
    })
    return readJson(response, isCompleteMeasurementResponse)
}

export type ListEligibleAssigneesParams = {
    // Zero-based, default 0.
    page?: number
    // 1..100, default 20.
    size?: number
    // Default lastName,asc.
    sort?: 'lastName,asc' | 'lastName,desc' | 'id,asc' | 'id,desc'
}

// GET /measurement-requests/eligible-assignees. AGENT and ADMIN only: active people in the organization.
export async function listEligibleAssignees(
    params: ListEligibleAssigneesParams = {},
    signal?: AbortSignal,
): Promise<RecipientPage> {
    const response = await sendAuthorized(`/measurement-requests/eligible-assignees${toQueryString(params)}`, { signal })
    return readJson(response, isRecipientPage)
}

export async function listAllEligibleAssignees(signal?: AbortSignal): Promise<RecipientResponse[]> {
    return loadEveryPage((page, size) => listEligibleAssignees({ page, size }, signal))
}

async function loadEveryPage<T extends { id: Id }>(
    loadPage: (page: number, size: number) => Promise<Page<T>>,
): Promise<T[]> {
    const itemsById = new Map<Id, T>()

    for (let page = 0; ; page++) {
        const result = await loadPage(page, 100)
        for (const item of result.items) {
            itemsById.set(item.id, item)
        }
        if (result.items.length === 0 || page + 1 >= result.totalPages) {
            break
        }
    }

    return [...itemsById.values()]
}

function toQueryString(params: ListMeasurementRequestsParams | ListEligibleAssigneesParams): string {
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

function isCompleteMeasurementResponse(data: unknown): data is CompleteMeasurementResponse {
    const response = data as CompleteMeasurementResponse | null
    return isMeasurementRequestResponse(response?.measurementRequest) && isReportResponse(response?.report)
}

function isRecipient(data: unknown): data is RecipientResponse {
    const recipient = data as RecipientResponse | null
    return (
        isSafeIntegerAtLeast(recipient?.id, 1) &&
        typeof recipient?.firstName === 'string' &&
        typeof recipient.lastName === 'string'
    )
}

function isRecipientPage(data: unknown): data is RecipientPage {
    return isPage(data, isRecipient)
}
