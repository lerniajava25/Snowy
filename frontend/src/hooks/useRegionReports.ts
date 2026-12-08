import { useCallback, useEffect, useState } from 'react'
import type { ReportRegion } from '../components/map/geo'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { listAllReports } from '../services/reports'
import type { ReportResponse } from '../types/api'

type LoadStatus = 'idle' | 'loading' | 'loaded' | 'error'

// The current request. run is unique for every request (each region change and each retry), so a
// result can only ever match the request that produced it. visit changes only with the region.
type Request = { key: string | null; visit: number; run: number }

// The request that finished last, and its error message, if any.
type Settled = { run: number; visit: number; error: string | null }

// Loads the reports inside an area or around a measuring place, newest first.
// GET /reports is asked for the region's bbox; the exact shape is checked here.
// A new region cancels the outdated request.
export function useRegionReports(region: ReportRegion | null) {
    const key = region?.key ?? null
    const [request, setRequest] = useState<Request>({ key, visit: 0, run: 0 })
    // Reports of the last region that loaded. Kept while the same region reloads.
    const [loaded, setLoaded] = useState<{ key: string; reports: ReportResponse[] } | null>(null)
    const [settled, setSettled] = useState<Settled | null>(null)

    // A new region starts a new visit and run (React's "adjust state when a prop changes" pattern).
    if (request.key !== key) {
        setRequest({ key, visit: request.visit + 1, run: request.run + 1 })
    }

    const { run, visit } = request
    useEffect(() => {
        if (!region) return

        const controller = new AbortController()

        listAllReports({ bbox: region.bbox, sort: 'createdAt,desc' }, controller.signal)
            .then((items) => {
                if (controller.signal.aborted) return
                setLoaded({ key: region.key, reports: items.filter((report) => region.contains(report)) })
                setSettled({ run, visit, error: null })
            })
            .catch((loadError: unknown) => {
                if (controller.signal.aborted) return
                // No message for 401: the session has ended and RequireAuth shows the login page.
                if (loadError instanceof ApiError && loadError.status === 401) return
                setSettled({ run, visit, error: getErrorMessage(loadError) || null })
            })

        return () => controller.abort()
    }, [region, run, visit])

    const retry = useCallback(() => setRequest((current) => ({ ...current, run: current.run + 1 })), [])

    // Reports of a previous region are never shown for the current one.
    const reports = region && loaded?.key === region.key ? loaded.reports : null
    const current = settled?.run === run ? settled : null
    // While retrying, the error of this visit stays visible (its retry button shows a spinner).
    // Coming back to a region later starts over: an old error is not shown.
    const error = current ? current.error : settled?.visit === visit ? settled.error : null

    let status: LoadStatus = 'idle'
    if (region) status = current === null ? 'loading' : current.error ? 'error' : 'loaded'

    return { reports, status, error, retry }
}
