import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken, setCurrentUser } from '../auth/session'
import { ApiError } from '../services/api'
import { deleteUser, getUser, getUserAvatar, updateUser } from '../services/users'
import type { UserResponse } from '../types/api'
import UserDetailPage, { type UserDetailLocationState } from './UserDetailPage'

vi.mock('../services/users')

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
}

function ListStandIn() {
    const { state } = useLocation()
    return <p>Listan med användare {state?.notice}</p>
}

function renderPage(path = '/admin/anvandare/5', state: UserDetailLocationState = null) {
    const user = userEvent.setup()
    render(
        <MemoryRouter initialEntries={[{ pathname: path, state }]}>
            <Routes>
                <Route path="/admin/anvandare/:id" element={<UserDetailPage />} />
                <Route path="/admin/anvandare" element={<ListStandIn />} />
            </Routes>
        </MemoryRouter>,
    )
    return user
}

const active = () => screen.findByRole('switch', { name: 'Aktivt konto' })
const role = () => screen.getByRole('combobox', { name: 'Ändra behörighet' })

beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getUser).mockResolvedValue(anna)
    vi.mocked(updateUser).mockImplementation(async (_id, change) => ({ ...anna, ...change }))
    setAccessToken('test-token')
    setCurrentUser({
        id: 1,
        email: 'maja@kommun.se',
        firstName: 'Maja',
        lastName: 'Admin',
        role: 'ADMIN',
        organization: { id: 1, name: 'Piteå kommun' },
    })
})

describe('UserDetailPage loading', () => {
    it('shows the user', async () => {
        renderPage()

        expect(await screen.findByRole('heading', { name: 'Anna Berg' })).toBeInTheDocument()
        expect(screen.getByText('anna@kommun.se')).toBeInTheDocument()
        expect(await active()).toBeChecked()
        expect(role()).toHaveDisplayValue('Användare')
    })

    it('confirms an account that was just created', async () => {
        renderPage('/admin/anvandare/5', { notice: 'created' })

        expect(await screen.findByText('Kontot är skapat.')).toBeInTheDocument()
    })

    it('does not let admins change their own account', async () => {
        vi.mocked(getUser).mockResolvedValue({ ...anna, id: 1, role: 'ADMIN' })
        renderPage('/admin/anvandare/1')

        expect(await screen.findByText('Du kan inte ändra ditt eget konto här.')).toBeInTheDocument()
        expect(screen.queryByRole('switch')).not.toBeInTheDocument()
        expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Ta bort användare' })).not.toBeInTheDocument()
    })

    it('says when the user does not exist', async () => {
        vi.mocked(getUser).mockRejectedValue(new ApiError(404))
        const user = renderPage()

        expect(await screen.findByText('Användaren hittades inte.')).toBeInTheDocument()
        await user.click(screen.getByRole('link', { name: 'Till listan med användare' }))
        expect(screen.getByText(/Listan med användare/)).toBeInTheDocument()
    })

    it('asks the server nothing for an address without a valid ID', () => {
        renderPage('/admin/anvandare/abc')

        expect(screen.getByText('Användaren hittades inte.')).toBeInTheDocument()
        expect(getUser).not.toHaveBeenCalled()
    })

    it('can load again after a failure', async () => {
        vi.mocked(getUser).mockRejectedValueOnce(new ApiError(503))
        const user = renderPage()

        expect(await screen.findByRole('alert')).toHaveTextContent('Användaren kunde inte hämtas')
        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        expect(await screen.findByRole('heading', { name: 'Anna Berg' })).toBeInTheDocument()
    })
})

