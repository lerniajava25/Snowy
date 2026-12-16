import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken, setCurrentUser } from '../auth/session'
import { ApiError } from '../services/api'
import { deleteUser, getUser, updateUser } from '../services/users'
import type { UserResponse } from '../types/api'
import UserDetailPage, { type UserDetailLocationState } from './UserDetailPage'

// Only the mock API can delete users today; both cases are tested.
const server = vi.hoisted(() => ({ canDelete: true }))

vi.mock('../services/users', () => ({
    getUser: vi.fn(),
    updateUser: vi.fn(),
    deleteUser: vi.fn(),
    get userDeleteAvailable() {
        return server.canDelete
    },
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
    server.canDelete = true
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
        expect(alert).toHaveTextContent('Den sista aktiva administratören')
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

    it('stays on the page when it fails', async () => {
        vi.mocked(deleteUser).mockRejectedValue(new ApiError(503))
        const user = renderPage()
        await active()
        await user.click(removeButton())
        await user.click(screen.getByRole('button', { name: 'Ta bort' }))

        expect(await screen.findByRole('alert')).toHaveTextContent('Ändringen sparades inte')
        expect(screen.getByRole('heading', { name: 'Anna Berg' })).toBeInTheDocument()
        expect(removeButton()).toBeEnabled()
    })

    it('never asks a server that cannot remove users, and says what to do instead', async () => {
        server.canDelete = false
        const user = renderPage()
        await active()
        await user.click(removeButton())

        expect(screen.getByText('Funktionen är inte klar än. Inaktivera kontot i stället.')).toBeInTheDocument()
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(deleteUser).not.toHaveBeenCalled()
    })
})
