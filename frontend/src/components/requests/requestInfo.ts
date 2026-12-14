import { hasRole } from '../../auth/roles'
import type { CurrentUserResponse, MeasurementRequestResponse } from '../../types/api'
import { findArea } from '../map/geo'
import { placeNear } from '../map/measuringPlaces'
import type { Coordinates } from '../report/types'

// The board's columns, also the values of ?status=. Klara holds sent measurements, not completed requests.
export type BoardStatus = 'vantar' | 'pagar' | 'klara'

export const boardStatusLabels: Record<BoardStatus, string> = { vantar: 'Väntar', pagar: 'Pågår', klara: 'Klara' }

type Me = Pick<CurrentUserResponse, 'id' | 'role'> | null

// What to offer for a request. Hiding controls is not security: the backend enforces who may do what.
export function canAccept(request: MeasurementRequestResponse, me: Me): boolean {
    return (
        me !== null &&
        request.status === 'PENDING' &&
        (request.assignmentType === 'BROADCAST' || request.assignedTo === me.id)
    )
}

export function canPerform(request: MeasurementRequestResponse, me: Me): boolean {
    return me !== null && request.status === 'IN_PROGRESS' && request.assignedTo === me.id
}

// The creator or an ADMIN, never a USER.
export function canCancel(request: MeasurementRequestResponse, me: Me): boolean {
    const isOpen = request.status === 'PENDING' || request.status === 'IN_PROGRESS'
    return me !== null && isOpen && hasRole(me.role, 'AGENT') && (request.requestedBy === me.id || me.role === 'ADMIN')
}

// "Mina": what the user has taken. AGENT and ADMIN also have the requests they created.
export function isMine(request: MeasurementRequestResponse, me: Me): boolean {
    if (!me) return false
    return request.assignedTo === me.id || (hasRole(me.role, 'AGENT') && request.requestedBy === me.id)
}

// "Piteå stadsdistrikt · Mätplats 4". Worked out from the coordinates, since the API knows neither districts
// nor measuring places. null outside every district.
export function requestPlace(position: Coordinates): string | null {
    return [findArea(position)?.name, placeNear(position)?.name].filter(Boolean).join(' · ') || null
}
