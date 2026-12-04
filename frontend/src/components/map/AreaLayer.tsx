import { Polygon, Tooltip } from 'react-leaflet'
import { AREAS } from './areas'

// District outlines with their names. Not interactive, so taps reach the map and the report markers.
function AreaLayer() {
    return (
        <>
            {AREAS.map((area) => (
                <Polygon
                    key={area.name}
                    positions={area.polygon}
                    interactive={false}
                    pathOptions={{ className: `area area--${area.kind}` }}
                >
                    <Tooltip permanent direction="center" className="area-label">
                        {area.name}
                    </Tooltip>
                </Polygon>
            ))}
        </>
    )
}

export default AreaLayer
