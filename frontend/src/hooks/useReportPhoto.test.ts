import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toResizedJpeg } from '../utils/image'
import type { useGeolocation } from './useGeolocation'
import { useReportPhoto } from './useReportPhoto'

// jsdom has no canvas to resize the photo with.
vi.mock('../utils/image', () => ({
    ACCEPTED_IMAGE_TYPES: ['image/jpeg', 'image/png', 'image/webp'],
    toResizedJpeg: vi.fn(),
}))

const HERE = { latitude: 65.3172, longitude: 21.4794 }
const location: ReturnType<typeof useGeolocation> = {
    status: 'ok',
    position: HERE,
    accuracy: 5,
    stale: false,
    retry: undefined,
}
const original = new File(['big'], 'IMG_1.jpg', { type: 'image/jpeg' })
const resized = new File(['small'], 'matning.jpg', { type: 'image/jpeg' })
const onReplaced = vi.fn()

beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(toResizedJpeg).mockResolvedValue(resized)
    vi.mocked(URL.createObjectURL).mockReturnValueOnce('blob:1').mockReturnValueOnce('blob:2')
})

describe('useReportPhoto', () => {
    it('keeps the resized photo with the place where it was taken', async () => {
        const { result } = renderHook(() => useReportPhoto())
        await act(() => result.current.selectPhoto(original, 'camera', location, onReplaced))

        expect(result.current.photo).toEqual({
            file: resized,
            url: 'blob:1',
            source: 'camera',
            position: HERE,
            accuracy: 5,
        })
        expect(onReplaced).toHaveBeenCalledOnce()
        expect(result.current.processingPhoto).toBe(false)
    })

    it.each([
        { name: 'from the gallery, which can be old', source: 'gallery', at: location },
        { name: 'taken with an old position', source: 'camera', at: { ...location, stale: true } },
        { name: 'taken without a position', source: 'camera', at: { ...location, position: null, accuracy: null } },
    ] as const)('gives no place to a photo $name', async ({ source, at }) => {
        const { result } = renderHook(() => useReportPhoto())
        await act(() => result.current.selectPhoto(original, source, at, onReplaced))
        expect(result.current.photo).toMatchObject({ position: null, accuracy: null })
    })

    it('accepts a photo without a type, which some cameras leave out', async () => {
        const { result } = renderHook(() => useReportPhoto())
        await act(() => result.current.selectPhoto(new File(['x'], 'x'), 'camera', location, onReplaced))
        expect(result.current.photo).not.toBeNull()
    })

    it('frees the preview when the photo is replaced and when the page closes', async () => {
        const { result, unmount } = renderHook(() => useReportPhoto())
        await act(() => result.current.selectPhoto(original, 'camera', location, onReplaced))
        await act(() => result.current.selectPhoto(original, 'camera', location, onReplaced))
        expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:1')

        unmount()
        expect(URL.revokeObjectURL).toHaveBeenLastCalledWith('blob:2')
    })
})

describe('useReportPhoto errors', () => {
    it('refuses a file that is not a photo', async () => {
        const { result } = renderHook(() => useReportPhoto())
        const pdf = new File(['text'], 'note.pdf', { type: 'application/pdf' })
        await act(() => result.current.selectPhoto(pdf, 'gallery', location, onReplaced))

        expect(result.current.photoError).toMatch(/Bildformatet stöds inte/)
        expect(toResizedJpeg).not.toHaveBeenCalled()
        expect(result.current.photo).toBeNull()
    })

    it('keeps the earlier photo when a new one cannot be read', async () => {
        const { result } = renderHook(() => useReportPhoto())
        await act(() => result.current.selectPhoto(original, 'camera', location, onReplaced))
        vi.mocked(toResizedJpeg).mockRejectedValueOnce(new Error('decode'))
        await act(() => result.current.selectPhoto(original, 'camera', location, onReplaced))

        expect(result.current.photoError).toBe('Bilden kunde inte läsas. Ta en ny bild eller välj en annan.')
        expect(result.current.photo?.url).toBe('blob:1')
        expect(result.current.processingPhoto).toBe(false)
        expect(onReplaced).toHaveBeenCalledOnce()
    })
})
