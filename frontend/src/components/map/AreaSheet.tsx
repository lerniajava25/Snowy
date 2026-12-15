import { forwardRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { isWeatherPreviewEnabled } from '../../services/weather'
import type { ReportResponse } from '../../types/api'
import { formatRecentTime } from '../../utils/format'
import { ChevronRightIcon, CloseIcon, MapPinIcon } from '../icons'
import ErrorBanner from '../ui/ErrorBanner'
import ReportDayList, { ReportRowSkeleton } from '../report/ReportDayList'
import { reportTitle } from '../report/reportTitle'
import type { Area } from './areas'
import AreaWeather from './AreaWeather'

// How many of the latest measurements the sheet shows; "Visa alla mätningar" opens the full list.
const LATEST_COUNT = 3

type AreaSheetProps = {
    area: Area
    // Reports in the area, newest first. null until the first load has finished.
    reports: ReportResponse[] | null
    error: string | null
    retrying: boolean
    onRetry: () => void
    // Collapses the sheet to its peek bar (AreaSheetPeek).
    onClose: () => void
    // A message for the whole map (e.g. location access), shown under the header.
    notice?: ReactNode
}

// Bottom card for the selected area: its latest measurements.
const AreaSheet = forwardRef<HTMLHeadingElement, AreaSheetProps>(function AreaSheet(
    { area, reports, error, retrying, onRetry, onClose, notice },
    headingRef,
) {
    const latest = reports?.[0]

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
                    <h3 className="sheet__empty-title">Inga mätningar här ännu</h3>
                    <p className="sheet__empty-text">
                        {area.name} har inga mätningar än. Tryck på Ny mätning för att göra den första.
                    </p>
                </div>
            )}

            {reports && reports.length > 0 && (
                <ReportDayList reports={reports.slice(0, LATEST_COUNT)} titleOf={reportTitle} />
            )}

            {/* Under the list rather than in the header, so the header only holds the title and the X. */}
            <Link to={`/rapporter?omrade=${area.id}`} className="sheet__more">
                Visa alla mätningar
                <span className="visually-hidden"> i {area.name}</span>
                <ChevronRightIcon className="sheet__more-chevron" />
            </Link>
        </>
    )
})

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
