import { hasRole } from '../../auth/roles'
import type { CurrentUserResponse, Id, MeasurementRequestResponse } from '../../types/api'
import { findArea } from '../map/geo'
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

// Whether an open request has been claimed, and by whom. Claimed means IN_PROGRESS: assignedTo is then the person
// who accepted it. A PENDING INDIVIDUAL request also has assignedTo (who it is meant for), but nobody has taken it.
export type ClaimState = 'pending' | 'mine' | 'other'

export function claimState(request: Pick<MeasurementRequestResponse, 'status' | 'assignedTo'>, meId: Id | null): ClaimState {
    if (request.status !== 'IN_PROGRESS') return 'pending'
    return meId !== null && request.assignedTo === meId ? 'mine' : 'other'
}

// A request has no title of its own, so its card shows the start of the message: at most 20 characters including
// the ellipsis, cut after a whole word when that keeps at least half of it.
const TITLE_MAX = 20

export function requestTitle(message: string): string {
    const text = message.trim().replace(/\s+/g, ' ')
    const chars = [...text]
    if (chars.length <= TITLE_MAX) return text
    const cut = chars.slice(0, TITLE_MAX - 1).join('')
    const space = cut.lastIndexOf(' ')
    return `${(space >= TITLE_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

// The claim in words, for the map's request sheet.
export function claimText(state: ClaimState, claimant: string | null): string {
    if (state === 'mine') return 'Ditt uppdrag'
    if (state === 'other') return `Tagen av ${claimant ?? 'en kollega'}`
    return 'Väntar på någon'
}

// The creator, whatever their role is now, or any ADMIN. Same rule as the backend.
export function canCancel(request: MeasurementRequestResponse, me: Me): boolean {
    const isOpen = request.status === 'PENDING' || request.status === 'IN_PROGRESS'
    return me !== null && isOpen && (request.requestedBy === me.id || me.role === 'ADMIN')
}

// "Mina": what the user has taken. AGENT and ADMIN also have the requests they created.
export function isMine(request: MeasurementRequestResponse, me: Me): boolean {
    if (!me) return false
    return request.assignedTo === me.id || (hasRole(me.role, 'AGENT') && request.requestedBy === me.id)
}

// The district, e.g. "Piteå stadsdistrikt". Worked out from the coordinates, since the API knows no districts.
// null outside every district.
export function requestPlace(position: Coordinates): string | null {
    return findArea(position)?.name ?? null
}
