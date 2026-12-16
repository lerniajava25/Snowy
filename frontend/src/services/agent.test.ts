import { beforeEach, describe, expect, it, vi } from 'vitest'
import { askAgent } from './agent'
import { ApiError, sendAuthorized } from './api'

// The shared client has its own tests; here it only matters what is sent through it.
vi.mock('./api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./api')>()),
    sendAuthorized: vi.fn(),
}))

const answer = { answer: 'Ja.', reportIds: [1, 2], generatedAt: '2026-12-16T08:00:00Z' }
const json = (body: unknown) => new Response(JSON.stringify(body))

beforeEach(() => {
    vi.mocked(sendAuthorized).mockReset()
})

describe('askAgent', () => {
    it('sends the question and returns the answer', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(json(answer))
        const { signal } = new AbortController()

        expect(await askAgent('Snöar det?', signal)).toEqual(answer)
        expect(sendAuthorized).toHaveBeenCalledExactlyOnceWith(
            '/agent/queries',
            expect.objectContaining({ method: 'POST', body: '{"question":"Snöar det?"}', signal }),
        )
    })

    it('passes a failure on', async () => {
        const failure = new ApiError(503)
        vi.mocked(sendAuthorized).mockRejectedValue(failure)
        await expect(askAgent('Snöar det?')).rejects.toBe(failure)
    })

    it.each([
        { name: 'without text', body: { ...answer, answer: null } },
        { name: 'with a report ID that is not one', body: { ...answer, reportIds: ['1'] } },
        { name: 'without a time', body: { ...answer, generatedAt: undefined } },
    ])('refuses an answer $name', async ({ body }) => {
        vi.mocked(sendAuthorized).mockResolvedValue(json(body))
        await expect(askAgent('Snöar det?')).rejects.toBeInstanceOf(ApiError)
    })
})
