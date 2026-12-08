import { latLngBounds, type LatLngExpression, type Map as LeafletMap } from 'leaflet'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AttributionControl, Circle, MapContainer, Marker, Popup, TileLayer } from 'react-leaflet'
import { hasRole, useCurrentUserRole } from '../auth/roles'
import { LocateIcon } from '../components/icons'
import AreaLayer from '../components/map/AreaLayer'
import AreaSearch from '../components/map/AreaSearch'
import AreaSheet, { AreaSheetSkeleton } from '../components/map/AreaSheet'
import type { Area } from '../components/map/areas'
import { areaRegion, findArea, findAreaById, nearestArea } from '../components/map/geo'
import LocationRequired from '../components/map/LocationRequired'
import MapLegend from '../components/map/MapLegend'
import MeasuringPlaceSheet from '../components/map/MeasuringPlaceSheet'
import NewReportLink from '../components/map/NewReportLink'
import {
    findPlaceById,
    MEASURING_PLACES,
    placeNear,
    placesInArea,
    priorityLabels,
    type MeasuringPlace,
} from '../components/map/measuringPlaces'
import {
    DEFAULT_CENTER,
    DEFAULT_ZOOM,
    measuringPlaceIcon,
    type PlaceBadge,
    reportPinIcon,
    TILE_ATTRIBUTION,
    TILE_URL,
    USER_ZOOM,
    userIcon,
} from '../components/map/mapSetup'
import OutsideAreaCard from '../components/map/OutsideAreaCard'
import '../components/map/sheets.css'
import ErrorBanner from '../components/ui/ErrorBanner'
import Spinner from '../components/ui/Spinner'
import { useGeolocation } from '../hooks/useGeolocation'
import { useRegionReports } from '../hooks/useRegionReports'
import { useVisibleReports } from '../hooks/useVisibleReports'
import type { ReportResponse } from '../types/api'
import { surfaceTypeLabels } from '../types/labels'
import { formatRecentTime, formatSnowDepth } from '../utils/format'
import './MapPage.css'

const DEFAULT_POINT = { latitude: DEFAULT_CENTER[0], longitude: DEFAULT_CENTER[1] }
// Close enough to read street names, wide enough to see the nearby measuring places.
const HOME_ZOOM = 14

// Shown when the position cannot be fetched for other reasons than a denied permission.
const LOCATION_UNAVAILABLE_MESSAGE =
    'Snowy behöver din plats för att visa var du är, men den kunde inte hämtas. ' +
    'Kontrollera att platstjänster är påslagna på enheten. Plats kräver också en säker anslutning (https). ' +
    'Kartan visar en standardposition så länge.'

// AGENT and ADMIN see a dot on measuring places with a report from the last RECENT_HOURS hours.
const RECENT_HOURS = 24

// Popups pan clear of the search field and the legend at the top of the map.
const POPUP_PADDING_TOP_LEFT: [number, number] = [16, 130]

