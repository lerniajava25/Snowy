import { useCallback, useEffect, useState } from 'react'
import type { ReportRegion } from '../components/map/geo'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { listAllReports } from '../services/reports'
import type { ReportResponse } from '../types/api'

type LoadStatus = 'idle' | 'loading' | 'loaded' | 'error'

// Loads the reports inside an area or around a measuring place, newest first.
// GET /reports is asked for the region's bbox; the exact shape is checked here.
// A new region cancels the outdated request.
export function useRegionReports(region: ReportRegion | null) {
    const [attempt, setAttempt] = useState(0)
    // Reports of the last region that loaded. Kept while the same region reloads after an error.
    const [loaded, setLoaded] = useState<{ key: string; reports: ReportResponse[] } | null>(null)
    // The request (region and attempt) that finished last, and its error message, if any.
    const [settled, setSettled] = useState<{ requestId: string; error: string | null } | null>(null)

    const requestId = region ? `${region.key}#${attempt}` : null

    useEffect(() => {
        if (!region) return

        const controller = new AbortController()
        const id = `${region.key}#${attempt}`

        listAllReports({ bbox: region.bbox, sort: 'createdAt,desc' }, controller.signal)
            .then((items) => {
                if (controller.signal.aborted) return
                setLoaded({ key: region.key, reports: items.filter((report) => region.contains(report)) })
                setSettled({ requestId: id, error: null })
            })
            .catch((loadError: unknown) => {
                if (controller.signal.aborted) return
                // No message for 401: the session has ended and RequireAuth shows the login page.
                if (loadError instanceof ApiError && loadError.status === 401) return
                setSettled({ requestId: id, error: getErrorMessage(loadError) || null })
            })

        return () => controller.abort()
    }, [region, attempt])

    const retry = useCallback(() => setAttempt((current) => current + 1), [])

    // Reports of a previous region are never shown for the current one.
    const reports = region && loaded?.key === region.key ? loaded.reports : null
    const current = settled?.requestId === requestId ? settled : null
    // While retrying, the previous error of the same region stays visible (its retry button shows a spinner).
    const sameRegion = region !== null && settled?.requestId.startsWith(`${region.key}#`) === true
    const error = current ? current.error : sameRegion ? (settled?.error ?? null) : null

    let status: LoadStatus = 'idle'
    if (region) status = current === null ? 'loading' : current.error ? 'error' : 'loaded'

    return { reports, status, error, retry }
}
