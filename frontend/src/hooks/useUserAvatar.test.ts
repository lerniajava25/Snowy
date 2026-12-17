import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, revokeObjectUrl } from '../services/api'
import { getUserAvatar } from '../services/users'
import type { UserResponse } from '../types/api'
import { useUserAvatar } from './useUserAvatar'

vi.mock('../services/users')
vi.mock('../services/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../services/api')>()),
    revokeObjectUrl: vi.fn(),
}))

const anna: UserResponse = {
    id: 5,
    organizationId: 1,
    email: 'anna@kommun.se',
    firstName: 'Anna',
    lastName: 'Berg',
    role: 'USER',
    enabled: true,
    createdAt: '2026-12-01T08:00:00Z',
    updatedAt: '2026-12-01T08:00:00Z',
    avatarUpdatedAt: '2026-12-16T08:00:00Z',
}

const show = (user: UserResponse) =>
    renderHook((current: UserResponse) => useUserAvatar(current), { initialProps: user })

beforeEach(() => {
    vi.mocked(revokeObjectUrl).mockReset()
    vi.mocked(getUserAvatar).mockReset()
})

describe('useUserAvatar', () => {
    it('replaces the picture when it changes, and frees each one exactly once', async () => {
        vi.mocked(getUserAvatar).mockResolvedValueOnce('blob:first').mockResolvedValueOnce('blob:second')
        const { result, rerender, unmount } = show(anna)
        await waitFor(() => expect(result.current.url).toBe('blob:first'))

        rerender({ ...anna, avatarUpdatedAt: '2026-12-17T08:00:00Z' })
        // Never the old picture as if it were the new one.
        expect(result.current.url).toBeNull()
        await waitFor(() => expect(result.current.url).toBe('blob:second'))
        expect(vi.mocked(revokeObjectUrl).mock.calls).toEqual([['blob:first']])

        unmount()
        expect(vi.mocked(revokeObjectUrl).mock.calls).toEqual([['blob:first'], ['blob:second']])
    })

    it('does not show a freed picture when coming back to the same user', async () => {
        vi.mocked(getUserAvatar).mockResolvedValueOnce('blob:first').mockReturnValueOnce(new Promise(() => {}))
        const { result, rerender } = show(anna)
        await waitFor(() => expect(result.current.url).toBe('blob:first'))

        rerender({ ...anna, id: 6, avatarUpdatedAt: null })
        rerender(anna)
        expect(result.current.url).toBeNull()
    })

    it('stops and frees a picture that arrives after the row is gone', async () => {
        let arrive: ((url: string) => void) | undefined
        vi.mocked(getUserAvatar).mockReturnValue(new Promise((resolve) => (arrive = resolve)))
        const { unmount } = show(anna)
        await waitFor(() => expect(getUserAvatar).toHaveBeenCalled())

        unmount()
        expect(vi.mocked(getUserAvatar).mock.calls[0][1]?.aborted).toBe(true)
        arrive?.('blob:late')
        await waitFor(() => expect(revokeObjectUrl).toHaveBeenCalledExactlyOnceWith('blob:late'))
    })

    it.each([
        { name: 'a server error', error: new ApiError(500) },
        { name: 'no connection', error: new TypeError('Failed to fetch') },
    ])('reports $name, and can try again', async ({ error }) => {
        let answer: ((url: string) => void) | undefined
        vi.mocked(getUserAvatar)
            .mockRejectedValueOnce(error)
            .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
        const { result } = show(anna)
        await waitFor(() => expect(result.current).toMatchObject({ url: null, failed: true, retrying: false }))

        act(() => result.current.retry())
        expect(result.current).toMatchObject({ failed: true, retrying: true })
        await waitFor(() => expect(getUserAvatar).toHaveBeenCalledTimes(2))
        answer?.('blob:anna')
        await waitFor(() => expect(result.current).toMatchObject({ url: 'blob:anna', failed: false, retrying: false }))
    })

    it('does not report a cancelled request', async () => {
        vi.mocked(getUserAvatar).mockImplementation(
            (_id, signal) => new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason))),
        )
        const { result, rerender } = show(anna)
        await waitFor(() => expect(getUserAvatar).toHaveBeenCalled())

        rerender({ ...anna, avatarUpdatedAt: null })
        rerender(anna)
        await waitFor(() => expect(getUserAvatar).toHaveBeenCalledTimes(2))
        expect(result.current.failed).toBe(false)
    })
})
