import { Link } from 'react-router-dom'
import type { ReportResponse } from '../../types/api'
import { surfaceChoiceLabels } from '../../types/labels'
import { formatSnowDepth, formatTime, groupByDay } from '../../utils/format'
import { CameraIcon, ChevronRightIcon } from '../icons'
import './ReportDayList.css'

type ReportDayListProps = {
    // Sorted newest first.
    reports: ReportResponse[]
    titleOf: (report: ReportResponse) => string
    // Heading level of the day headings, so they fit the page outline.
    headingLevel?: 'h3' | 'h4'
}

// Reports grouped by day ("Idag", "Igår", "3 dec."), each row linking to the report.
// Shows the user-confirmed surface only; the AI suggestion is never presented as confirmed.
function ReportDayList({ reports, titleOf, headingLevel: Heading = 'h3' }: ReportDayListProps) {
    return (
        <div className="report-days">
            {groupByDay(reports, (report) => report.createdAt).map((group) => (
                <section key={group.key} className="report-days__group">
                    <Heading className="report-days__heading">{group.heading}</Heading>
                    <ul className="report-days__list">
                        {group.items.map((report) => (
                            <li key={report.id}>
                                <Link to={`/rapporter/${report.id}`} className="report-row">
                                    {/* Placeholder: loading every photo would need one authorized request per row. */}
                                    <span className="report-row__thumb" aria-hidden="true">
                                        <CameraIcon />
                                    </span>
                                    <span className="report-row__text">
                                        <span className="report-row__title">{titleOf(report)}</span>
                                        <span className="report-row__detail">
                                            {/* The user's confirmed value: their own UNKNOWN is "Annat", not "Okänt". */}
                                            {report.surfaceType
                                                ? surfaceChoiceLabels[report.surfaceType]
                                                : 'Underlag ej bekräftat'}
                                            {' · '}
                                            {formatSnowDepth(report.snowDepthCm)}
                                        </span>
                                    </span>
                                    <time className="report-row__time" dateTime={report.createdAt}>
                                        {formatTime(report.createdAt)}
                                    </time>
                                    <ChevronRightIcon className="report-row__chevron" />
                                </Link>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    )
}

export function ReportRowSkeleton() {
    return (
        <div className="report-row report-row--skeleton" aria-hidden="true">
            <span className="report-row__thumb" />
            <span className="report-row__text">
                <span className="skeleton-line" style={{ width: 150 }} />
                <span className="skeleton-line skeleton-line--small" style={{ width: 96 }} />
            </span>
        </div>
    )
}

export default ReportDayList
