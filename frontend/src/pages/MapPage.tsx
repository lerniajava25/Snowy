import type { LatLngExpression, LeafletMouseEvent, Map as LeafletMap, Marker as LeafletMarker } from 'leaflet'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { AttributionControl, Circle, MapContainer, Marker, Popup, TileLayer } from 'react-leaflet'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { hasRole } from '../auth/roles'
import { getCurrentUser, subscribeToSession } from '../auth/session'
import { AiChatIcon, LocateIcon, PlusIcon } from '../components/icons'
import AreaLayer from '../components/map/AreaLayer'
import AreaSearch from '../components/map/AreaSearch'
import AreaSheet, { AreaSheetPeek, AreaSheetSkeleton } from '../components/map/AreaSheet'
import type { Area } from '../components/map/areas'
import { areaBoundingBox, areaCenter, areaRegion, findArea, findAreaById, nearestArea } from '../components/map/geo'
import MapLegend from '../components/map/MapLegend'
import MeasuringPlaceSheet from '../components/map/MeasuringPlaceSheet'
import NewReportLink from '../components/map/NewReportLink'
import {
    findPlaceById,
    MEASURING_PLACES,
    placeNear,
    placesInArea,
    type MeasuringPlace,
} from '../components/map/measuringPlaces'
import {
    DEFAULT_CENTER,
    DEFAULT_ZOOM,
    measuringPlaceIcon,
    reportPinIcon,
    requestPinIcon,
    TILE_ATTRIBUTION,
    TILE_URL,
    USER_ZOOM,
    userIcon,
} from '../components/map/mapSetup'
import OutsideAreaCard from '../components/map/OutsideAreaCard'
import RequestSheet from '../components/map/RequestSheet'
import { confirmedSurfaceLabel } from '../components/report/types'
import { canAccept, canPerform } from '../components/requests/requestInfo'
import '../components/map/sheets.css'
import WeatherPanel from '../components/WeatherPanel'
import Button from '../components/ui/Button'
import ErrorBanner from '../components/ui/ErrorBanner'
import Notice from '../components/ui/Notice'
import Spinner from '../components/ui/Spinner'
import { useDragToClose } from '../hooks/useDragToClose'
import { useGeolocation } from '../hooks/useGeolocation'
import { useMeasurementRequests } from '../hooks/useMeasurementRequests'
import { useRegionReports } from '../hooks/useRegionReports'
import { useRequestActions } from '../hooks/useRequestActions'
import { useVisibleReports } from '../hooks/useVisibleReports'
import { isWeatherPreviewEnabled } from '../services/weather'
import type { Id, MeasurementRequestResponse, ReportResponse } from '../types/api'
import { formatRecentTime, formatSnowDepth } from '../utils/format'
import { parseId } from '../utils/id'
import type { CreateRequestLocationState } from './CreateRequestPage'
import './MapPage.css'

const DEFAULT_POINT = { latitude: DEFAULT_CENTER[0], longitude: DEFAULT_CENTER[1] }
// Close enough to read street names, wide enough to see the nearby measuring places.
const HOME_ZOOM = 14
// Place names beside the pins show from this zoom, so they don't pile up when zoomed out.
const LABEL_MIN_ZOOM = 14

// Shown when the browser denies location access: why it is needed and how to turn it on (was "Plats behövs").
const LOCATION_DENIED_MESSAGE =
    'Snowy använder din position för att visa var du är och koppla mätningen till rätt plats. ' +
    'Tryck på ikonen bredvid adressfältet, välj Behörigheter och tillåt Plats. Tryck sedan på Försök igen. ' +
    'Kartan visar en standardposition så länge.'
// Shown when the position cannot be fetched for other reasons than a denied permission.
const LOCATION_UNAVAILABLE_MESSAGE =
    'Snowy behöver din plats för att visa var du är, men den kunde inte hämtas. ' +
    'Kontrollera att platstjänster är påslagna på enheten. Plats kräver också en säker anslutning (https). ' +
    'Kartan visar en standardposition så länge.'
