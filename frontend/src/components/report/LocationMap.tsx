import type { LeafletMouseEvent, Marker as LeafletMarker } from 'leaflet'
import { MapContainer, Marker, TileLayer, useMapEvents } from 'react-leaflet'
import { reportIcon, TILE_ATTRIBUTION, TILE_URL, USER_ZOOM } from '../map/mapSetup'
import type { Coordinates } from './types'

type LocationMapProps = {
    position: Coordinates
    // While editing, the pin can be dragged and the map can be panned, zoomed and tapped.
    editing: boolean
    onChange: (position: Coordinates) => void
}

// Small map showing where the measurement was made. Static unless editing, so it never
// traps page scrolling on a phone.
function LocationMap({ position, editing, onChange }: LocationMapProps) {
    const center: [number, number] = [position.latitude, position.longitude]

    return (
        <div className="location-map">
            <MapContainer
                // Map options are fixed after creation, so switching mode recreates the map.
                // Outside editing, a moved position also recenters it.
                key={editing ? 'edit' : `view-${center.join(',')}`}
                className="location-map__map"
                center={center}
                zoom={USER_ZOOM}
                dragging={editing}
                touchZoom={editing}
                doubleClickZoom={editing}
                scrollWheelZoom={editing}
                boxZoom={editing}
                keyboard={editing}
                zoomControl={editing}
            >
                <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
                <Marker
                    position={center}
                    icon={reportIcon}
                    draggable={editing}
                    interactive={editing}
                    keyboard={false}
                    eventHandlers={{
                        dragend: (event) => {
                            const { lat, lng } = (event.target as LeafletMarker).getLatLng()
                            onChange({ latitude: lat, longitude: lng })
                        },
                    }}
                />
                {editing && <TapToMove onChange={onChange} />}
            </MapContainer>
        </div>
    )
}

function TapToMove({ onChange }: { onChange: (position: Coordinates) => void }) {
    useMapEvents({
        click: (event: LeafletMouseEvent) => onChange({ latitude: event.latlng.lat, longitude: event.latlng.lng }),
    })
    return null
}

export default LocationMap