function MapPage() {
    const [map, setMap] = useState<LeafletMap | null>(null)
    const location = useGeolocation()
    const visibleReports = useVisibleReports(map)
    // The map instance that has been centered on the user; a remounted map (after Plats behövs) centers again.
    const centeredMap = useRef<LeafletMap | null>(null)
    const areaHeadingRef = useRef<HTMLHeadingElement>(null)
    const sheetRef = useRef<HTMLElement>(null)
    const { position } = location
    // Coordinators (AGENT, ADMIN) see recent activity on the pins; USER sees priorities.
    const isCoordinator = hasRole(useCurrentUserRole(), 'AGENT')

    // An area chosen with the search; otherwise the user's area (or the nearest one) is shown.
    const [chosenAreaId, setChosenAreaId] = useState<string | null>(null)
    const [placeId, setPlaceId] = useState<string | null>(null)
    const [outsideDismissed, setOutsideDismissed] = useState(false)

    const userArea = position ? findArea(position) : undefined
    const isOutside = location.status === 'ok' && position !== null && userArea === undefined
    const autoArea = userArea ?? (position ? nearestArea(position) : (findArea(DEFAULT_POINT) ?? nearestArea(DEFAULT_POINT)))
    const selectedArea = findAreaById(chosenAreaId) ?? autoArea
    const selectedPlace = findPlaceById(placeId)
    const areaPlaces = placesInArea(selectedArea)
    const areaReports = useRegionReports(areaRegion(selectedArea))

    // Places with a report from the last RECENT_HOURS hours, among the reports already loaded
    // for the visible map and for the selected area (no extra request).
    const recentSince = Date.now() - RECENT_HOURS * 60 * 60 * 1000
    const recentlyMeasured = new Set(
        [...visibleReports.reports, ...(areaReports.reports ?? [])]
            .filter((report) => Date.parse(report.createdAt) >= recentSince)
            .map((report) => placeNear(report)?.id),
    )

    function placeBadge(place: MeasuringPlace): PlaceBadge {
        if (isCoordinator) return recentlyMeasured.has(place.id) ? 'recent' : 'none'
        if (place.priority === 'HIGH') return 'high'
        return place.priority === 'MEDIUM' ? 'medium' : 'none'
    }

    const showOutsideCard = isOutside && !outsideDismissed && chosenAreaId === null && !selectedPlace

    // Center on the user once, when the first position arrives. Later updates leave the view alone.
    useEffect(() => {
        if (!map || !position || centeredMap.current === map) return
        centeredMap.current = map
        setViewAboveSheet(map, [position.latitude, position.longitude], HOME_ZOOM)
    }, [map, position])

    // The sheet covers the lower part of the map, so "center" means the middle of the visible part above it.
    function setViewAboveSheet(target: LeafletMap, center: LatLngExpression, zoom: number) {
        const sheetHeight = sheetRef.current?.offsetHeight ?? 0
        const point = target.project(center, zoom).add([0, sheetHeight / 2])
        target.setView(target.unproject(point, zoom), zoom)
    }

    function centerOnUser() {
        if (!map || !position) return
        setViewAboveSheet(map, [position.latitude, position.longitude], Math.max(map.getZoom(), USER_ZOOM))
    }

    function selectArea(area: Area) {
        setChosenAreaId(area.id)
        setPlaceId(null)
        if (map) {
            // Keep the area clear of the search field at the top and the bottom sheet.
            map.fitBounds(latLngBounds(area.polygon), {
                paddingTopLeft: [24, 140],
                paddingBottomRight: [24, (sheetRef.current?.offsetHeight ?? 0) + 16],
            })
        }
        // The area sheet may only mount on the next render (e.g. when a place sheet was open).
        requestAnimationFrame(() => areaHeadingRef.current?.focus())
    }

    function selectPlace(place: MeasuringPlace) {
        setPlaceId(place.id)
        // The place's area becomes the selected area, so closing the place shows where it belongs.
        const area = findArea(place)
        if (area) setChosenAreaId(area.id)
    }

    function closePlace() {
        setPlaceId(null)
        // Return focus to the area sheet's heading, which replaces the closed sheet.
        requestAnimationFrame(() => areaHeadingRef.current?.focus())
    }

    function retryLocation() {
        setOutsideDismissed(false)
        location.retry?.()
    }

    if (location.status === 'denied') {
        return (
            <div className="map-page">
                <LocationRequired onRetry={retryLocation} />
            </div>
        )
    }

    const loadingPosition = location.status === 'loading'

    return (
        <div className="map-page">
            <h1 className="visually-hidden">Karta</h1>

            <div className="map-page__body">
                <MapContainer
                    ref={setMap}
                    className="map-page__map"
                    center={DEFAULT_CENTER}
                    zoom={DEFAULT_ZOOM}
                    zoomControl={false}
                    attributionControl={false}
                    // One world copy only, so the visible area never crosses the date line.
                    maxBounds={[[-90, -180], [90, 180]]}
                    maxBoundsViscosity={1}
                    minZoom={3}
                >
                    <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
                    {/* Top right, since the bottom of the map is covered by the sheet. */}
                    <AttributionControl position="topright" prefix={false} />
                    <AreaLayer selectedAreaId={selectedArea.id} />

                    {visibleReports.reports.map((report) => (
                        <ReportMarker key={report.id} report={report} />
                    ))}

                    {MEASURING_PLACES.map((place) => (
                        <PlaceMarker
                            key={place.id}
                            place={place}
                            badge={placeBadge(place)}
                            isCoordinator={isCoordinator}
                            selected={place.id === placeId}
                            onSelect={selectPlace}
                        />
                    ))}

                    {position && (
                        <>
                            {location.accuracy !== null && (
                                <Circle
                                    center={[position.latitude, position.longitude]}
                                    radius={location.accuracy}
                                    pathOptions={{ className: 'user-accuracy' }}
                                    interactive={false}
                                />
                            )}
                            <Marker
                                position={[position.latitude, position.longitude]}
                                icon={userIcon}
                                interactive={false}
                                keyboard={false}
                            />
                        </>
                    )}
                </MapContainer>

                <div className="map-page__top">
                    <AreaSearch onSelect={selectArea} />
                    {/* TODO: "Mycket snö just nu i <område>" chip from the design. Skipped until there is a data source. */}
                    <div className="map-page__tools">
                        <MapLegend mode={isCoordinator ? 'recent' : 'priority'} recentHours={RECENT_HOURS} />
                        <button
                            type="button"
                            className="map-page__locate"
                            onClick={centerOnUser}
                            disabled={!map || !position}
                            aria-label="Centrera kartan på min position"
                        >
                            <LocateIcon />
                        </button>
                    </div>
                    {location.status === 'unavailable' && (
                        <ErrorBanner
                            title="Din plats visas inte"
                            message={LOCATION_UNAVAILABLE_MESSAGE}
                            onRetry={location.retry ? retryLocation : undefined}
                        />
                    )}
                    {visibleReports.error && (
                        <ErrorBanner
                            message={visibleReports.error}
                            onRetry={visibleReports.retry}
                            retrying={visibleReports.status === 'loading'}
                        />
                    )}
                </div>

                {loadingPosition && (
                    <p className="map-page__position-status" role="status">
                        <Spinner decorative />
                        Hämtar din position…
                    </p>
                )}

                <section
                    ref={sheetRef}
                    className={`sheet${selectedPlace ? ' sheet--place' : ''}${showOutsideCard ? ' sheet--compact' : ' sheet--with-action'}`}
                    aria-label={selectedPlace ? `Mätplats ${selectedPlace.name}` : `Område ${selectedArea.name}`}
                >
                    <div className="sheet__handle" aria-hidden="true" />
                    <div className="sheet__content">
                        {loadingPosition ? (
                            <AreaSheetSkeleton />
                        ) : showOutsideCard ? (
                            <OutsideAreaCard
                                nearestArea={autoArea}
                                onRetry={retryLocation}
                                onDismiss={() => {
                                    setOutsideDismissed(true)
                                    requestAnimationFrame(() => areaHeadingRef.current?.focus())
                                }}
                            />
                        ) : selectedPlace ? (
                            <MeasuringPlaceSheet key={selectedPlace.id} place={selectedPlace} onClose={closePlace} />
                        ) : (
                            <AreaSheet
                                ref={areaHeadingRef}
                                area={selectedArea}
                                places={areaPlaces}
                                reports={areaReports.reports}
                                error={areaReports.error}
                                retrying={areaReports.status === 'loading'}
                                onRetry={areaReports.retry}
                                onSelectPlace={selectPlace}
                            />
                        )}
                    </div>
                    {/* Floats over the bottom of the scrolling content; the outside card has its own actions. */}
                    {!showOutsideCard && <NewReportLink />}
                </section>
            </div>
        </div>
    )
}

