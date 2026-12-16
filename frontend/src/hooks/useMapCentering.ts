import type { Map as LeafletMap } from 'leaflet'
import { useEffect, useRef, type RefObject } from 'react'
import { setViewAboveSheet } from '../components/map/mapView'
import type { Id, MeasurementRequestResponse } from '../types/api'
import type { GeolocationState } from './useGeolocation'

// Close enough to read street names, wide enough to see what is nearby.
const HOME_ZOOM = 14

type MapCenteringOptions = {
    map: LeafletMap | null
    position: GeolocationState['position']
    status: GeolocationState['status']
    chosenAreaId: string | null
    // ?uppdrag=, and that request once it has loaded.
    requestId: Id | null
    selectedRequest: MeasurementRequestResponse | undefined
    sheetRef: RefObject<HTMLElement | null>
}

// Moves the map on its own: to the user once, or to the request the page was opened with.
export function useMapCentering({
    map,
    position,
    status,
    chosenAreaId,
    requestId,
    selectedRequest,
    sheetRef,
}: MapCenteringOptions) {
    // The map instance that has been centered on the user.
    const centeredMap = useRef<LeafletMap | null>(null)
    // Set by "Försök igen" without a position: the next position centers the map, even on a picked area.
    const centerOnNextFix = useRef(false)
    const requestToShow = useRef(requestId)

    // Center on the user once, when the first position arrives. Later updates leave the view alone,
    // and so does a first position that arrives after the user has picked an area themselves.
    // A retry the user asked for (centerOnNextFix) centers once more.
    useEffect(() => {
        if (!map) return
        const alreadyHandled = centeredMap.current === map || chosenAreaId !== null
        // A picked area counts as handled for good, so going back to the user's own area does not move the map.
        if (position || chosenAreaId !== null) centeredMap.current = map
        if (!position) return
        if (centerOnNextFix.current) centerOnNextFix.current = false
        else if (alreadyHandled) return
        setViewAboveSheet(map, [position.latitude, position.longitude], HOME_ZOOM, sheetRef.current)
    }, [map, position, chosenAreaId, sheetRef])

    // "Visa på karta": moves to the request once, when it has loaded. Counts as centered, so a position that
    // arrives later does not move the map away from it.
    useEffect(() => {
        if (!map || !selectedRequest || requestToShow.current !== selectedRequest.id) return
        requestToShow.current = null
        centeredMap.current = map
        setViewAboveSheet(map, [selectedRequest.latitude, selectedRequest.longitude], HOME_ZOOM, sheetRef.current)
    }, [map, selectedRequest, sheetRef])

    // A retry that ends without a position must not center a much later fix (e.g. after picking an area).
    useEffect(() => {
        if (status === 'denied' || status === 'unavailable') centerOnNextFix.current = false
    }, [status])

    function centerOnNextPosition() {
        centerOnNextFix.current = true
    }

    return { centerOnNextPosition }
}
