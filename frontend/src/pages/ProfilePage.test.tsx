import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, getAccessToken, getCurrentUser, setAccessToken, setCurrentUser } from '../auth/session'
import { ApiError, logout } from '../services/api'
import { getOwnAvatar, uploadOwnAvatar } from '../services/users'
import type { CurrentUserResponse } from '../types/api'
import { toSquareJpeg } from '../utils/image'
import ProfilePage, { type ProfileLocationState } from './ProfilePage'

vi.mock('../services/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../services/api')>()),
    logout: vi.fn(),
}))
vi.mock('../services/users', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../services/users')>()),
    getOwnAvatar: vi.fn(),
    uploadOwnAvatar: vi.fn(),
}))
// jsdom has no canvas to crop the picture with.
vi.mock('../utils/image', () => ({
    ACCEPTED_IMAGE_TYPES: ['image/jpeg', 'image/png', 'image/webp'],
    toSquareJpeg: vi.fn(),
}))

const picture = new File(['picture'], 'me.jpg', { type: 'image/jpeg' })

function signIn(overrides: Partial<CurrentUserResponse> = {}) {
    setAccessToken('test-token')
    setCurrentUser({
        id: 7,
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'Testsson',
        role: 'USER',
        organization: { id: 1, name: 'Piteå kommun' },
        // The server has profile pictures, and this user has none.
        avatarUpdatedAt: null,
        ...overrides,
    })
}

function renderPage(state: ProfileLocationState = null) {
    // applyAccept off: some file pickers let the user choose any file.
    const user = userEvent.setup({ applyAccept: false })
    render(
        <MemoryRouter initialEntries={[{ pathname: '/profil', state }]}>
            <ProfilePage />
        </MemoryRouter>,
    )
    return user
}

const fileInput = () => screen.getByLabelText('Välj profilbild')
const avatarDialog = () => screen.findByRole('dialog', { name: 'Ändra profilbild' })

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(toSquareJpeg).mockReset().mockImplementation(async (file) => file)
    vi.mocked(getOwnAvatar).mockReset().mockResolvedValue('blob:my-picture')
    vi.mocked(uploadOwnAvatar)
        .mockReset()
        .mockImplementation(async () => {
            setCurrentUser({ ...getCurrentUser()!, avatarUpdatedAt: '2026-12-16T08:00:00Z' })
        })
    signIn()
})

describe('ProfilePage', () => {
    it('shows who is signed in and the way to change the password', () => {
        renderPage()

        expect(screen.getByRole('heading', { name: 'Test Testsson' })).toBeInTheDocument()
        expect(screen.getByText('test@example.com')).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Byt lösenord' })).toHaveAttribute('href', '/profil/losenord')
    })

    it('confirms a changed password only when it was just changed', () => {
        renderPage({ passwordChanged: true })
        expect(screen.getByText('Lösenordet är ändrat.')).toBeInTheDocument()
    })

    it('has no confirmation otherwise', () => {
        renderPage()
        expect(screen.queryByText('Lösenordet är ändrat.')).not.toBeInTheDocument()
    })
})

describe('ProfilePage logging out', () => {
    it('does not claim logout when the server is unavailable', async () => {
        vi.mocked(logout).mockRejectedValueOnce(new ApiError(503))
        const user = renderPage()
        await user.click(screen.getByRole('button', { name: 'Logga ut' }))
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Logga ut' }))
        expect(await screen.findByText(/Utloggningen kunde inte bekräftas/)).toBeInTheDocument()
        expect(getAccessToken()).toBe('test-token')
    })

    it('asks first, then ends the session', async () => {
        vi.mocked(logout).mockImplementationOnce(async () => clearAccessToken())
        const user = renderPage()
        await user.click(screen.getByRole('button', { name: 'Logga ut' }))

        const dialog = screen.getByRole('dialog', { name: 'Vill du logga ut?' })
        expect(getAccessToken()).toBe('test-token')
        await user.click(within(dialog).getByRole('button', { name: 'Logga ut' }))

        expect(getAccessToken()).toBeNull()
        expect(getCurrentUser()).toBeNull()
    })

    it('stays signed in when the user changes their mind', async () => {
        const user = renderPage()
        const logout = screen.getByRole('button', { name: 'Logga ut' })
        await user.click(logout)
        await user.click(screen.getByRole('button', { name: 'Avbryt' }))

        expect(getAccessToken()).toBe('test-token')
        await waitFor(() => expect(logout).toHaveFocus())
    })
})

