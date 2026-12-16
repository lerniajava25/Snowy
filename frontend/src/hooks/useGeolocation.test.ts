import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useGeolocation } from './useGeolocation'

// jsdom has no location. Set before the hook loads, since it looks for it once.
const device = vi.hoisted(() => {
    const device = { watchPosition: vi.fn(), clearWatch: vi.fn() }
    Object.defineProperty(navigator, 'geolocation', { value: device, configurable: true })
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true })
    return device
})

// The newest watch that was started.
const watch = () => device.watchPosition.mock.calls.at(-1)! as [PositionCallback, PositionErrorCallback]

function fix(latitude: number, accuracy = 5) {
    act(() => watch()[0]({ coords: { latitude, longitude: 21.4794, accuracy } } as GeolocationPosition))
}

function fail(code: 1 | 2 | 3) {
    act(() => watch()[1]({ code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: '' }))
}

beforeEach(() => {
    vi.resetAllMocks()
    device.watchPosition.mockReturnValue(1)
})

describe('useGeolocation', () => {
    it('waits for the first position and then follows the device', () => {
        const { result } = renderHook(() => useGeolocation())
        expect(result.current).toMatchObject({ status: 'loading', position: null })

        fix(65.1, 12)
        expect(result.current).toMatchObject({
            status: 'ok',
            position: { latitude: 65.1, longitude: 21.4794 },
            accuracy: 12,
            stale: false,
        })
        fix(65.2)
        expect(result.current.position?.latitude).toBe(65.2)
    })

    it('stops following the device when the page closes', () => {
        const { unmount } = renderHook(() => useGeolocation())
        unmount()
        expect(device.clearWatch).toHaveBeenCalledExactlyOnceWith(1)
    })
})

describe('useGeolocation errors', () => {
    it('is denied without permission, also when there was a position', () => {
        const { result } = renderHook(() => useGeolocation())
        fix(65.1)
        fail(1)
        expect(result.current).toMatchObject({ status: 'denied', position: null, accuracy: null })
    })

    it.each([2, 3] as const)('is unavailable when there never was a position (code %i)', (code) => {
        const { result } = renderHook(() => useGeolocation())
        fail(code)
        expect(result.current).toMatchObject({ status: 'unavailable', position: null })
    })

    it('keeps an old position after a timeout, marked as stale until the next one', () => {
        const { result } = renderHook(() => useGeolocation())
        fix(65.1)
        fail(3)
        expect(result.current).toMatchObject({ status: 'ok', position: { latitude: 65.1 }, stale: true })
        fix(65.2)
        expect(result.current).toMatchObject({ position: { latitude: 65.2 }, stale: false })
    })

    it('starts over on retry', () => {
        const { result } = renderHook(() => useGeolocation())
        fail(1)
        act(() => result.current.retry?.())
        expect(result.current.status).toBe('loading')
        expect(device.clearWatch).toHaveBeenCalledOnce()
        expect(device.watchPosition).toHaveBeenCalledTimes(2)

        fix(65.1)
        expect(result.current.status).toBe('ok')
    })

    it('does not wait forever when a retry fails', () => {
        const { result } = renderHook(() => useGeolocation())
        fix(65.1)
        act(() => result.current.retry?.())
        fail(3)
        expect(result.current).toMatchObject({ status: 'unavailable', position: { latitude: 65.1 }, stale: true })
    })

    it('is unavailable without a retry when the page is not secure', async () => {
        Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true })
        vi.resetModules()
        const { useGeolocation: insecure } = await import('./useGeolocation')
        const { result } = renderHook(() => insecure())

        expect(result.current).toMatchObject({ status: 'unavailable', retry: undefined })
        expect(device.watchPosition).not.toHaveBeenCalled()
    })
})
