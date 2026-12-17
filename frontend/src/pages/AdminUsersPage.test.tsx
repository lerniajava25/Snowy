import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUser, setAccessToken, setCurrentUser } from '../auth/session'
import { ApiError } from '../services/api'
import { getOwnAvatar, getUserAvatar, listAllUsers } from '../services/users'
import type { Id, UserResponse } from '../types/api'
import AdminUsersPage, { type AdminUsersLocationState } from './AdminUsersPage'

vi.mock('../services/users')

const MY_ID = 1

function account(id: Id, firstName: string, lastName: string, overrides: Partial<UserResponse> = {}): UserResponse {
    return {
        id,
        organizationId: 1,
        email: `user${id}@kommun.se`,
        firstName,
        lastName,
        role: 'USER',
        enabled: true,
        createdAt: '2026-12-01T08:00:00Z',
        updatedAt: '2026-12-01T08:00:00Z',
        ...overrides,
    }
}

const me = account(MY_ID, 'Maja', 'Admin', { role: 'ADMIN' })

function renderPage(state: AdminUsersLocationState = null) {
    const user = userEvent.setup()
    render(
        <MemoryRouter initialEntries={[{ pathname: '/admin/anvandare', state }]}>
            <AdminUsersPage />
        </MemoryRouter>,
    )
    return user
}

beforeEach(() => {
    vi.resetAllMocks()
    setAccessToken('test-token')
    setCurrentUser({
        id: MY_ID,
        email: 'maja@kommun.se',
        firstName: 'Maja',
        lastName: 'Admin',
        role: 'ADMIN',
        organization: { id: 1, name: 'Piteå kommun' },
    })
})

