import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Coordinates } from '../components/report/types'
import type { useGeolocation } from './useGeolocation'
import { useReportPosition } from './useReportPosition'

const HERE = { latitude: 65.3172, longitude: 21.4794 }
// About 22 m and 111 m north of HERE.
const NEAR = { ...HERE, latitude: HERE.latitude + 0.0002 }
const FAR = { ...HERE, latitude: HERE.latitude + 0.001 }
const REQUESTED = { latitude: 65.28, longitude: 21.41 }

function locationAt(position: Coordinates | null, stale = false): ReturnType<typeof useGeolocation> {
    return { status: position ? 'ok' : 'unavailable', position, accuracy: position && 5, stale, retry: undefined }
}

function renderPosition(options: Partial<Parameters<typeof useReportPosition>[0]> = {}) {
    return renderHook((props) => useReportPosition(props), {
        initialProps: {
            location: locationAt(HERE),
            photoPosition: HERE,
            requestedPlace: undefined,
            limitsPin: true,
            ...options,
        },
    })
}

describe('useReportPosition', () => {
    it("uses the photo's place, also when the user has moved since", () => {
        const { result } = renderPosition({ location: locationAt(FAR) })
        expect(result.current.position).toEqual(HERE)
    })

    it('uses a pin moved close by, once the user is done', () => {
        const { result } = renderPosition()
        act(() => result.current.editPosition(true))
        act(() => result.current.movePin(NEAR))
        expect(result.current.pinError).toBeNull()
        act(() => result.current.editPosition(false))
        expect(result.current).toMatchObject({ position: NEAR, editingPosition: false })
    })

    it('can use the current place for a photo without one', () => {
        const { result } = renderPosition({ photoPosition: null })
        expect(result.current.position).toBeNull()
        act(() => result.current.takeLivePosition())
        expect(result.current.position).toEqual(HERE)
        expect(result.current.positionOverride?.source).toBe('live')
    })

    it('starts the map where the user is, and uses that place only after Klar', () => {
        const { result } = renderPosition({ photoPosition: null })
        act(() => result.current.choosePositionOnMap())
        expect(result.current).toMatchObject({ position: HERE, editingPosition: true })

        // Left without "Klar".
        act(() => result.current.closePositionEditor())
        expect(result.current.position).toBeNull()

        act(() => result.current.choosePositionOnMap())
        act(() => result.current.editPosition(false))
        expect(result.current.position).toEqual(HERE)
    })

    it('starts the map at the requested place when nobody knows where the user is', () => {
        const { result } = renderPosition({
            photoPosition: null,
            location: locationAt(null),
            requestedPlace: REQUESTED,
            limitsPin: false,
        })
        act(() => result.current.choosePositionOnMap())
        expect(result.current.position).toEqual(REQUESTED)
    })

    it('goes back to the photo when the position is reset', () => {
        const { result } = renderPosition()
        act(() => result.current.movePin(NEAR))
        expect(result.current.position).toEqual(NEAR)
        act(() => result.current.resetPosition())
        expect(result.current.position).toEqual(HERE)
    })
})

describe('useReportPosition with a pin that is too far away', () => {
    it('explains it and does not let the user finish', () => {
        const { result } = renderPosition()
        act(() => result.current.editPosition(true))
        act(() => result.current.movePin(FAR))
        expect(result.current.pinError).toMatch(/^Platsen är 111 m från där du är\./)

        act(() => result.current.editPosition(false))
        expect(result.current.editingPosition).toBe(true)
    })

    it('brings the last accepted place back when the map is left', () => {
        const { result } = renderPosition()
        act(() => result.current.editPosition(true))
        act(() => result.current.movePin(NEAR))
        act(() => result.current.editPosition(false))
        act(() => result.current.editPosition(true))
        act(() => result.current.movePin(FAR))
        act(() => result.current.closePositionEditor())
        expect(result.current.position).toEqual(NEAR)
    })

    it('says so when it cannot compare, since the position is missing', () => {
        const { result } = renderPosition({ photoPosition: null, location: locationAt(HERE, true) })
        act(() => result.current.editPosition(true))
        act(() => result.current.movePin(NEAR))
        expect(result.current.pinError).toMatch(/^Vi har inte din position just nu/)
    })

    it('has no limit for AGENT and ADMIN', () => {
        const { result } = renderPosition({ limitsPin: false })
        act(() => result.current.editPosition(true))
        act(() => result.current.movePin(FAR))
        expect(result.current.pinError).toBeNull()
    })
})
