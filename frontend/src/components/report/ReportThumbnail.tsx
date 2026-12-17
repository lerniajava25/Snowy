import { useEffect, useState } from 'react'
import { useNearScreen } from '../../hooks/useNearScreen'
import { revokeObjectUrl } from '../../services/api'
import { acquireSlot } from '../../services/imageSlots'
import { getReportImage } from '../../services/reports'
import type { Id } from '../../types/api'
import { CameraIcon, ClipboardIcon } from '../icons'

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
    const { ref, visible } = useNearScreen<HTMLSpanElement>()
    const [url, setUrl] = useState<string | null>(null)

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
