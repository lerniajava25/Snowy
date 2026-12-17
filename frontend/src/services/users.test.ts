import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, getCurrentUser, setAccessToken } from '../auth/session'
import type { CurrentUserResponse, Id, UserResponse } from '../types/api'
import { ApiError, sendAuthorized } from './api'
import {
    changeOwnPassword,
    createUser,
    deleteUser,
    fetchCurrentUser,
    getOwnAvatar,
    getUser,
    getUserAvatar,
    isAvatarSupported,
    listAllUsers,
    updateUser,
    uploadOwnAvatar,
} from './users'

// The shared client has its own tests; here it only matters what is sent through it.
vi.mock('./api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./api')>()),
    sendAuthorized: vi.fn(),
}))

const me: CurrentUserResponse = {
    id: 7,
    email: 'test@example.com',
    firstName: 'Test',
    lastName: 'Testsson',
    role: 'USER',
    organization: { id: 1, name: 'Piteå kommun' },
}

function account(id: Id): UserResponse {
    return {
        id,
        organizationId: 1,
        email: `user${id}@kommun.se`,
        firstName: 'Anna',
        lastName: 'Berg',
        role: 'USER',
        enabled: true,
        createdAt: '2026-12-01T08:00:00Z',
        updatedAt: '2026-12-01T08:00:00Z',
    }
}

const picture = new File(['picture'], 'me.jpg', { type: 'image/jpeg' })
const json = (body: unknown) => new Response(JSON.stringify(body))
const page = (items: unknown[], number = 0, totalPages = 1) =>
    json({ items, page: number, size: 100, totalElements: items.length, totalPages })
const sent = () => vi.mocked(sendAuthorized).mock.calls[0]
const sentJson = () => JSON.parse(sent()[1]!.body as string)

beforeEach(() => {
    vi.mocked(sendAuthorized).mockReset()
})

describe('own account', () => {
    it('reads who is signed in', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(json(me))
        expect(await fetchCurrentUser()).toEqual(me)
        expect(sent()[0]).toBe('/users/me')
    })

    it('changes the password, exactly as typed', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(new Response(null, { status: 204 }))
        await changeOwnPassword({ currentPassword: ' old ', newPassword: ' new ' })
        expect(sent()).toEqual(['/users/me/password', expect.objectContaining({ method: 'PUT' })])
        expect(sentJson()).toEqual({ currentPassword: ' old ', newPassword: ' new ' })
    })

    it('has pictures only on a server that says so', () => {
        expect(isAvatarSupported(me)).toBe(false)
        expect(isAvatarSupported({ ...me, avatarUpdatedAt: null })).toBe(true)
    })

    it('saves a picture and updates the signed-in user', async () => {
        setAccessToken('test-token')
        const updated = { ...me, avatarUpdatedAt: '2026-12-16T08:00:00Z' }
        vi.mocked(sendAuthorized).mockResolvedValue(json(updated))
        await uploadOwnAvatar(picture)

        expect((sent()[1]!.body as FormData).get('image')).toMatchObject({ name: 'me.jpg' })
        expect(getCurrentUser()).toEqual(updated)
    })

    it('makes a local address of the picture', async () => {
        setAccessToken('test-token')
        vi.mocked(sendAuthorized).mockResolvedValue(new Response('picture'))
        expect(await getOwnAvatar()).toBe('blob:test-photo')
    })
})

describe('managing users', () => {
    it('loads every page, without repeating a user', async () => {
        vi.mocked(sendAuthorized)
            .mockResolvedValueOnce(page([account(1), account(2)], 0, 2))
            .mockResolvedValueOnce(page([account(2), account(3)], 1, 2))
        expect((await listAllUsers()).map(({ id }) => id)).toEqual([1, 2, 3])
    })

    it('finds one user', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(json(account(5)))
        expect(await getUser(5)).toEqual(account(5))
        expect(sent()[0]).toBe('/users/5')
    })

    it('makes a local address of another user\'s picture', async () => {
        setAccessToken('test-token')
        vi.mocked(sendAuthorized).mockResolvedValue(new Response('picture'))
        expect(await getUserAvatar(5)).toBe('blob:test-photo')
        expect(sent()).toEqual(['/users/5/avatar', expect.objectContaining({ cache: 'no-store' })])
    })

    it('creates a user', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(json(account(5)))
        const body = {
            firstName: 'Anna',
            lastName: 'Berg',
            email: 'user5@kommun.se',
            role: 'USER',
            password: ' x ',
            enabled: true,
        } as const
        expect(await createUser(body)).toEqual(account(5))
        expect(sent()).toEqual(['/users', expect.objectContaining({ method: 'POST' })])
        expect(sentJson()).toEqual(body)
    })

    it('sends only what is changed', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(json(account(5)))
        await updateUser(5, { enabled: false })
        expect(sent()).toEqual(['/users/5', expect.objectContaining({ method: 'PATCH' })])
        expect(sentJson()).toEqual({ enabled: false })
    })
})

describe('deleting a user', () => {
    it('asks the server, which answers without a body', async () => {
        vi.mocked(sendAuthorized).mockResolvedValue(new Response(null, { status: 204 }))
        await expect(deleteUser(5)).resolves.toBeUndefined()
        expect(sendAuthorized).toHaveBeenCalledExactlyOnceWith('/users/5', { method: 'DELETE' })
    })
})

describe('users errors', () => {
    it('passes on that a user does not exist', async () => {
        const missing = new ApiError(404, { code: 'RESOURCE_NOT_FOUND' })
        vi.mocked(sendAuthorized).mockRejectedValue(missing)
        await expect(getUser(5)).rejects.toBe(missing)
    })

    it('passes a refused removal on', async () => {
        const refused = new ApiError(409, { code: 'ACTIVE_ADMIN_REQUIRED' })
        vi.mocked(sendAuthorized).mockRejectedValue(refused)
        await expect(deleteUser(5)).rejects.toBe(refused)
    })

    it('passes a refused change on', async () => {
        const refused = new ApiError(409, { code: 'ACTIVE_ADMIN_REQUIRED' })
        vi.mocked(sendAuthorized).mockRejectedValue(refused)
        await expect(updateUser(5, { enabled: false })).rejects.toBe(refused)
    })

    it.each([
        { name: 'a role the app does not know', body: { ...me, role: 'OWNER' } },
        { name: 'no organization', body: { ...me, organization: null } },
        { name: 'no ID', body: { ...me, id: 0 } },
    ])('refuses a signed-in user with $name', async ({ body }) => {
        vi.mocked(sendAuthorized).mockResolvedValue(json(body))
        await expect(fetchCurrentUser()).rejects.toBeInstanceOf(ApiError)
    })

    it('does not sign the user in again when the picture is saved after logout', async () => {
        setAccessToken('test-token')
        vi.mocked(sendAuthorized).mockImplementation(async () => {
            clearAccessToken()
            return json(me)
        })
        await uploadOwnAvatar(picture)
        expect(getCurrentUser()).toBeNull()
    })
})
