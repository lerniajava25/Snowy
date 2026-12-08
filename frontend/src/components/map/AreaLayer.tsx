import { Polygon, Tooltip } from 'react-leaflet'
import { AREAS } from './areas'

type AreaLayerProps = {
    selectedAreaId?: string
}

// District outlines with their names. Not interactive, so taps reach the map and the pins.
// Areas are chosen with the search field instead (keyboard and screen reader accessible).
function AreaLayer({ selectedAreaId }: AreaLayerProps) {
    return (
        <>
            {AREAS.map((area) => {
                const selected = area.id === selectedAreaId
                return (
                    <Polygon
                        // Leaflet sets className only when a path is created, so a change of selection remounts it.
                        key={`${area.id}-${selected}`}
                        positions={area.polygon}
                        interactive={false}
                        pathOptions={{ className: `area area--${area.kind}${selected ? ' area--selected' : ''}` }}
                    >
                        <Tooltip permanent direction="center" className="area-label">
                            {area.name}
                        </Tooltip>
                    </Polygon>
                )
            })}
        </>
    )
}

export default AreaLayer