// A retry failed while an earlier position is known: the map keeps using that one.
const LOCATION_NOT_UPDATED_MESSAGE = 'Vi kunde inte uppdatera din position. Försök igen.'

// AGENT and ADMIN see a dot on measuring places with a report from the last RECENT_HOURS hours.
const RECENT_HOURS = 24

// Popups pan clear of the search field and the legend at the top of the map.
const POPUP_PADDING_TOP_LEFT: [number, number] = [16, 130]

// Where a drag on the sheet may start; both have touch-action: none in sheets.css.
const SHEET_DRAG_HANDLES = '.sheet__handle, .sheet__header'

// What opened the measuring place sheet, so closing it can return focus there.
type PlaceOpener = { placeId: string; source: 'row' | 'pin' }

function MapPage() {
    const [map, setMap] = useState<LeafletMap | null>(null)
    const location = useGeolocation()
    const visibleReports = useVisibleReports(map)
    // The map instance that has been centered on the user.
    const centeredMap = useRef<LeafletMap | null>(null)
    // Set by "Försök igen" without a position: the next position centers the map, even on a picked area.
    const centerOnNextFix = useRef(false)
    const areaHeadingRef = useRef<HTMLHeadingElement>(null)
    const peekButtonRef = useRef<HTMLButtonElement>(null)
    const sheetRef = useRef<HTMLElement | null>(null)
    // The sheet elements as state too, so the drag hook attaches once they mount.
    const [sheetElement, setSheetElement] = useState<HTMLElement | null>(null)
    const [sheetContent, setSheetContent] = useState<HTMLDivElement | null>(null)
    const setSheet = useCallback((element: HTMLElement | null) => {
        sheetRef.current = element
        setSheetElement(element)
    }, [])
    const placeMarkers = useRef(new Map<string, LeafletMarker>())
    const placeOpener = useRef<PlaceOpener | null>(null)
    const { position } = location
    // Coordinators (AGENT, ADMIN) see a count of recent reports on the pins.
    const me = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const isCoordinator = hasRole(me?.role ?? null, 'AGENT')
    const navigate = useNavigate()

    // An area chosen with the search or by tapping the map; otherwise the user's area (or the nearest one) is shown.
    const [chosenAreaId, setChosenAreaId] = useState<string | null>(null)
    const [placeId, setPlaceId] = useState<string | null>(null)
    // Open measurement requests, the same list as the Uppdrag board. ?uppdrag=<id> ("Visa på karta") opens one.
    const { requests } = useMeasurementRequests()
    const openRequests = (requests ?? []).filter(({ status }) => status === 'PENDING' || status === 'IN_PROGRESS')
    const [searchParams] = useSearchParams()
    const [requestId, setRequestId] = useState<Id | null>(() => parseId(searchParams.get('uppdrag') ?? undefined))
    const selectedRequest = openRequests.find(({ id }) => id === requestId)
    const requestToShow = useRef(requestId)
    const requestMarkers = useRef(new Map<Id, LeafletMarker>())
    const requestActions = useRequestActions()
    const [outsideDismissed, setOutsideDismissed] = useState(false)
    // The area sheet can be collapsed to a peek bar to see more of the map.
    const [areaCollapsed, setAreaCollapsed] = useState(false)
    // The location state the user pressed "Försök igen" from, while that retry runs. The sheet and its
    // banner stay as they were (only the button shows progress), so nothing flickers. 'ok' is a retry from
    // the outside card, which shows no banner. null otherwise.
    const [retryFrom, setRetryFrom] = useState<'denied' | 'unavailable' | 'stale' | 'ok' | null>(null)
    // The retry has ended (ok, denied or unavailable): React's "adjust state while rendering" pattern.
    if (retryFrom !== null && location.status !== 'loading') {
        setRetryFrom(null)
    }

    const userArea = position ? findArea(position) : undefined
    // The outside card stays while its own retry runs; the new position then decides.
    const isOutside =
        (location.status === 'ok' || retryFrom === 'ok') && position !== null && userArea === undefined
    const autoArea = userArea ?? (position ? nearestArea(position) : (findArea(DEFAULT_POINT) ?? nearestArea(DEFAULT_POINT)))
    const selectedArea = findAreaById(chosenAreaId) ?? autoArea
    const selectedPlace = findPlaceById(placeId)
    const areaPlaces = placesInArea(selectedArea)
    const areaReports = useRegionReports(areaRegion(selectedArea))

    // Coordinators: reports from the last RECENT_HOURS hours per place, among the reports already
    // loaded for the visible map and for the selected area (no extra request). A report can be in
    // both lists, so each is counted once.
    const recentSince = Date.now() - RECENT_HOURS * 60 * 60 * 1000
    const recentCounts = new Map<string, number>()
    if (isCoordinator) {
        const counted = new Set<ReportResponse['id']>()
        for (const report of [...visibleReports.reports, ...(areaReports.reports ?? [])]) {
            if (counted.has(report.id) || Date.parse(report.createdAt) < recentSince) continue
            counted.add(report.id)
            const place = placeNear(report)
            if (place) recentCounts.set(place.id, (recentCounts.get(place.id) ?? 0) + 1)
        }
    }

    const showOutsideCard = isOutside && !outsideDismissed && chosenAreaId === null && !selectedPlace && !selectedRequest
    // Only the first location attempt shows the skeleton. A retry the user started keeps the current sheet.
    const loadingPosition = location.status === 'loading' && !position && retryFrom === null
    // A retry failed or is running while an older position is known (the short banner over the map).
    const positionNotUpdated =
        position !== null && (location.status === 'unavailable' || (retryFrom === 'stale' && location.status === 'loading'))
    // No position: why, shown in the sheet. During a retry the banner that was shown stays.
    let locationIssue: 'denied' | 'unavailable' | null = null
    if (location.status === 'denied' || retryFrom === 'denied') locationIssue = 'denied'
    else if ((location.status === 'unavailable' && !position) || retryFrom === 'unavailable') locationIssue = 'unavailable'

    // What the sheet shows; only the place sheet and the open area sheet can be closed.
    // Before the first position the sheet waits, unless the user has already picked an area.
    let sheetView: 'request' | 'loading' | 'outside' | 'place' | 'peek' | 'area'
    if (selectedRequest) sheetView = 'request'
    else if (loadingPosition && chosenAreaId === null) sheetView = 'loading'
    else if (showOutsideCard) sheetView = 'outside'
    else if (selectedPlace) sheetView = 'place'
    else sheetView = areaCollapsed ? 'peek' : 'area'
    let closeSheet: (() => void) | undefined
    if (sheetView === 'request') closeSheet = closeRequest
    else if (sheetView === 'place') closeSheet = closePlace
    else if (sheetView === 'area') closeSheet = collapseArea
    // The backend allows AGENT and ADMIN to create measurement requests.
    const canRequestMeasurement = sheetView === 'area' && isCoordinator

    // The outside card and the request sheet have their own actions.
    const hasNewReportLink = sheetView !== 'outside' && sheetView !== 'request'
    let sheetLabel = `Område ${selectedArea.name}`
    if (sheetView === 'request') sheetLabel = 'Uppdrag'
    else if (selectedPlace) sheetLabel = `Mätplats ${selectedPlace.name}`

    useDragToClose({
        sheet: sheetElement,
        scroll: sheetContent,
        handleSelector: SHEET_DRAG_HANDLES,
        onClose: closeSheet,
        onExpand: sheetView === 'peek' ? expandArea : undefined,
        // A close dragged on place A must not close place B if B is opened during the animation.
        closeKey: selectedRequest?.id ?? (sheetView === 'place' ? selectedPlace?.id : sheetView),
    })

    // Center on the user once, when the first position arrives. Later updates leave the view alone,
    // and so does a first position that arrives after the user has picked an area themselves.
    // A retry the user asked for (centerOnNextFix) centers once more.
    useEffect(() => {
        if (!map) return
        const alreadyHandled = centeredMap.current === map || chosenAreaId !== null
        // A picked area counts as handled for good, so going back to the user's own area does not move the map.
        if (position || chosenAreaId !== null) centeredMap.current = map
        if (!position) return
        if (centerOnNextFix.current) centerOnNextFix.current = false
        else if (alreadyHandled) return
        setViewAboveSheet(map, [position.latitude, position.longitude], HOME_ZOOM)
    }, [map, position, chosenAreaId])

    // "Visa på karta": moves to the request once, when it has loaded. Counts as centered, so a position that
    // arrives later does not move the map away from it.
    useEffect(() => {
        if (!map || !selectedRequest || requestToShow.current !== selectedRequest.id) return
        requestToShow.current = null
        centeredMap.current = map
        setViewAboveSheet(map, [selectedRequest.latitude, selectedRequest.longitude], HOME_ZOOM)
    }, [map, selectedRequest])

    // A retry that ends without a position must not center a much later fix (e.g. after picking an area).
    useEffect(() => {
        if (location.status === 'denied' || location.status === 'unavailable') centerOnNextFix.current = false
    }, [location.status])

    // Toggles the place names with the zoom level (see .map-page__map--labels in map.css).
    useEffect(() => {
        if (!map) return
        const update = () => map.getContainer().classList.toggle('map-page__map--labels', map.getZoom() >= LABEL_MIN_ZOOM)
        update()
        map.on('zoomend', update)
        return () => {
            map.off('zoomend', update)
        }
    }, [map])

    // A tap on the map selects the district there and shows it in the sheet, without moving the map. A tap
    // outside the districts goes back to the user's own area. Taps on pins never get here.
    useEffect(() => {
        if (!map) return
        const selectTappedArea = ({ latlng }: LeafletMouseEvent) => {
            const area = findArea({ latitude: latlng.lat, longitude: latlng.lng })
            setChosenAreaId(area?.id ?? null)
            setPlaceId(null)
            setRequestId(null)
        }
        map.on('click', selectTappedArea)
        return () => {
            map.off('click', selectTappedArea)
        }
    }, [map])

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
        // Render the expanded area sheet now, so the fit below uses its real height
        // (not the peek bar's or a place sheet's).
        flushSync(() => {
            setChosenAreaId(area.id)
            setPlaceId(null)
            setRequestId(null)
            setAreaCollapsed(false)
        })
        if (map) {
            // Keep the area clear of the search field at the top and the bottom sheet.
            const { south, west, north, east } = areaBoundingBox(area)
            map.fitBounds([[south, west], [north, east]], {
                paddingTopLeft: [24, 140],
                paddingBottomRight: [24, (sheetRef.current?.offsetHeight ?? 0) + 16],
            })
        }
        areaHeadingRef.current?.focus()
    }

    function selectPlace(place: MeasuringPlace, source: PlaceOpener['source']) {
        placeOpener.current = { placeId: place.id, source }
        setPlaceId(place.id)
        setRequestId(null)
        // The place's area becomes the selected area, so closing the place shows where it belongs.
        const area = findArea(place)
        if (area) setChosenAreaId(area.id)
    }

    // Used by the X button, Escape and drag to close.
    function closePlace() {
        const opener = placeOpener.current
        placeOpener.current = null
        setPlaceId(null)
        // Return focus to the list row or pin that opened the place, once the area sheet has rendered.
        // The pin's element is looked up then, since it is replaced when it stops being selected.
        requestAnimationFrame(() => {
            const target =
                opener?.source === 'pin'
                    ? placeMarkers.current.get(opener.placeId)?.getElement()
                    : opener && sheetRef.current?.querySelector<HTMLElement>(`[data-place-id="${opener.placeId}"]`)
            ;(target ?? areaHeadingRef.current ?? peekButtonRef.current)?.focus()
        })
    }

    // The district under the pin becomes the selected one, like for a place. Outside every district it stays.
    function selectRequest(request: MeasurementRequestResponse) {
        requestActions.clearMessages()
        setRequestId(request.id)
        setPlaceId(null)
        const area = findArea(request)
        if (area) setChosenAreaId(area.id)
    }

    // Used by the X button, Escape and drag to close. Focus goes back to the pin.
    function closeRequest() {
        const marker = requestId === null ? undefined : requestMarkers.current.get(requestId)
        setRequestId(null)
        requestAnimationFrame(() => (marker?.getElement() ?? areaHeadingRef.current ?? peekButtonRef.current)?.focus())
    }

    async function acceptRequest(id: Id) {
        const { done } = await requestActions.run('accept', id)
        // The tapped button is gone; the measurement is next.
        if (done) {
            requestAnimationFrame(() =>
                sheetRef.current?.querySelector<HTMLElement>(`[data-perform="${id}"]`)?.focus(),
            )
        }
    }

    // The form's pin starts in the middle of the visible map, or in the middle of the area if that is elsewhere.
    function requestMeasurement() {
        let position = areaCenter(selectedArea)
        if (map) {
            const { x, y } = map.getSize()
            const { lat, lng } = map.containerPointToLatLng([x / 2, (y - (sheetRef.current?.offsetHeight ?? 0)) / 2])
            const middle = { latitude: lat, longitude: lng }
            if (findArea(middle)?.id === selectedArea.id) position = middle
        }
        const state: CreateRequestLocationState = { position }
        navigate('/forfragningar/ny', { state })
    }

    function collapseArea() {
        setAreaCollapsed(true)
        requestAnimationFrame(() => peekButtonRef.current?.focus())
    }

    function expandArea() {
        setAreaCollapsed(false)
        requestAnimationFrame(() => areaHeadingRef.current?.focus())
    }

    function onSheetKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
        if (event.key === 'Escape' && closeSheet) {
            event.preventDefault()
            closeSheet()
        }
    }

    function retryLocation() {
        if (!position) centerOnNextFix.current = true
        setOutsideDismissed(false)
        if (location.status === 'denied') setRetryFrom('denied')
        else if (!position) setRetryFrom('unavailable')
        else setRetryFrom(location.status === 'unavailable' ? 'stale' : 'ok')
        location.retry?.()
    }

    // Without a position the map still works at the default point. The reason, and for a denied permission
    // how to turn it on, is shown inside the sheet, where it cannot cover the search or the sheet's buttons.
    // The collapsed sheet gets the compact version (title and retry); opening it shows the full text.
    function locationNotice(compact: boolean): ReactNode {
        if (locationIssue === null) return null
        const retrying = location.status === 'loading'
        return locationIssue === 'denied' ? (
            <ErrorBanner
                title="Platsåtkomst är avstängd"
                message={LOCATION_DENIED_MESSAGE}
                role="status"
                onRetry={retryLocation}
                retrying={retrying}
                compact={compact}
            />
        ) : (
            <ErrorBanner
                title="Din plats visas inte"
                message={LOCATION_UNAVAILABLE_MESSAGE}
                role="status"
                onRetry={location.retry ? retryLocation : undefined}
                retrying={retrying}
                compact={compact}
            />
        )
    }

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
                            recentCount={recentCounts.get(place.id) ?? 0}
                            selected={place.id === placeId}
                            onSelect={(selected) => selectPlace(selected, 'pin')}
                            markers={placeMarkers}
                        />
                    ))}

                    {openRequests.map((request) => (
                        <RequestMarker
                            key={request.id}
                            request={request}
                            selected={request.id === requestId}
                            onSelect={selectRequest}
                            markers={requestMarkers}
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
                        {/* Reports for the visible map load after every pan or zoom; the pins stay meanwhile. */}
                        {visibleReports.status === 'loading' && !visibleReports.error && (
                            <p className="map-page__reports-status" role="status">
                                <Spinner decorative />
                                Hämtar mätningar…
                            </p>
                        )}
                        <MapLegend showRecentCount={isCoordinator} recentHours={RECENT_HOURS} />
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
                    {/* Without a position the message is in the sheet instead (locationNotice). */}
                    {positionNotUpdated && (
                        <ErrorBanner
                            message={LOCATION_NOT_UPDATED_MESSAGE}
                            onRetry={location.retry ? retryLocation : undefined}
                            retrying={location.status === 'loading'}
                        />
                    )}
                    {requestActions.error && (
                        <ErrorBanner
                            title={requestActions.error.title}
                            message={requestActions.error.text}
                            onRetry={
                                requestActions.error.retry &&
                                (() => void acceptRequest(requestActions.error!.retry!.id))
                            }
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

                <div className="sheet-dock">
                    {/* The AI agent is AGENT and ADMIN only (the backend enforces it too). It sits on the
                        sheet's top edge but outside the sheet, so it is not read as part of it. */}
                    {isCoordinator && (
                        <button
                            type="button"
                            className="ai-chat-button"
                            aria-label="Öppna AI-chatt"
                            onClick={() => navigate(`/ai-chatt?omrade=${selectedArea.id}`)}
                        >
                            <AiChatIcon />
                            Fråga AI
                        </button>
                    )}

                    {/* Escape closes the sheet when focus is inside it; the X button and drag do the same. */}
                    <section
                        ref={setSheet}
                        className={[
                            'sheet',
                            sheetView === 'place' && 'sheet--place',
                            sheetView === 'outside' && 'sheet--compact',
                            hasNewReportLink && 'sheet--with-action',
                            canRequestMeasurement && 'sheet--two-actions',
                        ]
                            .filter(Boolean)
                            .join(' ')}
                        aria-label={sheetLabel}
                        onKeyDown={onSheetKeyDown}
                    >
                        {/* Decorative grabber: the X button is the accessible way to close. */}
                        <div className="sheet__handle" aria-hidden="true" />
                        <div ref={setSheetContent} className="sheet__content">
                            {selectedRequest ? (
                                <RequestSheet
                                    key={selectedRequest.id}
                                    request={selectedRequest}
                                    canAccept={!isCoordinator && canAccept(selectedRequest, me)}
                                    canPerform={!isCoordinator && canPerform(selectedRequest, me)}
                                    accepting={requestActions.running !== null}
                                    onAccept={() => void acceptRequest(selectedRequest.id)}
                                    onClose={closeRequest}
                                    notice={requestActions.notice && <Notice>{requestActions.notice}</Notice>}
                                />
                            ) : sheetView === 'loading' ? (
                                <AreaSheetSkeleton />
                            ) : sheetView === 'outside' ? (
                                <OutsideAreaCard
                                    nearestArea={autoArea}
                                    onRetry={retryLocation}
                                    retrying={retryFrom === 'ok' && location.status === 'loading'}
                                    onDismiss={() => {
                                        setOutsideDismissed(true)
                                        requestAnimationFrame(() => areaHeadingRef.current?.focus())
                                    }}
                                />
                            ) : selectedPlace ? (
                                <MeasuringPlaceSheet
                                    key={selectedPlace.id}
                                    place={selectedPlace}
                                    onClose={closePlace}
                                    notice={locationNotice(false)}
                                />
                            ) : sheetView === 'peek' ? (
                                <AreaSheetPeek
                                    ref={peekButtonRef}
                                    area={selectedArea}
                                    onExpand={expandArea}
                                    notice={locationNotice(true)}
                                />
                            ) : (
                                <AreaSheet
                                    ref={areaHeadingRef}
                                    area={selectedArea}
                                    places={areaPlaces}
                                    reports={areaReports.reports}
                                    error={areaReports.error}
                                    retrying={areaReports.status === 'loading'}
                                    onRetry={areaReports.retry}
                                    onSelectPlace={(place) => selectPlace(place, 'row')}
                                    onClose={collapseArea}
                                    notice={locationNotice(false)}
                                />
                            )}
                        </div>
                        {/* Float over the bottom of the scrolling content. */}
                        {hasNewReportLink && (
                            <div className="sheet__actions">
                                <NewReportLink />
                                {canRequestMeasurement && (
                                    <Button variant="secondary" className="sheet__action" onClick={requestMeasurement}>
                                        <PlusIcon />
                                        Ny förfrågan
                                    </Button>
                                )}
                            </div>
                        )}
                    </section>
                </div>
            </div>

            {isWeatherPreviewEnabled() && (
                <div className="map-page__weather">
                    <WeatherPanel />
                </div>
            )}
        </div>
    )
}

// The pin's accessible name: the place, and for coordinators what the count badge shows.
function placeLabel(place: MeasuringPlace, recentCount: number): string {
    if (recentCount === 0) return place.name
    return `${place.name}, ${recentCount} ${recentCount === 1 ? 'mätning' : 'mätningar'} senaste ${RECENT_HOURS} timmarna`
}

type PlaceMarkerProps = {
    place: MeasuringPlace
    // Recent reports at the place; always 0 for USER, so no badge is shown.
    recentCount: number
    selected: boolean
    onSelect: (place: MeasuringPlace) => void
    // Marker instances by place id, for returning focus to the pin.
    markers: RefObject<Map<string, LeafletMarker>>
}

// Focusable with Tab (Leaflet gives it role="button"); Enter or Space opens the place like a tap.
function PlaceMarker({ place, recentCount, selected, onSelect, markers }: PlaceMarkerProps) {
    const label = placeLabel(place, recentCount)
    const icon = useMemo(
        () => measuringPlaceIcon(label, place.name, recentCount, selected),
        [label, place.name, recentCount, selected],
    )

    return (
        <Marker
            ref={(marker) => {
                if (!marker) return
                markers.current.set(place.id, marker)
                return () => {
                    markers.current.delete(place.id)
                }
            }}
            position={[place.latitude, place.longitude]}
            icon={icon}
            // Above the report dots; the open place above the other places.
            zIndexOffset={selected ? 2000 : 1000}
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

type RequestMarkerProps = {
    request: MeasurementRequestResponse
    selected: boolean
    onSelect: (request: MeasurementRequestResponse) => void
    // Marker instances by request id, for returning focus to the pin.
    markers: RefObject<Map<Id, LeafletMarker>>
}

function RequestMarker({ request, selected, onSelect, markers }: RequestMarkerProps) {
    const { id, message } = request
    const inProgress = request.status === 'IN_PROGRESS'
    const icon = useMemo(
        () => requestPinIcon(`Uppdrag som ${inProgress ? 'pågår' : 'väntar'}: ${message}`, inProgress, selected),
        [message, inProgress, selected],
    )

    return (
        <Marker
            ref={(marker) => {
                if (!marker) return
                markers.current.set(id, marker)
                return () => {
                    markers.current.delete(id)
                }
            }}
            position={[request.latitude, request.longitude]}
            icon={icon}
            // Above the measuring places.
            zIndexOffset={selected ? 2000 : 1500}
            eventHandlers={{
                click: () => onSelect(request),
                keydown: (event) => {
                    const key = (event.originalEvent as KeyboardEvent).key
                    if (key === 'Enter' || key === ' ') {
                        event.originalEvent.preventDefault()
                        onSelect(request)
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
        () => reportPinIcon(`Mätning: ${snowDepth} snö, ${formatRecentTime(report.createdAt)}`),
        [snowDepth, report.createdAt],
    )

    return (
        <Marker position={[report.latitude, report.longitude]} icon={icon}>
            <Popup autoPanPaddingTopLeft={POPUP_PADDING_TOP_LEFT}>
                {/* Compact, so it fits in the visible map between the search field and the bottom sheet. */}
                <p className="map-popup__title">Mätning</p>
                <p>
                    {confirmedSurfaceLabel(report) ?? 'Underlag ej bekräftat'} · {snowDepth}
                </p>
                <p className="map-popup__meta">
                    Mätt <time dateTime={report.createdAt}>{formatRecentTime(report.createdAt)}</time>
                </p>
            </Popup>
        </Marker>
    )
}

export default MapPage