describe('AdminUsersPage', () => {
    it('lists the users by first letter in Swedish order', async () => {
        vi.mocked(listAllUsers).mockResolvedValue([
            account(2, 'Östen', 'Ek'),
            account(3, 'anna', 'Berg'),
            account(4, 'Åsa', 'Lind'),
            account(5, 'Anna', 'Alm'),
            me,
        ])
        renderPage()

        const groupA = await screen.findByRole('region', { name: 'A' })
        expect(within(groupA).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
            '/admin/anvandare/5',
            '/admin/anvandare/3',
        ])
        expect(screen.getAllByRole('region').map((group) => within(group).getByRole('heading').textContent)).toEqual([
            'A',
            'Å',
            'Ö',
        ])
    })

    it('shows role and inactive accounts', async () => {
        vi.mocked(listAllUsers).mockResolvedValue([
            account(2, 'Anna', 'Berg', { role: 'AGENT' }),
            account(3, 'Bo', 'Ek', { enabled: false }),
        ])
        renderPage()

        const anna = await screen.findByRole('link', { name: /Anna Berg/ })
        expect(anna).toHaveTextContent('Agent')
        expect(anna).not.toHaveTextContent('Inaktiv')
        expect(screen.getByRole('link', { name: /Bo Ek/ })).toHaveTextContent('Inaktiv')
    })

    it('explains what to do when the admin is alone', async () => {
        vi.mocked(listAllUsers).mockResolvedValue([me])
        renderPage()

        expect(await screen.findByText('Inga användare än')).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Lägg till användare' })).toHaveAttribute('href', '/admin/anvandare/ny')
    })

    it('confirms a user that was just removed', async () => {
        vi.mocked(listAllUsers).mockResolvedValue([me])
        renderPage({ notice: 'deleted' })

        expect(screen.getByText('Användaren är borttagen.')).toBeInTheDocument()
        expect(await screen.findByText('Inga användare än')).toBeInTheDocument()
    })

    it('says that the users are loading', () => {
        vi.mocked(listAllUsers).mockReturnValue(new Promise(() => {}))
        renderPage()

        expect(screen.getByRole('status')).toHaveTextContent('Hämtar användare…')
        expect(screen.queryByText('Inga användare än')).not.toBeInTheDocument()
    })

    it.each([
        { name: 'the server fails', error: new ApiError(500), text: 'Något gick fel på servern.' },
        { name: 'there is no connection', error: new TypeError('Failed to fetch'), text: 'Det gick inte att ansluta.' },
    ])('can load again when $name, and does not claim that there are no users', async ({ error, text }) => {
        vi.mocked(listAllUsers).mockRejectedValueOnce(error).mockResolvedValueOnce([account(2, 'Anna', 'Berg')])
        const user = renderPage()

        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent('Användarna kunde inte hämtas')
        expect(alert).toHaveTextContent(text)
        expect(screen.queryByText('Inga användare än')).not.toBeInTheDocument()

        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        expect(await screen.findByRole('link', { name: /Anna Berg/ })).toBeInTheDocument()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
})

describe('AdminUsersPage pictures', () => {
    const CHANGED_AT = '2026-12-16T08:00:00Z'
    const withPicture = account(2, 'Anna', 'Berg', { avatarUpdatedAt: CHANGED_AT })
    const row = (name: RegExp) => screen.findByRole('link', { name })
    const myPicture = () => document.querySelector('.identity img')

    // Rows load their picture when they come near the screen; here that happens when the test says so.
    let showRows: () => Promise<void>

    beforeEach(() => {
        const callbacks: (() => void)[] = []
        showRows = async () => {
            // A row can be found just before it starts watching the screen.
            await waitFor(() => expect(callbacks).toHaveLength(document.querySelectorAll('.user-row').length))
            act(() => callbacks.forEach((callback) => callback()))
        }
        vi.stubGlobal(
            'IntersectionObserver',
            class {
                constructor(callback: IntersectionObserverCallback) {
                    callbacks.push(() =>
                        callback([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver),
                    )
                }
                observe() {}
                disconnect() {}
            },
        )
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('shows the picture of the signed-in admin', async () => {
        setCurrentUser({ ...getCurrentUser()!, avatarUpdatedAt: CHANGED_AT })
        vi.mocked(getOwnAvatar).mockResolvedValue('blob:my-picture')
        vi.mocked(listAllUsers).mockResolvedValue([me])
        renderPage()

        await waitFor(() => expect(myPicture()).toHaveAttribute('src', 'blob:my-picture'))
    })

    it('does not ask for the admin\'s picture when there is none', async () => {
        setCurrentUser({ ...getCurrentUser()!, avatarUpdatedAt: null })
        vi.mocked(listAllUsers).mockResolvedValue([me])
        renderPage()

        expect(await screen.findByText('Inga användare än')).toBeInTheDocument()
        expect(getOwnAvatar).not.toHaveBeenCalled()
        expect(myPicture()).toBeNull()
    })

    it('shows the picture of a user once the row is near the screen', async () => {
        vi.mocked(getUserAvatar).mockResolvedValue('blob:anna')
        vi.mocked(listAllUsers).mockResolvedValue([withPicture])
        renderPage()

        const anna = await row(/Anna Berg/)
        expect(getUserAvatar).not.toHaveBeenCalled()

        await showRows()
        await waitFor(() => expect(anna.querySelector('img')).toHaveAttribute('src', 'blob:anna'))
        expect(getUserAvatar).toHaveBeenCalledExactlyOnceWith(2, expect.any(AbortSignal))
    })

    it('never asks for a picture that does not exist', async () => {
        vi.mocked(listAllUsers).mockResolvedValue([
            account(2, 'Anna', 'Berg', { avatarUpdatedAt: null }),
            // An older backend does not send the field.
            account(3, 'Bo', 'Ek'),
        ])
        renderPage()

        expect(await row(/Anna Berg/)).toHaveTextContent('AB')
        await showRows()
        expect(await row(/Bo Ek/)).toHaveTextContent('BE')
        expect(getUserAvatar).not.toHaveBeenCalled()
    })

    it('shows the initials when a picture cannot be fetched, and still loads the others', async () => {
        vi.mocked(getUserAvatar).mockImplementation(async (id) => {
            if (id === 2) throw new ApiError(500)
            return 'blob:bo'
        })
        vi.mocked(listAllUsers).mockResolvedValue([
            withPicture,
            account(3, 'Bo', 'Ek', { avatarUpdatedAt: CHANGED_AT }),
        ])
        renderPage()

        const anna = await row(/Anna Berg/)
        await showRows()
        const bo = await row(/Bo Ek/)
        await waitFor(() => expect(bo.querySelector('img')).toHaveAttribute('src', 'blob:bo'))
        expect(anna).toHaveTextContent('AB')
        expect(anna.querySelector('img')).toBeNull()
        expect(await screen.findByText('En eller flera profilbilder kunde inte hämtas.')).toBeInTheDocument()
    })

    it('fetches only the failed pictures again', async () => {
        vi.mocked(getUserAvatar).mockImplementation(async (id) => {
            if (id === 2) throw new ApiError(500)
            return 'blob:bo'
        })
        vi.mocked(listAllUsers).mockResolvedValue([
            withPicture,
            account(3, 'Bo', 'Ek', { avatarUpdatedAt: CHANGED_AT }),
        ])
        const user = renderPage()
        const anna = await row(/Anna Berg/)
        await showRows()
        const retry = await screen.findByRole('button', { name: 'Försök igen' })

        vi.mocked(getUserAvatar).mockClear()
        vi.mocked(getUserAvatar).mockResolvedValue('blob:anna')
        await user.click(retry)
        await waitFor(() => expect(anna.querySelector('img')).toHaveAttribute('src', 'blob:anna'))
        expect(getUserAvatar).toHaveBeenCalledExactlyOnceWith(2, expect.any(AbortSignal))
        await waitFor(() => expect(screen.queryByText(/kunde inte hämtas/)).not.toBeInTheDocument())
    })

    it("can fetch the admin's own picture again, with the list still there", async () => {
        setCurrentUser({ ...getCurrentUser()!, avatarUpdatedAt: CHANGED_AT })
        vi.mocked(getOwnAvatar).mockRejectedValueOnce(new ApiError(503)).mockResolvedValueOnce('blob:my-picture')
        vi.mocked(listAllUsers).mockResolvedValue([account(3, 'Bo', 'Ek')])
        const user = renderPage()

        expect(await screen.findByText('Profilbilden kunde inte hämtas.')).toBeInTheDocument()
        expect(await row(/Bo Ek/)).toBeInTheDocument()

        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        await waitFor(() => expect(myPicture()).toHaveAttribute('src', 'blob:my-picture'))
        expect(screen.queryByText(/kunde inte hämtas/)).not.toBeInTheDocument()
    })
})
