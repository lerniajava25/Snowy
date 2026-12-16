import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Id, MeasurementRequestResponse, ReportResponse } from '../types/api'
import { ApiError, sendAuthorized } from './api'
import {
    acceptMeasurementRequest,
    cancelMeasurementRequest,
    completeMeasurementRequest,
    createMeasurementRequest,
    getMeasurementRequest,
    listAllMeasurementRequests,
    listMeasurementRequests,
} from './measurementRequests'

// The shared client has its own tests; here it only matters what is sent through it.
vi.mock('./api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./api')>()),
    sendAuthorized: vi.fn(),
}))

function request(id: Id, overrides: Partial<MeasurementRequestResponse> = {}): MeasurementRequestResponse {
    return {
        id,
        organizationId: 1,
        requestedBy: 12,
        assignedTo: null,
        assignmentType: 'BROADCAST',
        sourceReportId: null,
        resultReportId: null,
        latitude: 65.3172,
        longitude: 21.4794,
        message: 'Mät på bron.',
        status: 'PENDING',
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:00Z',
        completedAt: null,
        ...overrides,
    }
}

const report: ReportResponse = {
    id: 41,
    organizationId: 1,
    userId: 7,
    latitude: 65.3172,
    longitude: 21.4794,
    snowDepthCm: 12,
    description: null,
    surfaceType: null,
    confirmedAt: null,
    aiStatus: 'PENDING',
    aiSurfaceType: null,
    aiAnalysis: null,
    aiModel: null,
    aiAnalyzedAt: null,
    editedAt: null,
    createdAt: '2026-12-15T09:00:00Z',
    updatedAt: '2026-12-15T09:00:00Z',
    version: 0,
}
const image = new File(['photo'], 'road.jpg', { type: 'image/jpeg' })

const json = (body: unknown) => new Response(JSON.stringify(body))
const page = (items: unknown[], number = 0, totalPages = 1) =>
    json({ items, page: number, size: 100, totalElements: items.length, totalPages })
const sent = () => vi.mocked(sendAuthorized).mock.calls[0]

beforeEach(() => {
    vi.mocked(sendAuthorized).mockReset()
})

describe('measurement requests', () => {
    it.each([undefined, null])('creates a pool request with assignee %s', async (assignedTo) => {
        vi.mocked(sendAuthorized).mockResolvedValue(json(request(9)))
        const body = {
            assignmentType: 'BROADCAST',
            ...(assignedTo === null ? { assignedTo } : {}),
            latitude: 65.3,
            longitude: 21.4,
            message: 'Mät på bron.',
        } as const

        expect(await createMeasurementRequest(body)).toEqual(request(9))
        expect(sent()).toEqual(['/measurement-requests', expect.objectContaining({ method: 'POST' })])
        expect(JSON.parse(sent()[1]!.body as string)).toEqual(body)
    })

    it('reads historical individual requests without changing their assignment', async () => {
        const historical = request(9, { assignmentType: 'INDIVIDUAL', assignedTo: 7 })
        vi.mocked(sendAuthorized).mockResolvedValue(json(historical))
        expect(await getMeasurementRequest(9)).toEqual(historical)
    })

    it.each([
        { name: 'takes', action: acceptMeasurementRequest, path: '/measurement-requests/9/accept' },
        { name: 'cancels', action: cancelMeasurementRequest, path: '/measurement-requests/9/cancel' },
    ])('$name a request', async ({ action, path }) => {
        vi.mocked(sendAuthorized).mockResolvedValue(json(request(9)))
        expect(await action(9)).toEqual(request(9))
        expect(sent()).toEqual([path, { method: 'POST' }])
    })

    it('completes a request with the report and one image', async () => {
        const answer = { measurementRequest: request(9, { status: 'COMPLETED', resultReportId: 41 }), report }
        vi.mocked(sendAuthorized).mockResolvedValue(json(answer))

        expect(await completeMeasurementRequest(9, { latitude: 65.3, longitude: 21.4, snowDepthCm: 12 }, image)).toEqual(
            answer,
        )
        expect(sent()[0]).toBe('/measurement-requests/9/complete')
        expect([...(sent()[1]!.body as FormData).keys()]).toEqual(['report', 'image'])
    })

    it('sends every filter that is set', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(page([]))
        await listMeasurementRequests({ status: 'PENDING', page: 0, assignmentType: undefined })
        expect(sent()[0]).toBe('/measurement-requests?status=PENDING&page=0')
    })

    it('loads every page, without repeating a request', async () => {
        vi.mocked(sendAuthorized)
            .mockResolvedValueOnce(page([request(3), request(2)], 0, 2))
            .mockResolvedValueOnce(page([request(2), request(1)], 1, 2))
        expect((await listAllMeasurementRequests()).map(({ id }) => id)).toEqual([3, 2, 1])
    })
})

describe('measurement requests errors', () => {
    it('passes a refused action on', async () => {
        const conflict = new ApiError(409, { code: 'INVALID_STATE_TRANSITION' })
        vi.mocked(sendAuthorized).mockRejectedValue(conflict)
        await expect(acceptMeasurementRequest(9)).rejects.toBe(conflict)
        await expect(cancelMeasurementRequest(9)).rejects.toBe(conflict)
    })

    it('does not return half a list when a later page fails', async () => {
        const failure = new TypeError('Failed to fetch')
        vi.mocked(sendAuthorized).mockResolvedValueOnce(page([request(1)], 0, 2)).mockRejectedValueOnce(failure)
        await expect(listAllMeasurementRequests()).rejects.toBe(failure)
    })

    it('refuses an answer of the wrong shape', async () => {
        vi.mocked(sendAuthorized).mockImplementation(async () => json({ ...request(9), message: null }))
        await expect(getMeasurementRequest(9)).rejects.toBeInstanceOf(ApiError)
    })

    it('refuses a completed request without its report', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(json({ measurementRequest: request(9) }))
        await expect(
            completeMeasurementRequest(9, { latitude: 65.3, longitude: 21.4, snowDepthCm: 12 }, image),
        ).rejects.toBeInstanceOf(ApiError)
    })
})
