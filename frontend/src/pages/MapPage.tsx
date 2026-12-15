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
import NewReportLink from '../components/map/NewReportLink'
import {
    DEFAULT_CENTER,
    DEFAULT_ZOOM,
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
import { canAccept, canPerform, claimState, type ClaimState } from '../components/requests/requestInfo'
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
// Close enough to read street names, wide enough to see what is nearby.
const HOME_ZOOM = 14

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

// Popups pan clear of the search field and the legend at the top of the map.
const POPUP_PADDING_TOP_LEFT: [number, number] = [16, 130]

// Where a drag on the sheet may start; both have touch-action: none in sheets.css.
const SHEET_DRAG_HANDLES = '.sheet__handle, .sheet__header'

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
    const { position } = location
    const me = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const isCoordinator = hasRole(me?.role ?? null, 'AGENT')
    const navigate = useNavigate()

    // An area chosen with the search or by tapping the map; otherwise the user's area (or the nearest one) is shown.
    const [chosenAreaId, setChosenAreaId] = useState<string | null>(null)
    // Open measurement requests, the same list as the Uppdrag board. ?uppdrag=<id> ("Visa på karta") opens one.
    // A failed refresh keeps the requests that are already loaded, so the pins stay.
    const { requests, error: requestsError, loading: requestsLoading, retry: retryRequests } = useMeasurementRequests()
    const openRequests = (requests ?? []).filter(({ status }) => status === 'PENDING' || status === 'IN_PROGRESS')
    const [searchParams, setSearchParams] = useSearchParams()
    // The open request is the one in the URL, so Back and links always match what the sheet shows.
    const requestId = parseId(searchParams.get('uppdrag') ?? undefined)
    const meId = me?.id ?? null
    // A USER sees free requests and their own: what they can take. AGENT and ADMIN also see the ones someone
    // else has taken, in grey. The backend already leaves those out for a USER.
    const mapRequests = openRequests.filter((request) => isCoordinator || claimState(request, meId) !== 'other')
    const selectedRequest = mapRequests.find(({ id }) => id === requestId)
    const requestToShow = useRef(requestId)
    // An area picked while a request is open: it is fitted once the request sheet has closed (see below).
    const areaToFit = useRef<Area | null>(null)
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
    const areaReports = useRegionReports(areaRegion(selectedArea))

    const showOutsideCard = isOutside && !outsideDismissed && chosenAreaId === null && !selectedRequest
    // Only the first location attempt shows the skeleton. A retry the user started keeps the current sheet.
    const loadingPosition = location.status === 'loading' && !position && retryFrom === null
    // A retry failed or is running while an older position is known (the short banner over the map).
    const positionNotUpdated =
        position !== null && (location.status === 'unavailable' || (retryFrom === 'stale' && location.status === 'loading'))
    // No position: why, shown in the sheet. During a retry the banner that was shown stays.
    let locationIssue: 'denied' | 'unavailable' | null = null
    if (location.status === 'denied' || retryFrom === 'denied') locationIssue = 'denied'
    else if ((location.status === 'unavailable' && !position) || retryFrom === 'unavailable') locationIssue = 'unavailable'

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

    // The URL changes in a transition, which flushSync cannot hurry, so an area picked while a request was open
    // is fitted after the request sheet has gone and the area sheet's own height can be measured.
    useEffect(() => {
        const area = areaToFit.current
        if (!area || selectedRequest) return
        areaToFit.current = null
        if (map) fitAreaAboveSheet(map, area, sheetRef.current)
        areaHeadingRef.current?.focus()
    }, [map, selectedRequest])

    // A retry that ends without a position must not center a much later fix (e.g. after picking an area).
    useEffect(() => {
        if (location.status === 'denied' || location.status === 'unavailable') centerOnNextFix.current = false
    }, [location.status])

    // A tap on the map selects the district there and shows it in the sheet, without moving the map. A tap
    // outside the districts goes back to the user's own area. Taps on pins never get here.
    useEffect(() => {
        if (!map) return
        const selectTappedArea = ({ latlng }: LeafletMouseEvent) => {
            const area = findArea({ latitude: latlng.lat, longitude: latlng.lng })
            setChosenAreaId(area?.id ?? null)
            setSearchParams(withRequest(null), { replace: true })
        }
        map.on('click', selectTappedArea)
        return () => {
            map.off('click', selectTappedArea)
        }
    }, [map, setSearchParams])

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

    // Opens a request, or closes it with null. Replace: choosing pins does not fill the history.
    function showRequest(id: Id | null) {
        setSearchParams(withRequest(id), { replace: true })
    }

    function selectArea(area: Area) {
        // Render the expanded area sheet now, so the fit below uses its real height (not the peek bar's).
        flushSync(() => {
            setChosenAreaId(area.id)
            setAreaCollapsed(false)
        })
        if (selectedRequest) {
            // The request sheet is still there: fit once it has closed.
            areaToFit.current = area
            showRequest(null)
            return
        }
        if (map) fitAreaAboveSheet(map, area, sheetRef.current)
        areaHeadingRef.current?.focus()
    }

    // The district under the pin becomes the selected one. Outside every district it stays.
    function selectRequest(request: MeasurementRequestResponse) {
        requestActions.clearMessages()
        showRequest(request.id)
        const area = findArea(request)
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
                                    // The map does not load names: /measurement-requests/eligible-assignees is not built.
                                    claimant={null}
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

            {isWeatherPreviewEnabled() && (
                <div className="map-page__weather">
                    <WeatherPanel />
                </div>
            )}
        </div>
    )
}

// Keeps the area clear of the search field at the top and the bottom sheet.
function fitAreaAboveSheet(map: LeafletMap, area: Area, sheet: HTMLElement | null) {
    const { south, west, north, east } = areaBoundingBox(area)
    map.fitBounds([[south, west], [north, east]], {
        paddingTopLeft: [24, 140],
        paddingBottomRight: [24, (sheet?.offsetHeight ?? 0) + 16],
    })
}

// The search params with ?uppdrag= set to id, or without it for null. Other params are kept.
function withRequest(id: Id | null) {
    return (current: URLSearchParams) => {
        const next = new URLSearchParams(current)
        if (id === null) next.delete('uppdrag')
        else next.set('uppdrag', String(id))
        return next
    }
}

type RequestMarkerProps = {
    request: MeasurementRequestResponse
    state: ClaimState
    selected: boolean
    onSelect: (request: MeasurementRequestResponse) => void
    // Marker instances by request id, for returning focus to the pin.
    markers: RefObject<Map<Id, LeafletMarker>>
}

// The marker's name, e.g. "Uppdrag, ditt", followed by the message.
const MARKER_TITLES: Record<ClaimState, string> = {
    pending: 'Uppdrag, ledigt',
    mine: 'Uppdrag, ditt',
    other: 'Uppdrag, tagen av en kollega',
}

function RequestMarker({ request, state, selected, onSelect, markers }: RequestMarkerProps) {
    const { id, message } = request
    const title = MARKER_TITLES[state]
    const icon = useMemo(
        () => requestPinIcon(`${title}: ${message}`, title, state, selected),
        [title, message, state, selected],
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
            // Above the report dots; the user's own above other requests, the open one on top.
            zIndexOffset={selected ? 2000 : state === 'mine' ? 1500 : 1000}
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
