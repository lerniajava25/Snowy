import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken, setCurrentUser } from '../auth/session'
import { ApiError } from '../services/api'
import {
    acceptMeasurementRequest,
    cancelMeasurementRequest,
    getMeasurementRequest,
    listAllMeasurementRequests,
} from '../services/measurementRequests'
import type { MeasurementRequestResponse } from '../types/api'
import { useMeasurementRequests, useMeasurementRequestsLoader } from './useMeasurementRequests'
import { useRequestActions } from './useRequestActions'

vi.mock('../services/measurementRequests')

function request(overrides: Partial<MeasurementRequestResponse> = {}): MeasurementRequestResponse {
    return {
        id: 9,
        organizationId: 1,
        requestedBy: 12,
        assignedTo: null,
        assignmentType: 'BROADCAST',
        sourceReportId: null,
        resultReportId: null,
        latitude: 65.3172,
        longitude: 21.4794,
        message: 'Mät snödjupet vid busshållplatsen.',
        status: 'PENDING',
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:00Z',
        completedAt: null,
        ...overrides,
    }
}

const waiting = request()
const other = request({ id: 10 })
const taken = request({ status: 'IN_PROGRESS', assignedTo: 7 })
const takenByOther = request({ status: 'IN_PROGRESS', assignedTo: 8 })

// The actions together with the shared list they update, which starts with two requests.
async function renderActions() {
    vi.mocked(listAllMeasurementRequests).mockResolvedValueOnce([waiting, other])
    const { result } = renderHook(() => {
        useMeasurementRequestsLoader()
        return { actions: useRequestActions(), requests: useMeasurementRequests().requests }
    })
    await waitFor(() => expect(result.current.requests).toEqual([waiting, other]))
    return result
}

beforeEach(() => {
    vi.resetAllMocks()
    // The list is loaded again after every change. That load never finishes here, so the tests see the change itself.
    vi.mocked(listAllMeasurementRequests).mockReturnValue(new Promise(() => {}))
    setAccessToken('my-token')
    setCurrentUser({
        id: 7,
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'Testsson',
        role: 'USER',
        organization: { id: 1, name: 'Piteå kommun' },
    })
})

describe('a confirmed change', () => {
    it('shows a notice and updates the shared list', async () => {
        vi.mocked(acceptMeasurementRequest).mockResolvedValue(taken)
        const result = await renderActions()

        const outcome = await act(() => result.current.actions.run('accept', 9))

        expect(outcome).toEqual({ done: true, request: taken })
        expect(result.current.actions.notice).toBe('Du har tagit uppdraget. Nu kan du utföra mätningen.')
        expect(result.current.actions.error).toBeNull()
        expect(result.current.actions.running).toBeNull()
        expect(result.current.requests).toEqual([taken, other])
    })

    it('changes nothing until the server has answered', async () => {
        let answer!: (request: MeasurementRequestResponse) => void
        vi.mocked(cancelMeasurementRequest).mockReturnValue(
            new Promise((resolve) => {
                answer = resolve
            }),
        )
        const result = await renderActions()

        act(() => void result.current.actions.run('cancel', 9))
        expect(result.current.actions.running).toEqual({ action: 'cancel', id: 9 })
        expect(result.current.actions.notice).toBeNull()
        expect(result.current.requests).toEqual([waiting, other])

        const cancelled = request({ status: 'CANCELLED' })
        await act(async () => answer(cancelled))
        expect(result.current.actions.notice).toBe('Förfrågan är avbruten.')
        expect(result.current.requests).toEqual([cancelled, other])
    })

    it('sends one request for a quick double tap', async () => {
        vi.mocked(acceptMeasurementRequest).mockResolvedValue(taken)
        const result = await renderActions()

        const outcomes = await act(() =>
            Promise.all([result.current.actions.run('accept', 9), result.current.actions.run('accept', 9)]),
        )

        expect(acceptMeasurementRequest).toHaveBeenCalledTimes(1)
        expect(outcomes).toEqual([{ done: true, request: taken }, { done: false }])
    })
})