describe('UserDetailPage active account', () => {
    it('asks before it turns an account off', async () => {
        const user = renderPage()
        await user.click(await active())

        const dialog = screen.getByRole('dialog', { name: 'Inaktivera kontot?' })
        expect(updateUser).not.toHaveBeenCalled()
        await user.click(within(dialog).getByRole('button', { name: 'Inaktivera' }))

        await waitFor(async () => expect(await active()).not.toBeChecked())
        expect(updateUser).toHaveBeenCalledExactlyOnceWith(5, { enabled: false })
    })

    it('leaves it on when the admin changes their mind', async () => {
        const user = renderPage()
        await user.click(await active())
        await user.click(screen.getByRole('button', { name: 'Avbryt' }))

        expect(await active()).toBeChecked()
        expect(updateUser).not.toHaveBeenCalled()
    })

    it('turns an account on without asking', async () => {
        vi.mocked(getUser).mockResolvedValue({ ...anna, enabled: false })
        const user = renderPage()
        await user.click(await active())

        await waitFor(() => expect(updateUser).toHaveBeenCalledExactlyOnceWith(5, { enabled: true }))
        expect(await active()).toBeChecked()
    })

    it('goes back to on, and says why, when the last admin cannot be turned off', async () => {
        vi.mocked(updateUser).mockRejectedValue(new ApiError(409, { code: 'ACTIVE_ADMIN_REQUIRED' }))
        const user = renderPage()
        await user.click(await active())
        await user.click(screen.getByRole('button', { name: 'Inaktivera' }))

        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent('Ändringen sparades inte')
        expect(alert).toHaveTextContent('den sista aktiva administratören')
        expect(await active()).toBeChecked()
    })
})

describe('UserDetailPage role', () => {
    it('changes the role after a confirmation', async () => {
        const user = renderPage()
        await active()
        await user.selectOptions(role(), 'Agent')

        const dialog = screen.getByRole('dialog', { name: 'Ändra behörighet till Agent?' })
        expect(updateUser).not.toHaveBeenCalled()
        await user.click(within(dialog).getByRole('button', { name: 'Ändra' }))

        await waitFor(() => expect(updateUser).toHaveBeenCalledExactlyOnceWith(5, { role: 'AGENT' }))
        expect(role()).toHaveDisplayValue('Agent')
    })

    it('shows the old role again on Avbryt', async () => {
        const user = renderPage()
        await active()
        await user.selectOptions(role(), 'Administratör')
        await user.click(screen.getByRole('button', { name: 'Avbryt' }))

        expect(role()).toHaveDisplayValue('Användare')
        expect(updateUser).not.toHaveBeenCalled()
    })

    it.each([
        { name: 'the server fails', error: new ApiError(500) },
        { name: 'there is no connection', error: new TypeError('Failed to fetch') },
    ])('shows the old role again when $name', async ({ error }) => {
        vi.mocked(updateUser).mockRejectedValue(error)
        const user = renderPage()
        await active()
        await user.selectOptions(role(), 'Agent')
        await user.click(screen.getByRole('button', { name: 'Ändra' }))

        expect(await screen.findByRole('alert')).toHaveTextContent('Ändringen sparades inte')
        expect(role()).toHaveDisplayValue('Användare')
    })
})

