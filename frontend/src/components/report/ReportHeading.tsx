import { useRef, useState } from 'react'
import { formatDayHeading, formatTime } from '../../utils/format'
import type { useReportImage } from '../../hooks/useReportImage'
import { CameraIcon } from '../icons'
import PhotoViewer from './PhotoViewer'
import { reportTitle } from './reportTitle'
import type { Coordinates } from './types'

type ReportHeadingProps = {
    image: ReturnType<typeof useReportImage>
    position: Coordinates
    createdAt: string
}

const PHOTO_ALT = 'Bild av vägbanan'

// Top of a sent report: a small photo with the place and time beside it, like the rows in Rapporter.
// Tapping the photo shows it larger.
function ReportHeading({ image, position, createdAt }: ReportHeadingProps) {
    const [viewing, setViewing] = useState(false)
    const photoRef = useRef<HTMLButtonElement>(null)

    // Safari does not focus buttons on tap, so closing the viewer cannot rely on the browser to restore focus.
    function closeViewer() {
        setViewing(false)
        requestAnimationFrame(() => photoRef.current?.focus())
    }

    return (
        <div className="report-heading">
            {image.url ? (
                <button
                    ref={photoRef}
                    type="button"
                    className="report-heading__photo"
                    aria-label="Visa större bild av vägbanan"
                    onClick={() => setViewing(true)}
                >
                    <img src={image.url} alt="" onError={image.markBroken} />
                </button>
            ) : (
                <div className="report-heading__photo">
                    <CameraIcon />
                </div>
            )}
            {viewing && image.url && <PhotoViewer url={image.url} alt={PHOTO_ALT} onClose={closeViewer} />}
            <div className="report-heading__text">
                <h2 className="report-heading__title">{reportTitle(position)}</h2>
                <p className="report-heading__time">
                    <time dateTime={createdAt}>
                        {formatDayHeading(createdAt)}, {formatTime(createdAt)}
                    </time>
                </p>
                {image.failed && (
                    <p className="report-heading__error" role="status">
                        Bilden kunde inte hämtas.{' '}
                        <button type="button" onClick={image.retry}>
                            Försök igen
                        </button>
                    </p>
                )}
            </div>
        </div>
    )
}

export default ReportHeading
