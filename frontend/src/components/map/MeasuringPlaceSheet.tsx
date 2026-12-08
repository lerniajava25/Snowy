import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useRegionReports } from '../../hooks/useRegionReports'
import { CloseIcon } from '../icons'
import ReportDayList, { ReportRowSkeleton } from '../report/ReportDayList'
import ErrorBanner from '../ui/ErrorBanner'
import { areaOfPlace, placeRegion, type MeasuringPlace } from './measuringPlaces'
import { PlaceIcon, PriorityTag } from './PlacePriority'

// How many of the latest reports the sheet shows; "Visa alla" opens the full list.
const LATEST_COUNT = 5

type MeasuringPlaceSheetProps = {
    place: MeasuringPlace
    onClose: () => void
}

// "Mätplats – User": the place's latest reports (found with a small bbox around it), newest first.
function MeasuringPlaceSheet({ place, onClose }: MeasuringPlaceSheetProps) {
    const area = areaOfPlace(place)
    const { reports, status, error, retry } = useRegionReports(placeRegion(place))
    const headingRef = useRef<HTMLHeadingElement>(null)
    const hasTag = place.priority !== 'NONE'

    // Move focus into the sheet when it opens, so keyboard and screen reader users land on it.
    useEffect(() => {
        headingRef.current?.focus()
    }, [place.id])

    return (
        <>
            <div className="sheet__header sheet__header--place">
                {/* Same pin tile and tag as the row in the area list. */}
                <PlaceIcon priority={place.priority} />
                <div className="sheet__titles">
                    <h2 ref={headingRef} tabIndex={-1} className="sheet__title">
                        {place.name}
                    </h2>
                    {(area || hasTag) && (
                        <p className="sheet__subtitle sheet__meta">
                            {area?.name}
                            {area && hasTag && <span aria-hidden="true">·</span>}
                            <PriorityTag priority={place.priority} />
                        </p>
                    )}
                </div>
                <button
                    type="button"
                    className="icon-button sheet__close"
                    onClick={onClose}
                    aria-label="Stäng"
                >
                    <CloseIcon />
                </button>
            </div>

            {/* TODO: the design shows an "Instruktioner" field per place. There is no such field in the API yet. */}

            <section className="sheet__section" aria-labelledby="latest-measurements-heading">
                <div className="sheet__section-header">
                    <h3 id="latest-measurements-heading" className="sheet__section-title">
                        Senaste mätningarna
                    </h3>
                    <Link to={`/rapporter?matplats=${place.id}`} className="sheet__link">
                        Visa alla
                        <span className="visually-hidden"> rapporter från {place.name}</span>
                    </Link>
                </div>

                {error && <ErrorBanner message={error} onRetry={retry} retrying={status === 'loading'} />}

                {reports === null && !error && (
                    <div className="sheet__skeleton-rows" role="status">
                        <span className="visually-hidden">Hämtar mätningar…</span>
                        <ReportRowSkeleton />
                        <ReportRowSkeleton />
                    </div>
                )}

                {reports?.length === 0 && (
                    <p className="sheet__empty-text sheet__empty-text--left">
                        Inga mätningar här ännu. Tryck på Ny rapport för att göra den första.
                    </p>
                )}

                {reports && reports.length > 0 && (
                    <ReportDayList reports={reports.slice(0, LATEST_COUNT)} titleOf={() => place.name} headingLevel="h4" />
                )}
            </section>
        </>
    )
}

export default MeasuringPlaceSheet
