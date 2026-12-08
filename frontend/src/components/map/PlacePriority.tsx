import { MapPinIcon } from '../icons'
import { priorityLabels, type Priority } from './measuringPlaces'

// Shared by the area list and the measuring place sheet, so a priority looks the same everywhere.
// Priority is temporary mock data (see measuringPlaces.ts). Styles are in sheets.css.

// Pin tile in the priority color, like the map pin. Decorative: the tag or label carries the priority.
export function PlaceIcon({ priority }: { priority: Priority }) {
    return (
        <span className={`place-icon place-icon--${priority.toLowerCase()}`} aria-hidden="true">
            <MapPinIcon />
        </span>
    )
}

// Hög / Medel / Låg tag. Ingen shows no tag.
export function PriorityTag({ priority }: { priority: Priority }) {
    if (priority === 'NONE') return null
    return (
        <span className={`place-priority place-priority--${priority.toLowerCase()}`}>
            <span className="visually-hidden">Prioritet </span>
            {priorityLabels[priority]}
        </span>
    )
}
