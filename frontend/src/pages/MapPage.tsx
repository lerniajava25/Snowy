import type { Map as LeafletMap } from 'leaflet'
import { useEffect, useRef, useState } from 'react'
import { Circle, MapContainer, Marker, Popup, TileLayer, ZoomControl } from 'react-leaflet'
import { LocateIcon } from '../components/icons'
import AreaLayer from '../components/map/AreaLayer'
import {
    DEFAULT_CENTER,
    DEFAULT_ZOOM,
    reportIcon,
    TILE_ATTRIBUTION,
    TILE_URL,
    USER_ZOOM,
    userIcon,
} from '../components/map/mapSetup'
import NewMeasurementButton from '../components/NewMeasurementButton'
import WeatherPanel from '../components/WeatherPanel'
import ErrorBanner from '../components/ui/ErrorBanner'
import Spinner from '../components/ui/Spinner'
import { useGeolocation } from '../hooks/useGeolocation'
import { useVisibleReports } from '../hooks/useVisibleReports'
import type { ReportResponse } from '../types/api'
import { surfaceTypeLabels } from '../types/labels'
import { formatDateTime, formatSnowDepth } from '../utils/format'
import './MapPage.css'

const locationMessages = {
    denied:
        'Snowy behöver din plats för att visa var du är och koppla rapporter till rätt väg. ' +
        'Tillåt plats för den här webbplatsen i webbläsarens inställningar och tryck sedan på Försök igen.',
    unavailable:
        'Snowy behöver din plats för att visa var du är, men den kunde inte hämtas. ' +
        'Kontrollera att platstjänster är påslagna på enheten. Plats kräver också en säker anslutning (https). ' +
        'Kartan visar en standardposition så länge.',
}

function MapPage() {
    const [map, setMap] = useState<LeafletMap | null>(null)
    const location = useGeolocation()
    const reports = useVisibleReports(map)
    const hasCenteredOnUser = useRef(false)
    const { position } = location

    // Center on the user once, when the first position arrives. Later updates leave the view alone.
    useEffect(() => {
        if (!map || !position || hasCenteredOnUser.current) return
        hasCenteredOnUser.current = true
        map.setView([position.latitude, position.longitude], USER_ZOOM)
    }, [map, position])

    function centerOnUser() {
        if (!map || !position) return
        map.setView([position.latitude, position.longitude], Math.max(map.getZoom(), USER_ZOOM))
    }

    const locationMissing = location.status === 'denied' || location.status === 'unavailable'
    const showEmpty = reports.status === 'loaded' && reports.reports.length === 0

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
                    // One world copy only, so the visible area never crosses the date line.
                    maxBounds={[[-90, -180], [90, 180]]}
                    maxBoundsViscosity={1}
                    minZoom={3}
                >
                    <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
                    <ZoomControl position="bottomleft" />
                    <AreaLayer />

                    {reports.reports.map((report) => (
                        <ReportMarker key={report.id} report={report} />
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

                <div className="map-page__overlay">
                    {locationMissing && (
                        <ErrorBanner
                            title="Din plats visas inte"
                            message={locationMessages[location.status as 'denied' | 'unavailable']}
                            onRetry={location.retry}
                        />
                    )}
                    {reports.error && (
                        <ErrorBanner
                            message={reports.error}
                            onRetry={reports.retry}
                            retrying={reports.status === 'loading'}
                        />
                    )}
                    {!reports.error && reports.status === 'loading' && (
                        <p className="map-page__status" role="status">
                            <Spinner decorative />
                            Hämtar rapporter…
                        </p>
                    )}
                    {showEmpty && (
                        <p className="map-page__status" role="status">
                            Inga rapporter i det här området. Flytta kartan eller tryck på Ny mätning för att rapportera.
                        </p>
                    )}
                </div>

                <button
                    type="button"
                    className="map-page__locate"
                    onClick={centerOnUser}
                    disabled={!map || !position}
                    aria-label="Centrera kartan på min position"
                >
                    <LocateIcon />
                </button>

                <NewMeasurementButton />
            </div>

            {import.meta.env.DEV && import.meta.env.VITE_WEATHER_PREVIEW === 'true' && (
                <div className="map-page__weather">
                    <WeatherPanel />
                </div>
            )}
        </div>
    )
}

type ReportMarkerProps = {
    report: ReportResponse
}

// Shows the user-confirmed surface only; the AI suggestion is never presented as confirmed.
function ReportMarker({ report }: ReportMarkerProps) {
    const snowDepth = formatSnowDepth(report.snowDepthCm)

    return (
        <Marker position={[report.latitude, report.longitude]} icon={reportIcon} title={`Rapport: ${snowDepth} snö`}>
            <Popup>
                <dl className="report-popup">
                    <dt>Snödjup</dt>
                    <dd>{snowDepth}</dd>
                    <dt>Underlag</dt>
                    <dd>{report.surfaceType ? surfaceTypeLabels[report.surfaceType] : 'Ej bekräftad'}</dd>
                    <dt>Rapporterad</dt>
                    <dd>
                        <time dateTime={report.createdAt}>{formatDateTime(report.createdAt)}</time>
                    </dd>
                </dl>
            </Popup>
        </Marker>
    )
}

export default MapPage