describe('UserDetailPage removing', () => {
    const removeButton = () => screen.getByRole('button', { name: 'Ta bort användare' })

    it('asks first, then removes and goes to the list', async () => {
        vi.mocked(deleteUser).mockResolvedValue()
        const user = renderPage()
        await active()
        await user.click(removeButton())
        expect(deleteUser).not.toHaveBeenCalled()
        await user.click(screen.getByRole('button', { name: 'Ta bort' }))

        expect(await screen.findByText('Listan med användare deleted')).toBeInTheDocument()
        expect(deleteUser).toHaveBeenCalledExactlyOnceWith(5)
    })

    it('removes nothing when the admin changes their mind', async () => {
        const user = renderPage()
        await active()
        await user.click(removeButton())
        await user.click(screen.getByRole('button', { name: 'Avbryt' }))

        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(deleteUser).not.toHaveBeenCalled()
    })

    it.each([
        {
            name: 'it is the last admin',
            error: new ApiError(409, { code: 'ACTIVE_ADMIN_REQUIRED' }),
            text: 'Du kan inte ta bort, inaktivera eller nedgradera den sista aktiva administratören.',
        },
        {
            name: 'the user is already gone',
            error: new ApiError(404),
            text: 'Det du söker finns inte eller är inte tillgängligt.',
        },
        { name: 'the server is down', error: new ApiError(503), text: 'Tjänsten är tillfälligt otillgänglig.' },
        { name: 'there is no connection', error: new TypeError('Failed to fetch'), text: 'Det gick inte att ansluta.' },
    ])('stays on the page and says why when $name', async ({ error, text }) => {
        vi.mocked(deleteUser).mockRejectedValue(error)
        const user = renderPage()
        await active()
        await user.click(removeButton())
        await user.click(screen.getByRole('button', { name: 'Ta bort' }))

        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent('Ändringen sparades inte')
        expect(alert).toHaveTextContent(text)
        expect(screen.getByRole('heading', { name: 'Anna Berg' })).toBeInTheDocument()
        expect(removeButton()).toBeEnabled()
    })
})

describe('UserDetailPage picture', () => {
    const picture = () => document.querySelector('.identity img')
    const avatar = () => document.querySelector('.identity .avatar')
    const withPicture = { ...anna, avatarUpdatedAt: '2026-12-16T08:00:00Z' }

    it('shows it, and does not fetch it again when the user is changed', async () => {
        vi.mocked(getUser).mockResolvedValue(withPicture)
        vi.mocked(getUserAvatar).mockResolvedValue('blob:anna')
        vi.mocked(updateUser).mockResolvedValue({ ...withPicture, role: 'AGENT' })
        const user = renderPage()

        await waitFor(() => expect(picture()).toHaveAttribute('src', 'blob:anna'))
        await user.selectOptions(role(), 'Agent')
        await user.click(screen.getByRole('button', { name: 'Ändra' }))

        await waitFor(() => expect(updateUser).toHaveBeenCalled())
        await waitFor(() => expect(role()).toHaveDisplayValue('Agent'))
        expect(picture()).toHaveAttribute('src', 'blob:anna')
        expect(getUserAvatar).toHaveBeenCalledExactlyOnceWith(5, expect.any(AbortSignal))
    })

    it('shows the initials without asking when there is none', async () => {
        vi.mocked(getUser).mockResolvedValue({ ...anna, avatarUpdatedAt: null })
        renderPage()

        expect(await screen.findByRole('heading', { name: 'Anna Berg' })).toBeInTheDocument()
        expect(avatar()).toHaveTextContent('AB')
        expect(getUserAvatar).not.toHaveBeenCalled()
    })

    it('shows only the initials when the picture is gone', async () => {
        vi.mocked(getUser).mockResolvedValue(withPicture)
        vi.mocked(getUserAvatar).mockRejectedValue(new ApiError(404))
        renderPage()

        await waitFor(() => expect(getUserAvatar).toHaveBeenCalled())
        expect(avatar()).toHaveTextContent('AB')
        expect(picture()).toBeNull()
        expect(screen.queryByText(/kunde inte hämtas/)).not.toBeInTheDocument()
    })

    it('shows the initials when it cannot be fetched, and can try again', async () => {
        vi.mocked(getUser).mockResolvedValue(withPicture)
        vi.mocked(getUserAvatar).mockRejectedValueOnce(new ApiError(500)).mockResolvedValueOnce('blob:anna')
        const user = renderPage()

        expect(await screen.findByText('Profilbilden kunde inte hämtas.')).toBeInTheDocument()
        expect(avatar()).toHaveTextContent('AB')

        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        await waitFor(() => expect(picture()).toHaveAttribute('src', 'blob:anna'))
        expect(screen.queryByText(/kunde inte hämtas/)).not.toBeInTheDocument()
    })
})
