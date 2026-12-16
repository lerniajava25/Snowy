import { Link } from 'react-router-dom'
import type { ReportResponse } from '../../types/api'
import { formatClockTime, formatSnowDepth } from '../../utils/format'
import { ChevronRightIcon, ClockIcon } from '../icons'
import ReportThumbnail from '../report/ReportThumbnail'
import { reportTitle } from '../report/reportTitle'
import { confirmedSurfaceLabel } from '../report/types'

type MeasurementCardProps = {
    report: ReportResponse
    // Who sent it, when the list has more than the user's own and the name is known.
    author?: string
    fromRequest: boolean
}

// One sent measurement under Klara. Shows the user-confirmed surface only, never the AI suggestion.
function MeasurementCard({ report, author, fromRequest }: MeasurementCardProps) {
    const details = [
        author,
        formatSnowDepth(report.snowDepthCm),
        confirmedSurfaceLabel(report) ?? 'Väglag okänt',
    ].filter(Boolean)

    return (
        <li>
            <Link to={`/rapporter/${report.id}`} className="measurement-card">
                <ReportThumbnail reportId={report.id} fromRequest={fromRequest} />
                <span className="measurement-card__text">
                    <span className="measurement-card__title">{reportTitle(report)}</span>
                    <span className="measurement-card__details">{details.join(' · ')}</span>
                    <span className="report-row__when">
                        <ClockIcon />
                        <time dateTime={report.createdAt}>{formatClockTime(report.createdAt)}</time>
                    </span>
                    {/* What the blue circle shows, for screen readers: read last, after the time. */}
                    {fromRequest && <span className="visually-hidden">Från uppdrag</span>}
                </span>
                <ChevronRightIcon className="measurement-card__chevron" />
            </Link>
        </li>
    )
}

export default MeasurementCard
