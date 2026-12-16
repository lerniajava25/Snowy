import type { Marker as LeafletMarker } from 'leaflet'
import { useMemo, type RefObject } from 'react'
import { Marker } from 'react-leaflet'
import type { Id, MeasurementRequestResponse } from '../../types/api'
import type { ClaimState } from '../requests/requestInfo'
import { requestPinIcon } from './mapSetup'

type RequestMarkerProps = {
    request: MeasurementRequestResponse
    state: ClaimState
    selected: boolean
    onSelect: (request: MeasurementRequestResponse) => void
    // Marker instances by request id, for returning focus to the pin.
    markers: RefObject<Map<Id, LeafletMarker>>
}

// The marker's name, e.g. "Uppdrag, ditt", followed by the message.
const MARKER_TITLES: Record<ClaimState, string> = {
    pending: 'Uppdrag, ledigt',
    mine: 'Uppdrag, ditt',
    other: 'Uppdrag, tagen av en kollega',
}

function RequestMarker({ request, state, selected, onSelect, markers }: RequestMarkerProps) {
    const { id, message } = request
    const title = MARKER_TITLES[state]
    const icon = useMemo(
        () => requestPinIcon(`${title}: ${message}`, title, state, selected),
        [title, message, state, selected],
    )

    return (
        <Marker
            ref={(marker) => {
                if (!marker) return
                markers.current.set(id, marker)
                return () => {
                    markers.current.delete(id)
                }
            }}
            position={[request.latitude, request.longitude]}
            icon={icon}
            // Above the report dots; the user's own above other requests, the open one on top.
            zIndexOffset={selected ? 2000 : state === 'mine' ? 1500 : 1000}
            eventHandlers={{
                click: () => onSelect(request),
                keydown: (event) => {
                    const key = (event.originalEvent as KeyboardEvent).key
                    if (key === 'Enter' || key === ' ') {
                        event.originalEvent.preventDefault()
                        onSelect(request)
                    }
                },
            }}
        />
    )
}

export default RequestMarker
