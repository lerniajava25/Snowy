import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toResizedJpeg, toSquareJpeg } from './image'

// jsdom can neither decode nor draw pictures: these stand in for the browser and record what it is asked to do.
const decode = vi.fn()
const draw = vi.fn()
const close = vi.fn()
let drawnSize: number[] | null

const file = new File(['picture'], 'IMG_1.png', { type: 'image/png' })

function decodesTo(width: number, height: number) {
    const bitmap = { width, height, close }
    decode.mockResolvedValue(bitmap)
    return bitmap
}

beforeEach(() => {
    vi.clearAllMocks()
    drawnSize = null
    vi.stubGlobal('createImageBitmap', decode)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
        drawnSize = [this.width, this.height]
        return { fillRect: vi.fn(), drawImage: draw } as unknown as null
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done, type) => done(new Blob(['jpeg'], { type })))
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('toResizedJpeg', () => {
    it.each([
        { name: 'a wide photo', size: [4000, 3000], expected: [1600, 1200] },
        { name: 'a tall photo', size: [3000, 4000], expected: [1200, 1600] },
        { name: 'a small photo, which is not enlarged', size: [800, 600], expected: [800, 600] },
    ])('scales $name', async ({ size, expected }) => {
        decodesTo(size[0], size[1])
        const result = await toResizedJpeg(file)

        expect(drawnSize).toEqual(expected)
        expect(result).toMatchObject({ name: 'matning.jpg', type: 'image/jpeg' })
        expect(close).toHaveBeenCalledOnce()
    })

    it('turns the photo the way the camera was held', async () => {
        decodesTo(800, 600)
        await toResizedJpeg(file)
        expect(decode).toHaveBeenCalledWith(file, { imageOrientation: 'from-image' })
    })
})

describe('toSquareJpeg', () => {
    it('cuts out the middle and scales it down', async () => {
        const bitmap = decodesTo(2000, 1000)
        const result = await toSquareJpeg(file)

        expect(draw).toHaveBeenCalledExactlyOnceWith(bitmap, 500, 0, 1000, 1000, 0, 0, 512, 512)
        expect(result.name).toBe('profilbild.jpg')
    })

    it('does not enlarge a small picture', async () => {
        decodesTo(300, 200)
        await toSquareJpeg(file)
        expect(drawnSize).toEqual([200, 200])
    })
})

describe('a picture that cannot be used', () => {
    it('fails when the browser cannot read it', async () => {
        decode.mockRejectedValue(new DOMException('decode', 'InvalidStateError'))
        await expect(toResizedJpeg(file)).rejects.toThrow()
    })

    it('fails when there is no canvas, and frees the picture', async () => {
        decodesTo(800, 600)
        vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null)
        await expect(toResizedJpeg(file)).rejects.toThrow()
        expect(close).toHaveBeenCalledOnce()
    })

    it('fails when it cannot be saved as JPEG', async () => {
        decodesTo(800, 600)
        vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation((done) => done(null))
        await expect(toSquareJpeg(file)).rejects.toThrow()
    })
})
