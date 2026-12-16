import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../services/api'
import { listReports } from '../services/reports'
import type { Id, ReportPage, ReportResponse } from '../types/api'
import { useReportList, type ReportListFilter } from './useReportList'

vi.mock('../services/reports')

const MINE: ReportListFilter = { kind: 'mine', userId: 7 }
const ALL: ReportListFilter = { kind: 'all' }

const report = (id: Id) => ({ id }) as ReportResponse

function page(ids: Id[], number = 0, totalPages = 1): ReportPage {
    return { items: ids.map(report), page: number, size: 20, totalElements: 40, totalPages }
}

function renderList(filter: ReportListFilter | null = MINE) {
    return renderHook((props) => useReportList(props), { initialProps: filter })
}

type Result = { current: ReturnType<typeof useReportList> }
const ids = (result: Result) => result.current.reports?.map(({ id }) => id) ?? null

beforeEach(() => {
    vi.resetAllMocks()
})

describe('useReportList', () => {
    it("asks for the user's own reports, newest first", async () => {
        vi.mocked(listReports).mockResolvedValue(page([2, 1]))
        const { result } = renderList()
        expect(result.current).toMatchObject({ reports: null, loading: true })

        await waitFor(() => expect(ids(result)).toEqual([2, 1]))
        expect(result.current).toMatchObject({ loading: false, error: null, hasMore: false, total: 40 })
        expect(listReports).toHaveBeenCalledExactlyOnceWith(
            { page: 0, size: 20, sort: 'createdAt,desc', userId: 7 },
            expect.any(AbortSignal),
        )
    })

    it('asks for nothing without a filter', () => {
        const { result } = renderList(null)
        expect(listReports).not.toHaveBeenCalled()
        expect(result.current).toMatchObject({ reports: null, loading: false })
    })

    it('adds the next page after the first, without repeating a report', async () => {
        vi.mocked(listReports).mockResolvedValueOnce(page([4, 3], 0, 2)).mockResolvedValueOnce(page([3, 2], 1, 2))
        const { result } = renderList()
        await waitFor(() => expect(result.current.hasMore).toBe(true))

        act(() => result.current.loadMore())
        expect(ids(result)).toEqual([4, 3])
        await waitFor(() => expect(ids(result)).toEqual([4, 3, 2]))
        expect(result.current.hasMore).toBe(false)
    })

    it('starts over with another filter, and drops an answer for the old one', async () => {
        let answerOld: (page: ReportPage) => void = () => {}
        vi.mocked(listReports)
            .mockReturnValueOnce(new Promise((resolve) => (answerOld = resolve)))
            .mockResolvedValueOnce(page([9]))
        const { result, rerender } = renderList(MINE)
        rerender(ALL)
        await waitFor(() => expect(ids(result)).toEqual([9]))

        await act(async () => answerOld(page([1])))
        expect(ids(result)).toEqual([9])
        expect(vi.mocked(listReports).mock.calls[1][0]).toMatchObject({ page: 0, userId: undefined })
    })
})

describe('useReportList errors', () => {
    it('has an error until the retry works', async () => {
        vi.mocked(listReports).mockRejectedValueOnce(new ApiError(503)).mockResolvedValueOnce(page([1]))
        const { result } = renderList()
        await waitFor(() => expect(result.current.error).toMatch(/tillfälligt otillgänglig/))
        expect(result.current.reports).toBeNull()

        act(() => result.current.retry())
        expect(result.current).toMatchObject({ loading: true, error: expect.any(String) })
        await waitFor(() => expect(ids(result)).toEqual([1]))
        expect(result.current.error).toBeNull()
    })

    it('keeps the first page when the next one fails, and retries only that', async () => {
        vi.mocked(listReports)
            .mockResolvedValueOnce(page([4, 3], 0, 2))
            .mockRejectedValueOnce(new TypeError('Failed to fetch'))
            .mockResolvedValueOnce(page([2], 1, 2))
        const { result } = renderList()
        await waitFor(() => expect(result.current.hasMore).toBe(true))

        act(() => result.current.loadMore())
        await waitFor(() => expect(result.current.error).toMatch(/inte att ansluta/))
        expect(ids(result)).toEqual([4, 3])

        act(() => result.current.retry())
        await waitFor(() => expect(ids(result)).toEqual([4, 3, 2]))
        expect(vi.mocked(listReports).mock.calls.map(([params]) => params?.page)).toEqual([0, 1, 1])
    })

    it('has no error on 401, since the login page says why', async () => {
        vi.mocked(listReports).mockRejectedValue(new ApiError(401))
        const { result } = renderList()
        await act(async () => {})
        expect(result.current.error).toBeNull()
    })
})
