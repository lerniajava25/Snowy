import { useEffect, useState } from 'react'
import { revokeObjectUrl } from '../services/api'
import { getReportImage } from '../services/reports'
import type { Id } from '../types/api'

type Loaded = { run: number; url: string | null }

// The photo of one report as a blob URL, revoked when the page closes. Pass null until the report is loaded.
// The rest of the report works without it, so a failure is only reported as `failed`.
export function useReportImage(id: Id | null) {
    const [run, setRun] = useState(0)
    const [loaded, setLoaded] = useState<Loaded | null>(null)

    useEffect(() => {
        if (id === null) return
        const controller = new AbortController()
        let objectUrl: string | null = null

        getReportImage(id, controller.signal)
            .then((url) => {
                if (controller.signal.aborted) {
                    revokeObjectUrl(url)
                    return
                }
                objectUrl = url
                setLoaded({ run, url })
            })
            .catch(() => {
                if (!controller.signal.aborted) setLoaded({ run, url: null })
            })

        return () => {
            controller.abort()
            if (objectUrl) revokeObjectUrl(objectUrl)
        }
    }, [id, run])

    const current = loaded?.run === run ? loaded : null
    return {
        url: current?.url ?? null,
        failed: current !== null && current.url === null,
        retry: () => setRun((value) => value + 1),
        // The bytes arrived but the browser could not show them.
        markBroken: () => setLoaded({ run, url: null }),
    }
}
