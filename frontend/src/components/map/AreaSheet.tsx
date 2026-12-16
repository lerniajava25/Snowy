import { forwardRef, useId, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { isWeatherPreviewEnabled } from '../../services/weather'
import type { Id, MeasurementRequestResponse, ReportResponse } from '../../types/api'
import { formatClockTime, formatRecentTime, formatSnowDepth, formatTimeAgo } from '../../utils/format'
import { ChevronRightIcon, ClipboardIcon, ClockIcon, CloseIcon, MapPinIcon, ProfileIcon } from '../icons'
import ErrorBanner from '../ui/ErrorBanner'
import { ReportRowSkeleton } from '../report/ReportDayList'
import ReportThumbnail from '../report/ReportThumbnail'
import { confirmedSurfaceLabel } from '../report/types'
import type { Area } from './areas'
import AreaWeather from './AreaWeather'
import { findArea } from './geo'

// How many of the newest measurements the sheet shows.
const LATEST_COUNT = 3
// How many of the newest open requests the sheet shows; the rest are on the district's page.
const REQUEST_COUNT = 2

type AreaSheetProps = {
    area: Area
    // Reports in the area, newest first. null until the first load has finished.
    reports: ReportResponse[] | null
    // Open (PENDING or IN_PROGRESS) requests anywhere; the sheet shows the ones in its area.
    openRequests: MeasurementRequestResponse[]
    // Reports sent for a request (their resultReportId), marked with the blue circle as under Klara.
    fromRequestIds?: ReadonlySet<Id | null>
    error: string | null
    retrying: boolean
    onRetry: () => void
    // Collapses the sheet to its peek bar (AreaSheetPeek).
    onClose: () => void
    // A message for the whole map (e.g. location access), shown under the header.
    notice?: ReactNode
}

// Bottom card for the selected area: its open requests and its newest measurements.
const AreaSheet = forwardRef<HTMLHeadingElement, AreaSheetProps>(function AreaSheet(
    { area, reports, openRequests, fromRequestIds, error, retrying, onRetry, onClose, notice },
    headingRef,
) {
    const requestsHeadingId = useId()
    const reportsHeadingId = useId()
    const latest = reports?.[0]
    const areaRequests = openRequests
        .filter((request) => findArea(request)?.id === area.id)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    const hasRequests = areaRequests.length > 0
    // The empty state sits under "Senaste mätningar" when that heading is shown.
    const EmptyHeading = hasRequests ? 'h4' : 'h3'

    return (
        <>
            <div className="sheet__header">
                <div className="sheet__titles">
                    <h2 ref={headingRef} tabIndex={-1} className="sheet__title">
                        {area.name}
                    </h2>
                    {reports ? (
                        <p className="sheet__subtitle">
                            {latest ? `Senast mätt ${formatRecentTime(latest.createdAt)}` : 'Inga mätningar än'}
                        </p>
                    ) : (
                        !error && <span className="skeleton-line skeleton-line--small" style={{ width: 120 }} />
                    )}
                </div>
                <button type="button" className="icon-button close-button sheet__close" onClick={onClose} aria-label="Stäng">
                    <CloseIcon />
                </button>
            </div>
            {notice}
            {/* SMHI weather is a development preview behind VITE_WEATHER_PREVIEW (see services/weather.ts). */}
            {isWeatherPreviewEnabled() && <AreaWeather area={area} />}

            {/* Hidden when the area has no open requests. */}
            {hasRequests && (
                <section className="sheet__section" aria-labelledby={requestsHeadingId}>
                    <h3 id={requestsHeadingId} className="sheet__section-title">
                        Öppna uppdrag
                    </h3>
                    <ul className="sheet__rows">
                        {areaRequests.slice(0, REQUEST_COUNT).map((request) => (
                            <AreaRequestRow key={request.id} request={request} />
                        ))}
                    </ul>
                    {areaRequests.length > REQUEST_COUNT && (
                        <Link to={`/rapporter?omrade=${area.id}`} className="sheet__more">
                            Visa alla ({areaRequests.length}){' '}
                            <span className="visually-hidden">uppdrag i {area.name}</span>
                            <ChevronRightIcon className="sheet__more-chevron" />
                        </Link>
                    )}
                </section>
            )}

            <section className="sheet__section" aria-labelledby={hasRequests ? reportsHeadingId : undefined}>
                {/* Only needed to tell the two lists apart. */}
                {hasRequests && (
                    <h3 id={reportsHeadingId} className="sheet__section-title">
                        Senaste mätningar
                    </h3>
                )}

                {error && <ErrorBanner message={error} onRetry={onRetry} retrying={retrying} />}

                {reports === null && !error && (
                    <div className="sheet__skeleton-rows" role="status">
                        <span className="visually-hidden">Hämtar mätningar…</span>
                        <ReportRowSkeleton />
                        <ReportRowSkeleton />
                    </div>
                )}

                {reports?.length === 0 && (
                    <div className="sheet__empty">
                        <span className="sheet__empty-symbol" aria-hidden="true">
                            <MapPinIcon />
                        </span>
                        <EmptyHeading className="sheet__empty-title">Inga mätningar här ännu</EmptyHeading>
                        <p className="sheet__empty-text">
                            {area.name} har inga mätningar än. Tryck på Ny mätning för att göra den första.
                        </p>
                    </div>
                )}

                {reports && reports.length > 0 && (
                    <ul className="sheet__rows">
                        {reports.slice(0, LATEST_COUNT).map((report) => (
                            <AreaReportRow key={report.id} report={report} fromRequest={fromRequestIds?.has(report.id) ?? false} />
                        ))}
                    </ul>
                )}

                {/* The full list, only when the sheet does not already show every measurement. */}
                {reports && reports.length > LATEST_COUNT && (
                    <Link to={`/rapporter?omrade=${area.id}`} className="sheet__more">
                        Visa alla
                        <span className="visually-hidden"> mätningar i {area.name}</span>
                        <ChevronRightIcon className="sheet__more-chevron" />
                    </Link>
                )}
            </section>
        </>
    )
})

// What was measured and when; the sheet heading already says where. Only the user-confirmed surface is
// shown, never the AI suggestion.
function AreaReportRow({ report, fromRequest }: { report: ReportResponse; fromRequest: boolean }) {
    const surface = confirmedSurfaceLabel(report) ?? 'Väglag okänt'

    return (
        <li>
            <Link to={`/rapporter/${report.id}`} className="report-row sheet-row">
                <ReportThumbnail reportId={report.id} fromRequest={fromRequest} />
                <span className="report-row__text">
                    <span className="sheet-row__title">
                        {formatSnowDepth(report.snowDepthCm)} · {surface}
                    </span>
                    <span className="sheet-row__detail report-row__when">
                        <ClockIcon />
                        <time dateTime={report.createdAt}>{formatClockTime(report.createdAt)}</time>
                    </span>
                    {/* What the blue circle shows, for screen readers: read last, after the time. */}
                    {fromRequest && <span className="visually-hidden">Från uppdrag</span>}
                </span>
                <ChevronRightIcon className="report-row__chevron" />
            </Link>
        </li>
    )
}

// An open request in the area, in the same card style as the measurements: the message on one line and how
// long ago it was sent. Orange tile with a clipboard while it waits, blue with a person once someone has taken
// it. Colour alone does not tell the status (WCAG 1.4.1): the icon shows it too, and the link's name says it.
export function AreaRequestRow({ request }: { request: MeasurementRequestResponse }) {
    const inProgress = request.status === 'IN_PROGRESS'
    const timeAgo = formatTimeAgo(request.createdAt)

    return (
        <li>
            <Link
                to={`/forfragningar/${request.id}`}
                className="report-row sheet-row"
                aria-label={`Uppdrag, ${inProgress ? 'pågår' : 'väntar'}: ${request.message}, ${timeAgo}`}
            >
                <span className={`sheet-row__tile${inProgress ? ' sheet-row__tile--in-progress' : ''}`} aria-hidden="true">
                    {inProgress ? <ProfileIcon /> : <ClipboardIcon />}
                </span>
                <span className="report-row__text">
                    <span className="sheet-row__title sheet-row__title--single">{request.message}</span>
                    <span className="sheet-row__detail report-row__when">
                        <ClockIcon />
                        <time dateTime={request.createdAt}>{timeAgo}</time>
                    </span>
                </span>
                <ChevronRightIcon className="report-row__chevron" />
            </Link>
        </li>
    )
}

type AreaSheetPeekProps = {
    area: Area
    onExpand: () => void
    // Same as AreaSheet's notice: a location problem stays visible (with its retry) while collapsed.
    notice?: ReactNode
}

// The collapsed area sheet: only the area name. Tapping it (or dragging the grabber up) opens the sheet again.
export const AreaSheetPeek = forwardRef<HTMLButtonElement, AreaSheetPeekProps>(function AreaSheetPeek(
    { area, onExpand, notice },
    buttonRef,
) {
    return (
        <>
            <div className="sheet__header">
                <h2 className="sheet__title">
                    <button ref={buttonRef} type="button" className="sheet__peek" onClick={onExpand}>
                        <span className="sheet__peek-name">{area.name}</span>
                        <span className="sheet__peek-hint">Visa mätningar</span>
                    </button>
                </h2>
            </div>
            {notice}
        </>
    )
})

// "Hem – laddar": shown while the position is being fetched.
export function AreaSheetSkeleton() {
    return (
        <>
            <div className="sheet__header" aria-hidden="true">
                <div className="sheet__titles sheet__titles--skeleton">
                    <span className="skeleton-line skeleton-line--title" style={{ width: 140 }} />
                    <span className="skeleton-line" style={{ width: 200 }} />
                </div>
            </div>
            <div className="sheet__skeleton-rows">
                <ReportRowSkeleton />
                <ReportRowSkeleton />
            </div>
        </>
    )
}

export default AreaSheet
