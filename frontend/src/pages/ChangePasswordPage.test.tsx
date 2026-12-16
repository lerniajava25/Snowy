import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../services/api'
import { changeOwnPassword } from '../services/users'
import ChangePasswordPage from './ChangePasswordPage'

vi.mock('../services/users')

const OLD = ' gammalt lösen '
const NEW = ' nytt lösen '

function ProfileStandIn() {
    const { state } = useLocation()
    return <p>Profilsidan {state?.passwordChanged ? 'med bekräftelse' : 'utan bekräftelse'}</p>
}

async function renderPage() {
    const user = userEvent.setup()
    render(
        <MemoryRouter initialEntries={['/profil/losenord']}>
            <Routes>
                <Route path="/profil/losenord" element={<ChangePasswordPage />} />
                <Route path="/profil" element={<ProfileStandIn />} />
            </Routes>
        </MemoryRouter>,
    )
    // Opening moves focus to the title a frame later; typing before that would lose it.
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Byt lösenord' })).toHaveFocus())
    return user
}

const current = () => screen.getByLabelText('Nuvarande lösenord')
const next = () => screen.getByLabelText('Nytt lösenord')
const repeat = () => screen.getByLabelText('Upprepa nytt lösenord')
const submit = () => screen.getByRole('button', { name: 'Fortsätt' })

async function fillIn(user: ReturnType<typeof userEvent.setup>, values: { old?: string; new?: string; repeat?: string } = {}) {
    await user.type(current(), values.old ?? OLD)
    await user.type(next(), values.new ?? NEW)
    await user.type(repeat(), values.repeat ?? values.new ?? NEW)
}

beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(changeOwnPassword).mockResolvedValue()
})

describe('ChangePasswordPage', () => {
    it('changes the password exactly as typed and confirms it on the profile', async () => {
        const user = await renderPage()
        await fillIn(user)
        await user.click(submit())

        expect(await screen.findByText('Profilsidan med bekräftelse')).toBeInTheDocument()
        expect(changeOwnPassword).toHaveBeenCalledExactlyOnceWith({ currentPassword: OLD, newPassword: NEW })
    })

    it('sends only once for a double tap', async () => {
        let finish = () => {}
        vi.mocked(changeOwnPassword).mockReturnValue(new Promise((resolve) => (finish = resolve)))
        const user = await renderPage()
        await fillIn(user)

        await user.dblClick(submit())
        expect(screen.getByRole('button', { name: /Sparar…/ })).toBeDisabled()
        expect(changeOwnPassword).toHaveBeenCalledOnce()

        finish()
        expect(await screen.findByText('Profilsidan med bekräftelse')).toBeInTheDocument()
    })

    it('goes back without changing anything', async () => {
        const user = await renderPage()
        await user.click(screen.getAllByRole('button', { name: 'Tillbaka' }).at(-1)!)

        expect(await screen.findByText('Profilsidan utan bekräftelse')).toBeInTheDocument()
        expect(changeOwnPassword).not.toHaveBeenCalled()
    })
})

describe('ChangePasswordPage validation', () => {
    it('asks for every empty field and moves focus to the first', async () => {
        const user = await renderPage()
        await user.click(submit())

        expect(current()).toHaveAccessibleDescription('Ange ditt nuvarande lösenord.')
        expect(next()).toHaveAccessibleDescription('Ange ett nytt lösenord.')
        expect(repeat()).toHaveAccessibleDescription('Upprepa det nya lösenordet.')
        expect(current()).toHaveFocus()
        expect(changeOwnPassword).not.toHaveBeenCalled()
    })

    it('stops two passwords that differ', async () => {
        const user = await renderPage()
        await fillIn(user, { new: 'lösenord', repeat: 'lösenord ' })
        await user.click(submit())

        expect(repeat()).toHaveAccessibleDescription('Lösenorden matchar inte.')
        expect(repeat()).toHaveFocus()
        expect(changeOwnPassword).not.toHaveBeenCalled()
    })

    it('stops a new password with seven code points', async () => {
        const user = await renderPage()
        await fillIn(user, { new: 'abcdef😀' })
        await user.click(submit())

        expect(next()).toHaveAccessibleDescription('Lösenordet måste innehålla minst 8 tecken.')
        expect(next()).toHaveFocus()
        expect(changeOwnPassword).not.toHaveBeenCalled()
    })

    it('accepts eight code points when changing a shorter existing password', async () => {
        const user = await renderPage()
        await fillIn(user, { old: 'root', new: 'abcdefgh' })
        await user.click(submit())

        expect(await screen.findByText('Profilsidan med bekräftelse')).toBeInTheDocument()
        expect(changeOwnPassword).toHaveBeenCalledExactlyOnceWith({ currentPassword: 'root', newPassword: 'abcdefgh' })
    })

    it('stops a password that is too long', async () => {
        const user = await renderPage()
        await fillIn(user, { new: 'å'.repeat(37) })
        await user.click(submit())

        expect(next()).toHaveAccessibleDescription('Lösenordet är för långt.')
        expect(changeOwnPassword).not.toHaveBeenCalled()
    })
})

describe('ChangePasswordPage server errors', () => {
    it('shows a wrong current password next to its field and keeps what was typed', async () => {
        vi.mocked(changeOwnPassword).mockRejectedValue(new ApiError(400, { code: 'CURRENT_PASSWORD_INVALID' }))
        const user = await renderPage()
        await fillIn(user)
        await user.click(submit())

        await waitFor(() => expect(current()).toHaveAccessibleDescription('Det nuvarande lösenordet är felaktigt.'))
        expect(current()).toHaveFocus()
        expect(next()).toHaveValue(NEW)
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('shows a refused new password next to its field, without the raw text', async () => {
        vi.mocked(changeOwnPassword).mockRejectedValue(
            new ApiError(400, {
                code: 'VALIDATION_FAILED',
                fieldErrors: [{ field: 'newPassword', code: 'INVALID', message: 'must not be blank' }],
            }),
        )
        const user = await renderPage()
        await fillIn(user)
        await user.click(submit())

        await waitFor(() => expect(next()).toHaveAccessibleDescription(/kan inte användas/))
        expect(screen.queryByText(/must not be blank/)).not.toBeInTheDocument()
    })

    it.each([
        { name: 'the server fails', error: new ApiError(503) },
        { name: 'there is no connection', error: new TypeError('Failed to fetch') },
    ])('can try again when $name', async ({ error }) => {
        vi.mocked(changeOwnPassword).mockRejectedValueOnce(error)
        const user = await renderPage()
        await fillIn(user)
        await user.click(submit())

        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent('Lösenordet kunde inte ändras')
        expect(alert).toHaveFocus()

        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        expect(await screen.findByText('Profilsidan med bekräftelse')).toBeInTheDocument()
        expect(changeOwnPassword).toHaveBeenCalledTimes(2)
    })

    it('offers no retry when a new try cannot help', async () => {
        vi.mocked(changeOwnPassword).mockRejectedValue(new ApiError(403))
        const user = await renderPage()
        await fillIn(user)
        await user.click(submit())

        expect(await screen.findByRole('alert')).toHaveTextContent('Du har inte behörighet')
        expect(screen.queryByRole('button', { name: 'Försök igen' })).not.toBeInTheDocument()
    })
})
