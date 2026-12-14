import { Fragment } from 'react'
import { Polygon, Tooltip } from 'react-leaflet'
import { AREAS } from './areas'
import { findAreaById } from './geo'

type AreaLayerProps = {
    selectedAreaId?: string
}

// District outlines, each with one name however many parts it has. Not interactive: a tap reaches the map,
// which finds the district (MapPage). The search field is the keyboard and screen reader way to choose one.
function AreaLayer({ selectedAreaId }: AreaLayerProps) {
    // Neighbours share their border, so the selected area is drawn last, with a light line under its dashes.
    // Otherwise the neighbour's color shows through the gaps.
    const selectedArea = findAreaById(selectedAreaId ?? null)
    const others = AREAS.filter((area) => area !== selectedArea)
    const areas = selectedArea ? [...others, selectedArea] : others

    return (
        <>
            {areas.map((area) => {
                const selected = area.id === selectedAreaId
                return (
                    // Leaflet sets className only when a path is created, so a change of selection remounts it.
                    <Fragment key={`${area.id}-${selected}`}>
                        {selected && (
                            <Polygon
                                positions={area.parts}
                                interactive={false}
                                pathOptions={{ className: 'area-underline' }}
                            />
                        )}
                        <Polygon
                            positions={area.parts}
                            interactive={false}
                            pathOptions={{ className: `area area--${area.kind}${selected ? ' area--selected' : ''}` }}
                        >
                            <Tooltip permanent position={area.labelPoint} direction="center" className="area-label">
                                {area.name}
                            </Tooltip>
                        </Polygon>
                    </Fragment>
                )
            })}
        </>
    )
}

export default AreaLayer
