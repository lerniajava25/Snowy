import type { LeafletMouseEvent, Map as LeafletMap, Marker as LeafletMarker } from 'leaflet'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { AttributionControl, Circle, MapContainer, Marker, TileLayer } from 'react-leaflet'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { hasRole } from '../auth/roles'
import { getCurrentUser, subscribeToSession } from '../auth/session'
import { AiChatIcon, LocateIcon, PlusIcon } from '../components/icons'
import AreaLayer from '../components/map/AreaLayer'
import AreaSearch from '../components/map/AreaSearch'
import AreaSheet, { AreaSheetPeek, AreaSheetSkeleton } from '../components/map/AreaSheet'
import type { Area } from '../components/map/areas'
import { areaCenter, areaRegion, findArea, findAreaById, nearestArea } from '../components/map/geo'
import LocationNotice from '../components/map/LocationNotice'
import MapLegend from '../components/map/MapLegend'
import { fitAreaAboveSheet, setViewAboveSheet } from '../components/map/mapView'
import NewReportLink from '../components/map/NewReportLink'
import {
    DEFAULT_CENTER,
    DEFAULT_ZOOM,
    TILE_ATTRIBUTION,
    TILE_URL,
    USER_ZOOM,
    userIcon,
} from '../components/map/mapSetup'
import OutsideAreaCard from '../components/map/OutsideAreaCard'
import ReportMarker from '../components/map/ReportMarker'
import RequestMarker from '../components/map/RequestMarker'
import { withMapParams } from '../components/map/requestParam'
import RequestSheet from '../components/map/RequestSheet'
import { canAccept, canPerform, claimState } from '../components/requests/requestInfo'
import '../components/map/sheets.css'
import Button from '../components/ui/Button'
import ErrorBanner from '../components/ui/ErrorBanner'
import Notice from '../components/ui/Notice'
import Spinner from '../components/ui/Spinner'
import { useDragToClose } from '../hooks/useDragToClose'
import { useGeolocation } from '../hooks/useGeolocation'
import { useLocationRetry } from '../hooks/useLocationRetry'
import { useMapCentering } from '../hooks/useMapCentering'
import { useMeasurementRequests } from '../hooks/useMeasurementRequests'
import { useRegionReports } from '../hooks/useRegionReports'
import { useRequestActions } from '../hooks/useRequestActions'
import { useVisibleReports } from '../hooks/useVisibleReports'
import type { Id, MeasurementRequestResponse } from '../types/api'
import { parseId } from '../utils/id'
import type { CreateRequestLocationState } from './CreateRequestPage'
import './MapPage.css'

const DEFAULT_POINT = { latitude: DEFAULT_CENTER[0], longitude: DEFAULT_CENTER[1] }

// A retry failed while an earlier position is known: the map keeps using that one.
const LOCATION_NOT_UPDATED_MESSAGE = 'Vi kunde inte uppdatera din position. Försök igen.'

// Where a drag on the sheet may start; both have touch-action: none in sheets.css.
const SHEET_DRAG_HANDLES = '.sheet__handle, .sheet__header'

