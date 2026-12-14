import { forwardRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { isWeatherPreviewEnabled } from '../../services/weather'
import type { ReportResponse } from '../../types/api'
import { formatRecentTime } from '../../utils/format'
import { ChevronRightIcon, CloseIcon, MapPinIcon } from '../icons'
import ErrorBanner from '../ui/ErrorBanner'
import { ReportRowSkeleton } from '../report/ReportDayList'
import type { Area } from './areas'
import AreaWeather from './AreaWeather'
import { placeNear, type MeasuringPlace } from './measuringPlaces'
import PlaceIcon from './PlaceIcon'

type AreaSheetProps = {
    area: Area
    places: MeasuringPlace[]
    // Reports in the area, newest first. null until the first load has finished.
    reports: ReportResponse[] | null
    error: string | null
    retrying: boolean
    onRetry: () => void
    onSelectPlace: (place: MeasuringPlace) => void
    // Collapses the sheet to its peek bar (AreaSheetPeek).
    onClose: () => void
    // A message for the whole map (e.g. location access), shown under the header.
    notice?: ReactNode
}

function placeCountText(count: number): string {
    if (count === 0) return 'Inga mätplatser'
    return count === 1 ? '1 mätplats' : `${count} mätplatser`
}

// Bottom card for the selected area: its measuring places and the latest report time.
const AreaSheet = forwardRef<HTMLHeadingElement, AreaSheetProps>(function AreaSheet(
    { area, places, reports, error, retrying, onRetry, onSelectPlace, onClose, notice },
    headingRef,
) {
    const latest = reports?.[0]
    const subtitle = latest
        ? `${placeCountText(places.length)} · uppdaterad ${formatRecentTime(latest.createdAt)}`
        : placeCountText(places.length)

    // Latest report per place; reports are already newest first.
    const latestByPlace = new Map<string, ReportResponse>()
    for (const report of reports ?? []) {
        const place = placeNear(report)
        if (place && !latestByPlace.has(place.id)) latestByPlace.set(place.id, report)
    }

    return (
        <>
            <div className="sheet__header">
                <div className="sheet__titles">
                    <h2 ref={headingRef} tabIndex={-1} className="sheet__title">
                        {area.name}
                    </h2>
                    <p className="sheet__subtitle">{subtitle}</p>
                </div>
                <button type="button" className="icon-button close-button sheet__close" onClick={onClose} aria-label="Stäng">
                    <CloseIcon />
                </button>
            </div>
            {notice}
            {/* SMHI weather is a development preview behind VITE_WEATHER_PREVIEW (see services/weather.ts). */}
            {isWeatherPreviewEnabled() && <AreaWeather area={area} />}

            {error && <ErrorBanner message={error} onRetry={onRetry} retrying={retrying} />}

            {places.length === 0 ? (
                <div className="sheet__empty">
                    <span className="sheet__empty-symbol" aria-hidden="true">
                        <MapPinIcon />
                    </span>
                    <h3 className="sheet__empty-title">Inga mätplatser här ännu</h3>
                    <p className="sheet__empty-text">
                        {area.name} har inga mätplatser. Du kan ändå göra en mätning på platsen där du står.
                    </p>
                </div>
            ) : (
                <ul className="place-list">
                    {places.map((place) => {
                        const report = latestByPlace.get(place.id)
                        let detail: string | null = null
                        if (report) detail = `Senast mätt ${formatRecentTime(report.createdAt)}`
                        else if (reports) detail = 'Inte mätt ännu'

                        return (
                            <li key={place.id}>
                                <button
                                    type="button"
                                    className="place-row"
                                    data-place-id={place.id}
                                    onClick={() => onSelectPlace(place)}
                                >
                                    <PlaceIcon />
                                    <span className="place-row__text">
                                        <span className="place-row__name">{place.name}</span>
                                        {detail !== null ? (
                                            <span className="place-row__detail">{detail}</span>
                                        ) : (
                                            !error && <span className="skeleton-line skeleton-line--small" style={{ width: 96 }} />
                                        )}
                                    </span>
                                    <ChevronRightIcon className="place-row__chevron" />
                                </button>
                            </li>
                        )
                    })}
                </ul>
            )}

            {/* Under the list rather than in the header, so the header only holds the title and the X.
                Also shown without measuring places: reports can still exist in the area. */}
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
                        <span className="sheet__peek-hint">Visa mätplatser</span>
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
