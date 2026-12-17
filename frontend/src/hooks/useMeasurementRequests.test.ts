import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, getSessionId, setAccessToken, setCurrentUser } from '../auth/session'
import { ApiError } from '../services/api'
import { listAllMeasurementRequests } from '../services/measurementRequests'
import type { Id, MeasurementRequestResponse } from '../types/api'
import { applyMeasurementRequest, useMeasurementRequests, useMeasurementRequestsLoader } from './useMeasurementRequests'

vi.mock('../services/measurementRequests')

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
        message: `Uppdrag ${id}`,
        status: 'PENDING',
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:00Z',
        completedAt: null,
        ...overrides,
    }
}

function signIn(id: Id, token: string) {
    setAccessToken(token)
    setCurrentUser({
        id,
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'Testsson',
        role: 'USER',
        organization: { id: 1, name: 'Piteå kommun' },
    })
}

// A load that the test finishes itself.
function pendingLoad() {
    let finish!: (requests: MeasurementRequestResponse[]) => void
    const promise = new Promise<MeasurementRequestResponse[]>((resolve) => {
        finish = resolve
    })
    vi.mocked(listAllMeasurementRequests).mockReturnValueOnce(promise)
    return finish
}

// The list as a page sees it, with the loader that AppLayout runs. The list lives in the module, and the loader
// empties it when it unmounts, which the shared setup does after every test: each test starts without a list.
function renderList() {
    return renderHook(() => {
        useMeasurementRequestsLoader()
        return useMeasurementRequests()
    }).result
}

async function renderLoadedList(requests: MeasurementRequestResponse[]) {
    vi.mocked(listAllMeasurementRequests).mockResolvedValueOnce(requests)
    const list = renderList()
    await waitFor(() => expect(list.current.requests).toEqual(requests))
    return list
}

beforeEach(() => {
    vi.mocked(listAllMeasurementRequests).mockReset()
    // Later loads never finish unless a test says so, so it sees the list as the change itself left it.
    vi.mocked(listAllMeasurementRequests).mockReturnValue(new Promise(() => {}))
    signIn(7, 'my-token')
})

describe('loading', () => {
    it('has no list until the first load has finished', async () => {
        const finish = pendingLoad()
        const list = renderList()
        expect(list.current).toMatchObject({ requests: null, loading: true, error: null })

        await act(async () => finish([request(1)]))

        expect(list.current).toMatchObject({ requests: [request(1)], loading: false, error: null })
    })

    it('keeps the loaded list when a refresh fails, and has an error until the retry works', async () => {
        const list = await renderLoadedList([request(1)])

        vi.mocked(listAllMeasurementRequests).mockRejectedValueOnce(new ApiError(503))
        await act(async () => list.current.retry())
        expect(list.current.requests).toEqual([request(1)])
        expect(list.current.error).toBe('Tjänsten är tillfälligt otillgänglig. Försök igen om en stund.')

        vi.mocked(listAllMeasurementRequests).mockResolvedValueOnce([request(1), request(2)])
        await act(async () => list.current.retry())
        expect(list.current).toMatchObject({ requests: [request(1), request(2)], error: null })
    })
})

describe('applyMeasurementRequest', () => {
    const taken = request(1, { status: 'IN_PROGRESS', assignedTo: 7 })

    it.each([
        ['there was no session', null],
        ['it belongs to an earlier session', 'old-token'],
    ])('ignores the result when %s', async (_, token) => {
        const list = await renderLoadedList([request(1)])

        act(() => applyMeasurementRequest(1, taken, token))

        expect(list.current.requests).toEqual([request(1)])
        expect(listAllMeasurementRequests).toHaveBeenCalledTimes(1)
    })

    it('replaces a request in the list, in the same place, and loads the list again', async () => {
        const list = await renderLoadedList([request(2), request(1), request(3)])

        act(() => applyMeasurementRequest(1, taken, getSessionId()))

        expect(list.current.requests).toEqual([request(2), taken, request(3)])
        expect(listAllMeasurementRequests).toHaveBeenCalledTimes(2)
    })

    it('adds a request it does not know first', async () => {
        const list = await renderLoadedList([request(1)])

        act(() => applyMeasurementRequest(2, request(2), getSessionId()))

        expect(list.current.requests).toEqual([request(2), request(1)])
    })

    it('removes a request the user may no longer see', async () => {
        const list = await renderLoadedList([request(1), request(2)])

        act(() => applyMeasurementRequest(1, null, getSessionId()))

        expect(list.current.requests).toEqual([request(2)])
    })

    it('is not undone by a load that started before the change', async () => {
        const list = await renderLoadedList([request(1)])
        const finishOldLoad = pendingLoad()
        act(() => list.current.retry())

        act(() => applyMeasurementRequest(1, taken, getSessionId()))
        await act(async () => finishOldLoad([request(1)]))

        expect(list.current.requests).toEqual([taken])
    })
})

describe('when the session changes', () => {
    it('empties the list when the user signs out', async () => {
        const list = await renderLoadedList([request(1)])

        act(() => clearAccessToken())

        expect(list.current).toMatchObject({ requests: null, loading: false, error: null })
        expect(listAllMeasurementRequests).toHaveBeenCalledTimes(1)
    })

    it('empties the list when someone else signs in, and loads theirs', async () => {
        const list = await renderLoadedList([request(1)])
        const finish = pendingLoad()

        act(() => signIn(8, 'their-token'))
        expect(list.current).toMatchObject({ requests: null, loading: true })

        await act(async () => finish([request(2)]))
        expect(list.current.requests).toEqual([request(2)])
    })

    it('never shows a load that finishes after the user has signed out', async () => {
        const finish = pendingLoad()
        const list = renderList()

        act(() => clearAccessToken())
        await act(async () => finish([request(1)]))

        expect(list.current.requests).toBeNull()
    })
})
