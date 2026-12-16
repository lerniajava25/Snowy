import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from '../auth/session'
import type { Id, ReportResponse } from '../types/api'
import { ApiError, sendAuthorized } from './api'
import {
    confirmReportSurface,
    createReport,
    deleteReport,
    getReport,
    getReportImage,
    listAllReports,
    listReports,
    replaceReportImage,
    updateReport,
} from './reports'

// The shared client has its own tests; here it only matters what is sent through it.
vi.mock('./api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./api')>()),
    sendAuthorized: vi.fn(),
}))

const image = new File(['photo'], 'road.jpg', { type: 'image/jpeg' })

function report(id: Id, overrides: Partial<ReportResponse> = {}): ReportResponse {
    return {
        id,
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
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:00Z',
        version: 0,
        ...overrides,
    }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const page = (items: unknown[], number = 0, totalPages = 1) =>
    json({ items, page: number, size: 100, totalElements: items.length, totalPages })
const sent = (call = 0) => vi.mocked(sendAuthorized).mock.calls[call]
const sentJson = () => JSON.parse(sent()[1]!.body as string)

beforeEach(() => {
    vi.mocked(sendAuthorized).mockReset()
})

describe('sending reports', () => {
    it('creates a report with its data and one image', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(json(report(41), 201))
        const data = { latitude: 65.3172, longitude: 21.4794, snowDepthCm: 12 }

        expect(await createReport(data, image)).toEqual(report(41))
        const [path, init] = sent()
        expect(path).toBe('/reports')
        expect(init?.method).toBe('POST')
        const body = init?.body as FormData
        expect([...body.keys()]).toEqual(['report', 'image'])
        expect(body.get('image')).toMatchObject({ name: 'road.jpg', type: 'image/jpeg' })
        expect((body.get('report') as File).type).toBe('application/json')
    })

    it('confirms the surface with the version it is based on', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(json(report(41, { surfaceType: 'ICE', version: 3 })))
        await confirmReportSurface(41, { version: 2, surfaceType: 'ICE' })

        expect(sent()).toEqual(['/reports/41/surface-confirmation', expect.objectContaining({ method: 'PUT' })])
        expect(sentJson()).toEqual({ version: 2, surfaceType: 'ICE' })
    })

    it('sends only the changed fields', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(json(report(41)))
        await updateReport(41, { version: 2, snowDepthCm: 15 })

        expect(sent()).toEqual(['/reports/41', expect.objectContaining({ method: 'PATCH' })])
        expect(sentJson()).toEqual({ version: 2, snowDepthCm: 15 })
    })

    it('replaces the image with the version it is based on', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(json(report(41)))
        await replaceReportImage(41, 2, image)

        expect(sent()).toEqual(['/reports/41/image', expect.objectContaining({ method: 'PUT' })])
        const body = sent()[1]?.body as FormData
        expect(body.get('version')).toBe('2')
        expect(body.get('image')).toMatchObject({ name: 'road.jpg' })
    })

    it('deletes a report with the version it is based on', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(new Response(null, { status: 204 }))
        await expect(deleteReport(41, 2)).resolves.toBeUndefined()
        expect(sent()).toEqual(['/reports/41?version=2', { method: 'DELETE' }])
    })
})

describe('reading reports', () => {
    it('sends every filter that is set, and leaves out the others', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(page([]))
        await listReports({
            page: 0,
            size: 20,
            sort: 'createdAt,desc',
            userId: undefined,
            bbox: { west: 21, south: 65, east: 22, north: 66 },
        })

        const [path, query] = sent()[0].split('?')
        expect(path).toBe('/reports')
        expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
            page: '0',
            size: '20',
            sort: 'createdAt,desc',
            bbox: '21,65,22,66',
        })
    })

    it('loads every page, without repeating a report', async () => {
        vi.mocked(sendAuthorized)
            .mockResolvedValueOnce(page([report(3), report(2)], 0, 2))
            .mockResolvedValueOnce(page([report(2), report(1)], 1, 2))

        expect((await listAllReports()).map(({ id }) => id)).toEqual([3, 2, 1])
        expect(sendAuthorized).toHaveBeenCalledTimes(2)
    })

    it('stops at an empty page, also when the server says there are more', async () => {
        vi.mocked(sendAuthorized).mockResolvedValueOnce(page([report(1)], 0, 9)).mockResolvedValueOnce(page([], 1, 9))
        expect(await listAllReports()).toHaveLength(1)
        expect(sendAuthorized).toHaveBeenCalledTimes(2)
    })

    it('makes a local address of an image', async () => {
        setAccessToken('test-token')
        vi.mocked(sendAuthorized).mockResolvedValue(new Response('photo'))
        expect(await getReportImage(41)).toBe('blob:test-photo')
        expect(sent()).toEqual(['/reports/41/image', expect.objectContaining({ cache: 'no-store' })])
    })
})

describe('reports errors', () => {
    it('passes a refused change on', async () => {
        const conflict = new ApiError(409, { code: 'REPORT_VERSION_CONFLICT' })
        vi.mocked(sendAuthorized).mockRejectedValue(conflict)
        await expect(updateReport(41, { version: 1 })).rejects.toBe(conflict)
        await expect(deleteReport(41, 1)).rejects.toBe(conflict)
    })

    it('does not return half a list when a later page fails', async () => {
        const failure = new ApiError(503)
        vi.mocked(sendAuthorized).mockResolvedValueOnce(page([report(1)], 0, 2)).mockRejectedValueOnce(failure)
        await expect(listAllReports()).rejects.toBe(failure)
    })

    it.each([
        { name: 'no ID', body: { ...report(1), id: undefined } },
        { name: 'an ID that is too large', body: { ...report(1), id: 2 ** 53 } },
        { name: 'a depth that is text', body: { ...report(1), snowDepthCm: '12' } },
        { name: 'no position', body: { ...report(1), latitude: null } },
    ])('refuses a report with $name', async ({ body }) => {
        vi.mocked(sendAuthorized).mockResolvedValue(json(body))
        await expect(getReport(1)).rejects.toBeInstanceOf(ApiError)
    })

    it('refuses a list with one broken report', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(page([report(1), { id: 2 }]))
        await expect(listReports()).rejects.toBeInstanceOf(ApiError)
    })

    it('makes no address of an image that arrives after logout', async () => {
        setAccessToken('test-token')
        vi.mocked(sendAuthorized).mockImplementation(async () => {
            clearAccessToken()
            return new Response('photo')
        })
        await expect(getReportImage(41)).rejects.toMatchObject({ status: 401 })
    })
})