// The pin's accessible name says what its color or dot shows.
// Coordinators get a 'recent' or 'none' badge; USER always gets a priority (Låg is the plain blue pin).
function placeLabel(place: MeasuringPlace, badge: PlaceBadge, isCoordinator: boolean): string {
    if (!isCoordinator) return `${place.name}, prioritet ${priorityLabels[place.priority]}`
    return badge === 'recent' ? `${place.name}, mätt senaste ${RECENT_HOURS} timmarna` : place.name
}

type PlaceMarkerProps = {
    place: MeasuringPlace
    badge: PlaceBadge
    isCoordinator: boolean
    selected: boolean
    onSelect: (place: MeasuringPlace) => void
}

// Focusable with Tab (Leaflet gives it role="button"); Enter or Space opens the place like a tap.
function PlaceMarker({ place, badge, isCoordinator, selected, onSelect }: PlaceMarkerProps) {
    const label = placeLabel(place, badge, isCoordinator)
    const icon = useMemo(() => measuringPlaceIcon(label, badge, selected), [label, badge, selected])

    return (
        <Marker
            position={[place.latitude, place.longitude]}
            icon={icon}
            zIndexOffset={1000}
            eventHandlers={{
                click: () => onSelect(place),
                keydown: (event) => {
                    const key = (event.originalEvent as KeyboardEvent).key
                    if (key === 'Enter' || key === ' ') {
                        event.originalEvent.preventDefault()
                        onSelect(place)
                    }
                },
            }}
        />
    )
}

// Shows the user-confirmed surface only; the AI suggestion is never presented as confirmed.
function ReportMarker({ report }: { report: ReportResponse }) {
    const snowDepth = formatSnowDepth(report.snowDepthCm)
    const icon = useMemo(
        () => reportPinIcon(`Rapport: ${snowDepth} snö, ${formatRecentTime(report.createdAt)}`),
        [snowDepth, report.createdAt],
    )

    return (
        <Marker position={[report.latitude, report.longitude]} icon={icon}>
            <Popup autoPanPaddingTopLeft={POPUP_PADDING_TOP_LEFT}>
                {/* Compact, so it fits in the visible map between the search field and the bottom sheet. */}
                <p className="map-popup__title">Rapport</p>
                <p>
                    {report.surfaceType ? surfaceTypeLabels[report.surfaceType] : 'Underlag ej bekräftat'} · {snowDepth}
                </p>
                <p className="map-popup__meta">
                    Rapporterad <time dateTime={report.createdAt}>{formatRecentTime(report.createdAt)}</time>
                </p>
            </Popup>
        </Marker>
    )
}

export default MapPage
