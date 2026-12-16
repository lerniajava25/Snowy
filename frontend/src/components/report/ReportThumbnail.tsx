import { useEffect, useRef, useState } from 'react'
import { revokeObjectUrl } from '../../services/api'
import { getReportImage } from '../../services/reports'
import type { Id } from '../../types/api'
import { CameraIcon, ClipboardIcon } from '../icons'

// At most this many photos load at the same time; the rest wait their turn.
const MAX_CONCURRENT = 3
// Starts loading a little before the row scrolls into view.
const PRELOAD_MARGIN = '200px 0px'

let activeLoads = 0
const waiting: (() => void)[] = []

// Waits for a free loading slot. Resolves with a release function (safe to call more than once);
// rejects and leaves the queue if the signal aborts first.
function acquireSlot(signal: AbortSignal): Promise<() => void> {
    return new Promise((resolve, reject) => {
        const grant = () => {
            activeLoads++
            let released = false
            resolve(() => {
                if (released) return
                released = true
                activeLoads--
                waiting.shift()?.()
            })
        }
        if (activeLoads < MAX_CONCURRENT) {
            grant()
            return
        }
        const onAbort = () => {
            const index = waiting.indexOf(start)
            if (index !== -1) waiting.splice(index, 1)
            reject(signal.reason)
        }
        const start = () => {
            signal.removeEventListener('abort', onAbort)
            grant()
        }
        waiting.push(start)
        signal.addEventListener('abort', onAbort, { once: true })
    })
}

type ReportThumbnailProps = {
    reportId: Id
    // Sent for a measurement request: a blue circle with a clipboard on the corner. Decorative; the card
    // says "Från uppdrag" to screen readers.
    fromRequest?: boolean
}

// The report photo as a small thumbnail. It loads only once the row is near the screen, and its blob URL
// is revoked when the row unmounts. The camera placeholder (decorative) shows while loading, when there is
// no image and if loading fails.
function ReportThumbnail({ reportId, fromRequest = false }: ReportThumbnailProps) {
    const ref = useRef<HTMLSpanElement>(null)
    const [visible, setVisible] = useState(false)
    const [url, setUrl] = useState<string | null>(null)

    useEffect(() => {
        const element = ref.current
        if (visible || !element) return

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    setVisible(true)
                    observer.disconnect()
                }
            },
            { rootMargin: PRELOAD_MARGIN },
        )
        observer.observe(element)
        return () => observer.disconnect()
    }, [visible])

    useEffect(() => {
        if (!visible) return

        const controller = new AbortController()
        let objectUrl: string | null = null
        let release: (() => void) | null = null

        acquireSlot(controller.signal)
            .then((releaseSlot) => {
                release = releaseSlot
                return getReportImage(reportId, controller.signal)
            })
            .then((imageUrl) => {
                if (controller.signal.aborted) {
                    revokeObjectUrl(imageUrl)
                    return
                }
                objectUrl = imageUrl
                setUrl(imageUrl)
            })
            // A failed photo keeps the placeholder; the row itself still works.
            .catch(() => {})
            .finally(() => release?.())

        return () => {
            controller.abort()
            release?.()
            if (objectUrl) revokeObjectUrl(objectUrl)
        }
    }, [visible, reportId])

    const thumbnail = (
        <span ref={ref} className="report-row__thumb">
            {url ? (
                <img src={url} alt="Foto från mätningen" className="report-row__photo" onError={() => setUrl(null)} />
            ) : (
                <CameraIcon />
            )}
        </span>
    )
    if (!fromRequest) return thumbnail

    // The circle sits outside the thumbnail, which clips its photo.
    return (
        <span className="report-thumb">
            {thumbnail}
            <span className="report-thumb__from-request" aria-hidden="true">
                <ClipboardIcon />
            </span>
        </span>
    )
}

export default ReportThumbnail
