import type { LatLng, LeafletMouseEvent, Map as LeafletMap, Marker as LeafletMarker } from 'leaflet'
import { useState } from 'react'
import { AttributionControl, Circle, MapContainer, Marker, TileLayer, useMapEvents } from 'react-leaflet'
import { reportIcon, TILE_ATTRIBUTION, TILE_URL, USER_ZOOM } from '../map/mapSetup'
import Button from '../ui/Button'
import type { Coordinates } from './types'

type LocationMapProps = {
    position: Coordinates
    // While editing, the pin can be dragged and the map can be panned, zoomed and tapped.
    editing: boolean
    // Where the zoom starts; close up unless given.
    zoom?: number
    // While editing: a circle that shows how far the pin should be moved at most. Only drawn, not checked here.
    allowedArea?: { center: Coordinates; radius: number }
    onChange: (position: Coordinates) => void
}

// The map can be panned past the date line, so longitudes are wrapped into -180..180.
function toCoordinates(latLng: LatLng): Coordinates {
    const { lat, lng } = latLng.wrap()
    return { latitude: lat, longitude: lng }
}

// Small map showing where the measurement was made. Static unless editing, so it never
// traps page scrolling on a phone.
function LocationMap({ position, editing, zoom = USER_ZOOM, allowedArea, onChange }: LocationMapProps) {
    const center: [number, number] = [position.latitude, position.longitude]
    const [map, setMap] = useState<LeafletMap | null>(null)

    return (
        <>
            <div className={editing ? 'location-map location-map--editing' : 'location-map'}>
                <MapContainer
                    // Map options are fixed after creation, so switching mode recreates the map.
                    // Outside editing, a moved position also recenters it.
                    key={editing ? 'edit' : `view-${center.join(',')}`}
                    ref={setMap}
                    className="location-map__map"
                    center={center}
                    zoom={zoom}
                    dragging={editing}
                    touchZoom={editing}
                    doubleClickZoom={editing}
                    scrollWheelZoom={editing}
                    boxZoom={editing}
                    keyboard={editing}
                    zoomControl={editing}
                    attributionControl={false}
                >
                    {/* Without the "Leaflet" link, like on the map page. */}
                    <AttributionControl prefix={false} />
                    <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
                    {editing && allowedArea && (
                        <Circle
                            center={[allowedArea.center.latitude, allowedArea.center.longitude]}
                            radius={allowedArea.radius}
                            pathOptions={{ className: 'location-map__allowed' }}
                            interactive={false}
                        />
                    )}
                    <Marker
                        position={center}
                        icon={reportIcon}
                        draggable={editing}
                        interactive={editing}
                        keyboard={false}
                        eventHandlers={{
                            dragend: (event) => onChange(toCoordinates((event.target as LeafletMarker).getLatLng())),
                        }}
                    />
                    {editing && <TapToMove onChange={onChange} />}
                </MapContainer>
            </div>
            {/* Keyboard alternative: pan the map with the arrow keys, then move the pin to the ring. */}
            {editing && map && (
                <Button variant="secondary" onClick={() => onChange(toCoordinates(map.getCenter()))}>
                    Flytta nålen till ringen
                </Button>
            )}
        </>
    )
}

function TapToMove({ onChange }: { onChange: (position: Coordinates) => void }) {
    useMapEvents({
        click: (event: LeafletMouseEvent) => onChange(toCoordinates(event.latlng)),
    })
    return null
}

export default LocationMap
