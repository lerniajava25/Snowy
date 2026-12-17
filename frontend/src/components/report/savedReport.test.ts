import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../services/api'
import { completeMeasurementRequest, getMeasurementRequest } from '../../services/measurementRequests'
import { createReport, getReport } from '../../services/reports'
import type { CreateReportRequest, MeasurementRequestResponse, ReportResponse } from '../../types/api'
import { hasCorrections, isUncertain, saveReport } from './savedReport'

vi.mock('../../services/reports')
vi.mock('../../services/measurementRequests')

const report: CreateReportRequest = { latitude: 65.3172, longitude: 21.4794, snowDepthCm: 12, description: 'Vid bron' }
const withoutComment: CreateReportRequest = { latitude: 65.3172, longitude: 21.4794, snowDepthCm: 12 }
const photo = new File(['one'], 'one.jpg', { type: 'image/jpeg' })
const otherPhoto = new File(['two'], 'two.jpg', { type: 'image/jpeg' })

function saved(overrides: Partial<ReportResponse> = {}): ReportResponse {
    return {
        id: 41,
        organizationId: 1,
        userId: 7,
        latitude: 65.3172,
        longitude: 21.4794,
        snowDepthCm: 12,
        description: 'Vid bron',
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
        version: 3,
        ...overrides,
    }
}

const uppdrag: MeasurementRequestResponse = {
    id: 9,
    organizationId: 1,
    requestedBy: 12,
    assignedTo: 7,
    assignmentType: 'BROADCAST',
    sourceReportId: null,
    resultReportId: null,
    latitude: 65.3172,
    longitude: 21.4794,
    message: 'Mät på bron.',
    status: 'IN_PROGRESS',
    createdAt: '2026-12-15T07:00:00Z',
    updatedAt: '2026-12-15T07:30:00Z',
    completedAt: null,
}
const completed: MeasurementRequestResponse = { ...uppdrag, status: 'COMPLETED', resultReportId: 41 }

const conflict = new ApiError(409)

beforeEach(() => {
    vi.resetAllMocks()
})

describe('saveReport', () => {
    it('creates a report when there is no request', async () => {
        vi.mocked(createReport).mockResolvedValue(saved())

        const result = await saveReport(report, photo, undefined, [])

        expect(result).toEqual({ id: 41, version: 3, corrections: {}, image: null })
        expect(createReport).toHaveBeenCalledExactlyOnceWith(report, photo)
        expect(completeMeasurementRequest).not.toHaveBeenCalled()
    })

    it('completes the request when the report answers one', async () => {
        vi.mocked(completeMeasurementRequest).mockResolvedValue({ measurementRequest: completed, report: saved() })

        const result = await saveReport(report, photo, uppdrag, [])

        expect(result).toEqual({ id: 41, version: 3, corrections: {}, image: null })
        expect(completeMeasurementRequest).toHaveBeenCalledExactlyOnceWith(9, report, photo)
        expect(createReport).not.toHaveBeenCalled()
    })

    it('passes a failure on without looking for an earlier report', async () => {
        const failure = new ApiError(503)
        vi.mocked(completeMeasurementRequest).mockRejectedValue(failure)

        await expect(saveReport(report, photo, uppdrag, [photo])).rejects.toBe(failure)
        expect(getMeasurementRequest).not.toHaveBeenCalled()
    })
})

// The answer to an earlier try was lost, and the new try is refused since the request is completed already.
describe('saveReport after a lost answer', () => {
    beforeEach(() => {
        vi.mocked(completeMeasurementRequest).mockRejectedValue(conflict)
        vi.mocked(getMeasurementRequest).mockResolvedValue(completed)
        vi.mocked(getReport).mockResolvedValue(saved())
    })

    it('goes on with the report the earlier try saved', async () => {
        const result = await saveReport(report, photo, uppdrag, [photo])

        expect(result).toEqual({ id: 41, version: 3, corrections: {}, image: null })
        expect(getReport).toHaveBeenCalledExactlyOnceWith(41)
        expect(hasCorrections(result)).toBe(false)
    })

    it('finds what the user changed after the lost answer', async () => {
        const result = await saveReport({ ...report, snowDepthCm: 15 }, photo, uppdrag, [photo])

        expect(result.corrections).toEqual({ snowDepthCm: 15 })
        expect(result.image).toBeNull()
        expect(hasCorrections(result)).toBe(true)
    })

    it('finds a comment the user removed', async () => {
        const result = await saveReport(withoutComment, photo, uppdrag, [photo])

        expect(result.corrections).toEqual({ description: null })
    })

    it('counts no comment as the same as an empty one on the server', async () => {
        vi.mocked(getReport).mockResolvedValue(saved({ description: null }))
        const result = await saveReport(withoutComment, photo, uppdrag, [photo])

        expect(hasCorrections(result)).toBe(false)
    })

    it('keeps the new photo when an earlier try had another one', async () => {
        const result = await saveReport(report, otherPhoto, uppdrag, [photo])

        expect(result.image).toBe(otherPhoto)
        expect(hasCorrections(result)).toBe(true)
    })

    it('keeps the photo when any of several earlier tries had another one', async () => {
        const result = await saveReport(report, photo, uppdrag, [otherPhoto, photo])

        expect(result.image).toBe(photo)
    })

    it('passes the conflict on when no earlier answer was lost', async () => {
        await expect(saveReport(report, photo, uppdrag, [])).rejects.toBe(conflict)
        expect(getMeasurementRequest).not.toHaveBeenCalled()
    })

    it('passes the conflict on when the request was cancelled instead', async () => {
        vi.mocked(getMeasurementRequest).mockResolvedValue({ ...uppdrag, status: 'CANCELLED' })

        await expect(saveReport(report, photo, uppdrag, [photo])).rejects.toBe(conflict)
        expect(getReport).not.toHaveBeenCalled()
    })
})

describe('isUncertain', () => {
    it('is uncertain without an answer, or with one that could not be read', () => {
        expect(isUncertain(new TypeError('Failed to fetch'))).toBe(true)
        expect(isUncertain(new ApiError(201))).toBe(true)
    })

    it('is certain when the server refused', () => {
        expect(isUncertain(new ApiError(400))).toBe(false)
        expect(isUncertain(conflict)).toBe(false)
    })

    it.each([500, 502, 504])('is uncertain after %i, which does not say whether the write was saved', (status) => {
        expect(isUncertain(new ApiError(status))).toBe(true)
    })

    it('is certain after 503, when the server never handled the request', () => {
        expect(isUncertain(new ApiError(503))).toBe(false)
    })
})
