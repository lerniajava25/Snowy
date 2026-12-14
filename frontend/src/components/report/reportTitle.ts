import { findArea } from '../map/geo'
import { placeNear } from '../map/measuringPlaces'
import type { Coordinates } from './types'

// Where a report was made: its measuring place, else its area.
export function reportTitle(position: Coordinates): string {
    return placeNear(position)?.name ?? findArea(position)?.name ?? 'Utanför områdena'
}