describe('ProfilePage picture', () => {
    it('cannot be changed when the server has no pictures, and never asks for one', () => {
        signIn({ avatarUpdatedAt: undefined })
        renderPage()

        expect(screen.getByText('Profilbild går inte att byta ännu')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Ändra profilbild' })).not.toBeInTheDocument()
        expect(getOwnAvatar).not.toHaveBeenCalled()
    })

    it('shows the chosen picture first, and saves it only on Spara', async () => {
        const user = renderPage()
        await user.upload(fileInput(), picture)

        const dialog = await avatarDialog()
        expect(within(dialog).getByRole('img', { name: 'Förhandsvisning av din nya profilbild' })).toBeInTheDocument()
        expect(uploadOwnAvatar).not.toHaveBeenCalled()

        await user.click(within(dialog).getByRole('button', { name: 'Spara' }))
        expect(await screen.findByText('Profilbilden är ändrad.')).toBeInTheDocument()
        expect(uploadOwnAvatar).toHaveBeenCalledExactlyOnceWith(picture)
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        // The new picture is fetched from the server.
        await waitFor(() => expect(getOwnAvatar).toHaveBeenCalled())
    })

    it('saves nothing on Avbryt', async () => {
        const user = renderPage()
        await user.upload(fileInput(), picture)
        await user.click(within(await avatarDialog()).getByRole('button', { name: 'Avbryt' }))

        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(uploadOwnAvatar).not.toHaveBeenCalled()
    })

    it('refuses a file that is not a picture', async () => {
        const user = renderPage()
        await user.upload(fileInput(), new File(['text'], 'note.pdf', { type: 'application/pdf' }))

        expect(await screen.findByRole('alert')).toHaveTextContent('Bildformatet stöds inte.')
        expect(toSquareJpeg).not.toHaveBeenCalled()
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('says when the picture cannot be read', async () => {
        vi.mocked(toSquareJpeg).mockRejectedValue(new Error('decode'))
        const user = renderPage()
        // The page focuses its title one frame after it opens; a person cannot pick a file before that.
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Profil' })).toHaveFocus())
        await user.upload(fileInput(), picture)

        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent('Bilden kunde inte läsas. Välj en annan bild.')
        expect(alert).toHaveFocus()
    })

    it.each([
        { name: 'the server fails', error: new ApiError(503), text: 'Tjänsten är tillfälligt otillgänglig.' },
        { name: 'the picture is too large', error: new ApiError(413), text: 'Bilden är för stor.' },
        { name: 'there is no connection', error: new TypeError('Failed to fetch'), text: 'Det gick inte att ansluta.' },
        { name: 'the server has no pictures', error: new ApiError(404), text: 'Profilbilder är inte tillgängliga just nu.' },
    ])('keeps the chosen picture when $name, so it can be saved again', async ({ error, text }) => {
        vi.mocked(uploadOwnAvatar).mockRejectedValueOnce(error)
        const user = renderPage()
        await user.upload(fileInput(), picture)
        const dialog = await avatarDialog()
        await user.click(within(dialog).getByRole('button', { name: 'Spara' }))

        expect(await within(dialog).findByRole('alert')).toHaveTextContent(text)
        expect(screen.queryByText('Profilbilden är ändrad.')).not.toBeInTheDocument()

        await user.click(within(dialog).getByRole('button', { name: 'Spara' }))
        expect(await screen.findByText('Profilbilden är ändrad.')).toBeInTheDocument()
    })

    it('can fetch the picture again after a failure', async () => {
        signIn({ avatarUpdatedAt: '2026-12-01T08:00:00Z' })
        vi.mocked(getOwnAvatar).mockRejectedValueOnce(new ApiError(503))
        const user = renderPage()

        expect(await screen.findByText(/Profilbilden kunde inte hämtas\./)).toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        await waitFor(() => expect(screen.queryByText(/Profilbilden kunde inte hämtas\./)).not.toBeInTheDocument())
        expect(getOwnAvatar).toHaveBeenCalledTimes(2)
    })
})
