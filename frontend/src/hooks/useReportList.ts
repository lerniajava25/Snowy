import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { listReports } from '../services/reports'
import type { Id, ReportResponse } from '../types/api'

const PAGE_SIZE = 20

// Which reports to list: the user's own, or everyone's in the organization (AGENT and ADMIN;
// the backend decides what is visible either way).
export type ReportListFilter = { kind: 'mine'; userId: Id } | { kind: 'all' }

// What is being requested. run is unique per request, so a result only ever matches the request
// that produced it. key changes with the filter and starts the list over; visit changes with it.
type Request = { key: string; visit: number; page: number; run: number }

type Loaded = { key: string; reports: ReportResponse[]; nextPage: number | null; total: number }

type Settled = { run: number; visit: number; error: string | null }

function filterKey(filter: ReportListFilter | null): string {
    if (!filter) return ''
    return filter.kind === 'mine' ? `mine:${filter.userId}` : 'all'
}

// Reports newest first, PAGE_SIZE at a time. loadMore appends the next page; rows already shown
// stay while it loads. A new filter cancels the outdated request and starts from page 0.
export function useReportList(filter: ReportListFilter | null) {
    const key = filterKey(filter)
    const [request, setRequest] = useState<Request>({ key, visit: 0, page: 0, run: 0 })
    const [loaded, setLoaded] = useState<Loaded | null>(null)
    const [settled, setSettled] = useState<Settled | null>(null)

    // A new filter starts over (React's "adjust state when a prop changes" pattern).
    if (request.key !== key) {
        setRequest({ key, visit: request.visit + 1, page: 0, run: request.run + 1 })
    }

    const { page, run, visit } = request
    const userId = filter?.kind === 'mine' ? filter.userId : undefined
    const active = filter !== null
    useEffect(() => {
        if (!active) return

        const controller = new AbortController()

        listReports({ page, size: PAGE_SIZE, sort: 'createdAt,desc', userId }, controller.signal)
            .then((result) => {
                if (controller.signal.aborted) return
                setLoaded((current) => {
                    // Offset paging can repeat a report when new ones arrive meanwhile, so skip known IDs.
                    const previous = page > 0 && current?.key === key ? current.reports : []
                    const known = new Set(previous.map((report) => report.id))
                    const added = result.items.filter((report) => !known.has(report.id))
                    const nextPage = page + 1 < result.totalPages && result.items.length > 0 ? page + 1 : null
                    return { key, reports: [...previous, ...added], nextPage, total: result.totalElements }
                })
                setSettled({ run, visit, error: null })
            })
            .catch((loadError: unknown) => {
                if (controller.signal.aborted) return
                // No message for 401: the session has ended and RequireAuth shows the login page.
                if (loadError instanceof ApiError && loadError.status === 401) return
                setSettled({ run, visit, error: getErrorMessage(loadError) || null })
            })

        return () => controller.abort()
    }, [active, key, page, run, visit, userId])

    const list = loaded?.key === key ? loaded : null
    const current = settled?.run === run ? settled : null
    const loading = active && current === null
    // The error stays visible while its retry runs (the retry button shows a spinner).
    // Switching back to a tab later starts over: an old error is not shown.
    const error = current ? current.error : settled?.visit === visit ? settled.error : null

    // Retries the failed request: the first page, or the page that "Visa fler" asked for.
    const retry = useCallback(() => setRequest((currentRequest) => ({ ...currentRequest, run: currentRequest.run + 1 })), [])

    const nextPage = list?.nextPage ?? null
    const loadMore = useCallback(() => {
        if (nextPage === null) return
        setRequest((currentRequest) => ({ ...currentRequest, page: nextPage, run: currentRequest.run + 1 }))
    }, [nextPage])

    return {
        // null until the first page of this filter has loaded.
        reports: list?.reports ?? null,
        // How many there are on the server, loaded or not. null until the first page has loaded.
        total: list?.total ?? null,
        loading,
        error,
        retry,
        hasMore: nextPage !== null,
        loadMore,
    }
}