describe('a change the server refuses', () => {
    it('removes the request on 404 and says it is no longer available', async () => {
        vi.mocked(acceptMeasurementRequest).mockRejectedValue(new ApiError(404))
        const result = await renderActions()

        const outcome = await act(() => result.current.actions.run('accept', 9))

        expect(outcome).toEqual({ done: false, request: null })
        expect(result.current.actions.error).toEqual({
            title: 'Uppdraget kunde inte tas',
            text: 'Förfrågan är inte längre tillgänglig för dig.',
        })
        expect(result.current.requests).toEqual([other])
    })

    it('reads the request again on 409 and shows how it is now', async () => {
        vi.mocked(acceptMeasurementRequest).mockRejectedValue(new ApiError(409, { code: 'INVALID_STATE_TRANSITION' }))
        vi.mocked(getMeasurementRequest).mockResolvedValue(takenByOther)
        const result = await renderActions()

        const outcome = await act(() => result.current.actions.run('accept', 9))

        expect(getMeasurementRequest).toHaveBeenCalledWith(9)
        expect(outcome).toEqual({ done: false, request: takenByOther })
        expect(result.current.actions.error).toEqual({
            title: 'Uppdraget kunde inte tas',
            text: 'Förfrågan har ändrats. Vi har laddat om den.',
        })
        expect(result.current.requests).toEqual([takenByOther, other])
        // Never sent again on its own.
        expect(acceptMeasurementRequest).toHaveBeenCalledTimes(1)
    })

    it('removes the request when it cannot be read after a 409, because someone else took it', async () => {
        vi.mocked(acceptMeasurementRequest).mockRejectedValue(new ApiError(409, { code: 'INVALID_STATE_TRANSITION' }))
        vi.mocked(getMeasurementRequest).mockRejectedValue(new ApiError(404))
        const result = await renderActions()

        const outcome = await act(() => result.current.actions.run('accept', 9))

        expect(outcome).toEqual({ done: false, request: null })
        expect(result.current.actions.error).toEqual({
            title: 'Uppdraget kunde inte tas',
            text: 'Förfrågan har ändrats och är inte längre tillgänglig för dig.',
        })
        expect(result.current.requests).toEqual([other])
    })

    it('shows no error on 401, since the login page says why', async () => {
        vi.mocked(acceptMeasurementRequest).mockRejectedValue(new ApiError(401, { code: 'UNAUTHENTICATED' }))
        const result = await renderActions()

        const outcome = await act(() => result.current.actions.run('accept', 9))

        expect(outcome.done).toBe(false)
        expect(result.current.actions.error).toBeNull()
        expect(result.current.actions.notice).toBeNull()
    })
})

describe('a change without an answer', () => {
    it.each([
        ['accept', acceptMeasurementRequest, 'Vi vet inte om du fick uppdraget'],
        ['cancel', cancelMeasurementRequest, 'Vi vet inte om förfrågan avbröts'],
    ] as const)('says that nobody knows if it was saved, and offers a retry (%s)', async (action, send, title) => {
        vi.mocked(send).mockRejectedValue(new TypeError('Failed to fetch'))
        const result = await renderActions()

        const outcome = await act(() => result.current.actions.run(action, 9))

        expect(outcome.done).toBe(false)
        expect(result.current.actions.error).toEqual({
            title,
            text: 'Det gick inte att ansluta. Kontrollera din internetanslutning och försök igen.',
            retry: { action, id: 9 },
        })
        expect(result.current.requests).toEqual([waiting, other])
        expect(send).toHaveBeenCalledTimes(1)
    })

    it('clears the error when the retry works', async () => {
        vi.mocked(acceptMeasurementRequest)
            .mockRejectedValueOnce(new TypeError('Failed to fetch'))
            .mockResolvedValueOnce(taken)
        const result = await renderActions()
        await act(() => result.current.actions.run('accept', 9))

        await act(() => result.current.actions.run('accept', 9))

        expect(result.current.actions.error).toBeNull()
        expect(result.current.actions.notice).toBe('Du har tagit uppdraget. Nu kan du utföra mätningen.')
    })
})
