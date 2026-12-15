import { useRef, useState } from 'react'
import { DEFAULT_CENTER } from '../components/map/mapSetup'
import { pinDistanceError } from '../components/report/pinDistance'
import type { Coordinates } from '../components/report/types'
import type { useGeolocation } from './useGeolocation'

type PositionOverride = {
    position: Coordinates
    source: 'live' | 'manual'
    // false while a position started from the map (current or default centre) awaits "Klar". Closing the map
    // any other way leaves it unaccepted, so it is never sent without the user's confirmation.
    confirmed: boolean
}

type ReportPositionOptions = {
    location: ReturnType<typeof useGeolocation>
    photoPosition: Coordinates | null
    // The place of the measurement request that is being answered, if any.
    requestedPlace: Coordinates | undefined
    // Whether a moved pin is compared with where the user is (USER only).
    limitsPin: boolean
}

// Where a new measurement was made: the photo's position, unless the user chooses another one.
export function useReportPosition({ location, photoPosition, requestedPlace, limitsPin }: ReportPositionOptions) {
    const [positionOverride, setPositionOverride] = useState<PositionOverride | null>(null)
    // The position the user last accepted, restored when the map editor is left with a pin that is too far away.
    const acceptedOverride = useRef<PositionOverride | null>(null)
    const [editingPosition, setEditingPosition] = useState(false)
    const [positionError, setPositionError] = useState<string | null>(null)

    const overridePosition =
        positionOverride && (positionOverride.confirmed || editingPosition) ? positionOverride.position : null
    const position = overridePosition ?? photoPosition
    // Where the user is: the current fix, or else where the camera photo was taken.
    const here = location.position && !location.stale ? location.position : photoPosition
    // Only a pin the user moves is compared: the GPS positions come from the device.
    const pinError =
        limitsPin && editingPosition && positionOverride?.source === 'manual'
            ? pinDistanceError(positionOverride.position, here)
            : null

    // Leaving the map without "Klar": a pin that is too far away is never kept, the last accepted one comes back.
    function closePositionEditor() {
        if (pinError) setPositionOverride(acceptedOverride.current)
        setEditingPosition(false)
    }

    function resetPosition() {
        setPositionOverride(null)
        acceptedOverride.current = null
        setEditingPosition(false)
        setPositionError(null)
    }

    function editPosition(editing: boolean) {
        // The message next to the map says that the pin is too far away.
        if (!editing && pinError) return
        setEditingPosition(editing)
        // "Klar" (or closing the map from the Plats row) accepts a position chosen on the map.
        if (!editing && positionOverride) {
            const accepted = { ...positionOverride, confirmed: true }
            acceptedOverride.current = accepted
            if (!positionOverride.confirmed) setPositionOverride(accepted)
        }
    }

    function movePin(next: Coordinates) {
        // Moving the pin keeps an unaccepted map position unaccepted until "Klar".
        setPositionOverride({ position: next, source: 'manual', confirmed: positionOverride?.confirmed ?? true })
        setPositionError(null)
    }

    function choosePositionOnMap() {
        // Starts at an earlier unaccepted pin, where the user is, the requested place, or the
        // municipality's default centre. It stays provisional until "Klar"; the send button is disabled meanwhile.
        // A USER starts where they are, since this form wants the pin close to it.
        const start = positionOverride?.position ??
            (limitsPin ? here : location.position) ??
            requestedPlace ?? { latitude: DEFAULT_CENTER[0], longitude: DEFAULT_CENTER[1] }
        setPositionOverride({
            position: { latitude: start.latitude, longitude: start.longitude },
            source: 'manual',
            confirmed: false,
        })
        setPositionError(null)
        setEditingPosition(true)
    }

    function takeLivePosition() {
        if (location.position) {
            const live: PositionOverride = { position: location.position, source: 'live', confirmed: true }
            acceptedOverride.current = live
            setPositionOverride(live)
            setPositionError(null)
            setEditingPosition(false)
        }
    }

    return {
        position,
        positionOverride,
        here,
        pinError,
        editingPosition,
        positionError,
        setPositionError,
        closePositionEditor,
        resetPosition,
        editPosition,
        movePin,
        choosePositionOnMap,
        takeLivePosition,
    }
}
