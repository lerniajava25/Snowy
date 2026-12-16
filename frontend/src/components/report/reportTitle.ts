import { findArea } from '../map/geo'
import type { Coordinates } from './types'

// Where a report was made: its district, worked out from the coordinates.
export function reportTitle(position: Coordinates): string {
    return findArea(position)?.name ?? 'Utanför områdena'
}