function MapPage() {
    const [map, setMap] = useState<LeafletMap | null>(null)
    const location = useGeolocation()
    const visibleReports = useVisibleReports(map)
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
    const { position } = location
    const me = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const isCoordinator = hasRole(me?.role ?? null, 'AGENT')
    const navigate = useNavigate()

    const [searchParams, setSearchParams] = useSearchParams()
    // ?omrade=<id> is the chosen area, so Back and Forward open the map with the area it was left with.
    const [returnArea] = useState(() => findAreaById(searchParams.get('omrade')) ?? null)
    // An area chosen with the search or by tapping the map; otherwise the user's area (or the nearest one) is shown.
    const [chosenAreaId, setChosenAreaId] = useState<string | null>(returnArea?.id ?? null)
    // Open measurement requests, the same list as the Uppdrag board. ?uppdrag=<id> ("Visa på karta") opens one.
    // A failed refresh keeps the requests that are already loaded, so the pins stay.
    const { requests, error: requestsError, loading: requestsLoading, retry: retryRequests } = useMeasurementRequests()
    const openRequests = (requests ?? []).filter(({ status }) => status === 'PENDING' || status === 'IN_PROGRESS')
    // Measurements sent for a request get the blue circle in the area sheet, as under Klara.
    const fromRequestIds = new Set((requests ?? []).map(({ resultReportId }) => resultReportId))
    // The open request is the one in the URL, so Back and links always match what the sheet shows.
    const requestId = parseId(searchParams.get('uppdrag') ?? undefined)
    const meId = me?.id ?? null
    // A USER sees free requests and their own: what they can take. AGENT and ADMIN also see the ones someone
    // else has taken, in grey. The backend already leaves those out for a USER.
    const mapRequests = openRequests.filter((request) => isCoordinator || claimState(request, meId) !== 'other')
    const selectedRequest = mapRequests.find(({ id }) => id === requestId)
    const waitingForRequest = requestId !== null && requests === null && !requestsError
    // An area to fit as soon as possible: the one returned to, when the map is ready, or one picked while a
    // request is open, once the request sheet has closed (see below).
    const areaToFit = useRef<Area | null>(returnArea)
    const requestMarkers = useRef(new Map<Id, LeafletMarker>())
    const requestActions = useRequestActions()
    const [outsideDismissed, setOutsideDismissed] = useState(false)
    // The area sheet can be collapsed to a peek bar to see more of the map.
    const [areaCollapsed, setAreaCollapsed] = useState(false)
    const { retryFrom, loadingPosition, positionNotUpdated, locationIssue, startRetry } = useLocationRetry(location)

    const userArea = position ? findArea(position) : undefined
    // The outside card stays while its own retry runs; the new position then decides.
    const isOutside =
        (location.status === 'ok' || retryFrom === 'ok') && position !== null && userArea === undefined
    const autoArea = userArea ?? (position ? nearestArea(position) : (findArea(DEFAULT_POINT) ?? nearestArea(DEFAULT_POINT)))
    const selectedArea = findAreaById(chosenAreaId) ?? autoArea
    const areaReports = useRegionReports(areaRegion(selectedArea))

    const showOutsideCard = isOutside && !outsideDismissed && chosenAreaId === null && !selectedRequest

    // What the sheet shows; only the request sheet and the open area sheet can be closed.
    // Before the first position the sheet waits, unless the user has already picked an area.
    let sheetView: 'request' | 'loading' | 'outside' | 'peek' | 'area'
    if (selectedRequest) sheetView = 'request'
    else if (loadingPosition && chosenAreaId === null) sheetView = 'loading'
    else if (showOutsideCard) sheetView = 'outside'
    else sheetView = areaCollapsed ? 'peek' : 'area'
    let closeSheet: (() => void) | undefined
    if (sheetView === 'request') closeSheet = closeRequest
    else if (sheetView === 'area') closeSheet = collapseArea
    // The backend allows AGENT and ADMIN to create measurement requests.
    const canRequestMeasurement = sheetView === 'area' && isCoordinator

    // The outside card and the request sheet have their own actions.
    const hasNewReportLink = sheetView !== 'outside' && sheetView !== 'request'
    const sheetLabel = sheetView === 'request' ? 'Uppdrag' : `Område ${selectedArea.name}`

    useDragToClose({
        sheet: sheetElement,
        scroll: sheetContent,
        handleSelector: SHEET_DRAG_HANDLES,
        onClose: closeSheet,
        onExpand: sheetView === 'peek' ? expandArea : undefined,
        // A close dragged on request A must not close request B if B is opened during the animation.
        closeKey: selectedRequest?.id ?? sheetView,
    })

    const { centerOnNextPosition } = useMapCentering({
        map,
        position,
        status: location.status,
        chosenAreaId,
        requestId,
        selectedRequest,
        sheetRef,
    })

    // The URL changes in a transition, which flushSync cannot hurry, so an area picked while a request was open
    // is fitted after the request sheet has gone and the area sheet's own height can be measured.
    useEffect(() => {
        const area = areaToFit.current
        if (!map || !area || waitingForRequest) return
        if (selectedRequest) {
            // Opened with a request: the map shows that one, and must not jump to the area when it closes.
            if (area === returnArea) areaToFit.current = null
            return
        }
        areaToFit.current = null
        fitAreaAboveSheet(map, area, sheetRef.current)
        areaHeadingRef.current?.focus()
    }, [map, selectedRequest, waitingForRequest, returnArea])

    // A tap on the map selects the district there and shows it in the sheet, without moving the map. A tap
    // outside the districts goes back to the user's own area. Taps on pins never get here.
    useEffect(() => {
        if (!map) return
        const selectTappedArea = ({ latlng }: LeafletMouseEvent) => {
            const area = findArea({ latitude: latlng.lat, longitude: latlng.lng })
            setChosenAreaId(area?.id ?? null)
            setSearchParams(withMapParams({ uppdrag: null, omrade: area?.id ?? null }), { replace: true })
        }
        map.on('click', selectTappedArea)
        return () => {
            map.off('click', selectTappedArea)
        }
    }, [map, setSearchParams])

    function centerOnUser() {
        if (!map || !position) return
        setViewAboveSheet(map, [position.latitude, position.longitude], Math.max(map.getZoom(), USER_ZOOM), sheetRef.current)
    }

    // Opens a request, or closes it with null, and can choose an area at the same time. Replace: choosing pins and
    // areas does not fill the history.
    function showRequest(id: Id | null, area?: Area) {
        setSearchParams(withMapParams({ uppdrag: id, omrade: area?.id }), { replace: true })
    }

    function selectArea(area: Area) {
        // Render the expanded area sheet now, so the fit below uses its real height (not the peek bar's).
        flushSync(() => {
            setChosenAreaId(area.id)
            setAreaCollapsed(false)
        })
        showRequest(null, area)
        if (selectedRequest) {
            // The request sheet is still there: fit once it has closed.
            areaToFit.current = area
            return
        }
        if (map) fitAreaAboveSheet(map, area, sheetRef.current)
        areaHeadingRef.current?.focus()
    }

    // The district under the pin becomes the selected one. Outside every district it stays.
    function selectRequest(request: MeasurementRequestResponse) {
        requestActions.clearMessages()
        const area = findArea(request)
        showRequest(request.id, area)
        if (area) setChosenAreaId(area.id)
    }

    // Used by the X button, Escape and drag to close. Focus goes back to the pin.
    function closeRequest() {
        const marker = requestId === null ? undefined : requestMarkers.current.get(requestId)
        showRequest(null)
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
        if (!position) centerOnNextPosition()
        setOutsideDismissed(false)
        startRetry()
    }

    const locationNotice = (compact: boolean) =>
        locationIssue && (
            <LocationNotice
                issue={locationIssue}
                compact={compact}
                retrying={location.status === 'loading'}
                canRetry={location.retry !== undefined}
                onRetry={retryLocation}
            />
        )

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

                    {mapRequests.map((request) => (
                        <RequestMarker
                            key={request.id}
                            request={request}
                            state={claimState(request, meId)}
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
                        <MapLegend showTaken={isCoordinator} />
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
                    {requestsError && (
                        <ErrorBanner
                            title="Uppdragen kunde inte hämtas"
                            message={requestsError}
                            onRetry={retryRequests}
                            retrying={requestsLoading}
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
                                    state={claimState(selectedRequest, meId)}
                                    // The API gives no names of others.
                                    claimant={null}
                                    canAccept={canAccept(selectedRequest, me)}
                                    canPerform={canPerform(selectedRequest, me)}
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
                                    reports={areaReports.reports}
                                    openRequests={openRequests}
                                    fromRequestIds={fromRequestIds}
                                    error={areaReports.error}
                                    retrying={areaReports.status === 'loading'}
                                    onRetry={areaReports.retry}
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
        </div>
    )
}

export default MapPage
