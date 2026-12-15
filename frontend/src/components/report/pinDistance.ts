import { distanceInMeters } from '../map/geo'
import type { Coordinates } from './types'

// A help for a USER to place the pin where they are, so it does not end up far away by mistake. Not a security
// rule and no guarantee of where a measurement was made: only this form checks it, and the API accepts any valid
// coordinates. AGENT and ADMIN get no limit here.
export const MAX_PIN_DISTANCE_M = 50

// What to tell a USER whose moved pin is too far away for this form, or null when it is close enough.
export function pinDistanceError(pin: Coordinates, here: Coordinates | null): string | null {
    if (!here) {
        return 'Vi har inte din position just nu, så vi kan inte jämföra platsen med var du är. Kontrollera att platstjänster är på.'
    }
    const distance = distanceInMeters(pin, here)
    if (distance <= MAX_PIN_DISTANCE_M) return null
    return `Platsen är ${Math.round(distance)} m från där du är. Välj en plats högst ${MAX_PIN_DISTANCE_M} m bort, inom cirkeln.`
}
