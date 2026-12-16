import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../services/api'
import { createUser } from '../services/users'
import type { UserResponse } from '../types/api'
import AddUserPage from './AddUserPage'

vi.mock('../services/users')

const created: UserResponse = {
    id: 30,
    organizationId: 1,
    email: 'anna@kommun.se',
    firstName: 'Anna',
    lastName: 'Berg',
    role: 'AGENT',
    enabled: true,
    createdAt: '2026-12-16T08:00:00Z',
    updatedAt: '2026-12-16T08:00:00Z',
}

function DetailStandIn() {
    const { pathname, state } = useLocation()
    return (
        <p>
            {pathname} {state?.notice}
        </p>
    )
}

async function renderPage() {
    const user = userEvent.setup()
    render(
        <MemoryRouter initialEntries={['/admin/anvandare/ny']}>
            <Routes>
                <Route path="/admin/anvandare/ny" element={<AddUserPage />} />
                <Route path="/admin/anvandare/:id" element={<DetailStandIn />} />
                <Route path="/admin/anvandare" element={<p>Listan med användare</p>} />
            </Routes>
        </MemoryRouter>,
    )
    // Opening moves focus to the title a frame later; typing before that would lose it.
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Lägg till användare' })).toHaveFocus())
    return user
}

const field = (name: string) => screen.getByLabelText(name)
const submit = () => screen.getByRole('button', { name: 'Skapa konto' })

async function fillIn(user: ReturnType<typeof userEvent.setup>, values: Partial<Record<string, string>> = {}) {
    const all = {
        Förnamn: ' Anna ',
        Efternamn: 'Berg',
        'E-post': 'anna@kommun.se',
        Lösenord: ' hemligt ',
        'Upprepa lösenord': ' hemligt ',
        ...values,
    }
    for (const [name, text] of Object.entries(all)) if (text) await user.type(field(name), text)
}

beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(createUser).mockResolvedValue(created)
})

describe('AddUserPage', () => {
    it('creates the account and shows the new user', async () => {
        const user = await renderPage()
        await fillIn(user)
        await user.selectOptions(field('Roll'), 'Agent')
        await user.click(submit())

        expect(await screen.findByText('/admin/anvandare/30 created')).toBeInTheDocument()
        // Names are trimmed, the password never is.
        expect(createUser).toHaveBeenCalledExactlyOnceWith({
            firstName: 'Anna',
            lastName: 'Berg',
            email: 'anna@kommun.se',
            role: 'AGENT',
            password: ' hemligt ',
            enabled: true,
        })
    })

    it('gives the lowest role unless another is chosen', async () => {
        const user = await renderPage()
        await fillIn(user)
        await user.click(submit())

        await screen.findByText('/admin/anvandare/30 created')
        expect(createUser).toHaveBeenCalledWith(expect.objectContaining({ role: 'USER' }))
    })

    it('creates only one account for a double tap', async () => {
        vi.mocked(createUser).mockReturnValue(new Promise(() => {}))
        const user = await renderPage()
        await fillIn(user)
        await user.dblClick(submit())

        expect(createUser).toHaveBeenCalledOnce()
        expect(screen.getByRole('button', { name: /Skapar konto…/ })).toBeDisabled()
    })
})

describe('AddUserPage validation', () => {
    it('asks for every empty field and moves focus to the first', async () => {
        const user = await renderPage()
        await user.click(submit())

        expect(field('Förnamn')).toHaveAccessibleDescription('Ange förnamn.')
        expect(field('Efternamn')).toHaveAccessibleDescription('Ange efternamn.')
        expect(field('E-post')).toHaveAccessibleDescription('Ange en e-postadress.')
        expect(field('Lösenord')).toHaveAccessibleDescription('Ange ett lösenord.')
        expect(field('Upprepa lösenord')).toHaveAccessibleDescription(/Upprepa lösenordet\./)
        expect(field('Förnamn')).toHaveFocus()
        expect(createUser).not.toHaveBeenCalled()
    })

    it.each([
        { name: 'an address without a domain', values: { 'E-post': 'anna@kommun' }, at: 'E-post', text: /giltig e-postadress/ },
        { name: 'a name of only spaces', values: { Förnamn: '   ' }, at: 'Förnamn', text: /Ange förnamn/ },
        { name: 'passwords that differ', values: { 'Upprepa lösenord': 'annat' }, at: 'Upprepa lösenord', text: /matchar inte/ },
        {
            name: 'a password with seven characters',
            values: { Lösenord: 'abcdefg', 'Upprepa lösenord': 'abcdefg' },
            at: 'Lösenord',
            text: /Lösenordet måste innehålla minst 8 tecken\./,
        },
        {
            name: 'a password that is too long',
            values: { Lösenord: 'a'.repeat(73), 'Upprepa lösenord': 'a'.repeat(73) },
            at: 'Lösenord',
            text: /för långt/,
        },
        { name: 'a name that is too long', values: { Efternamn: 'b'.repeat(101) }, at: 'Efternamn', text: /högst 100 tecken/ },
    ])('stops $name', async ({ values, at, text }) => {
        const user = await renderPage()
        await fillIn(user, values)
        await user.click(submit())

        expect(field(at)).toHaveAccessibleDescription(text)
        expect(field(at)).toHaveFocus()
        expect(createUser).not.toHaveBeenCalled()
    })
})

describe('AddUserPage server errors', () => {
    it('keeps the form when the address is taken, so it can be corrected', async () => {
        vi.mocked(createUser).mockRejectedValueOnce(new ApiError(409, { code: 'EMAIL_UNAVAILABLE' }))
        const user = await renderPage()
        await fillIn(user)
        await user.click(submit())

        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent('E-postadressen kan inte användas. Prova en annan.')
        expect(alert).toHaveFocus()
        expect(field('E-post')).toHaveValue('anna@kommun.se')
        expect(field('Lösenord')).toHaveValue(' hemligt ')

        await user.click(submit())
        expect(await screen.findByText('/admin/anvandare/30 created')).toBeInTheDocument()
    })

    it('shows which field the server refused, without the raw text', async () => {
        vi.mocked(createUser).mockRejectedValue(
            new ApiError(400, { code: 'VALIDATION_FAILED', fieldErrors: [{ field: 'email', code: 'INVALID', message: 'must be well-formed' }] }),
        )
        const user = await renderPage()
        await fillIn(user)
        await user.click(submit())

        expect(await screen.findByRole('alert')).toHaveTextContent('Användaren kunde inte läggas till')
        expect(field('E-post')).toHaveAccessibleDescription('Ange en giltig e-postadress.')
        expect(screen.queryByText(/well-formed/)).not.toBeInTheDocument()
    })

    it('warns that the account may exist when the answer is lost, and does not send again by itself', async () => {
        vi.mocked(createUser).mockRejectedValue(new TypeError('Failed to fetch'))
        const user = await renderPage()
        await fillIn(user)
        await user.click(submit())

        expect(await screen.findByRole('alert')).toHaveTextContent('Kontot kan ha skapats.')
        expect(screen.queryByRole('button', { name: 'Försök igen' })).not.toBeInTheDocument()
        expect(createUser).toHaveBeenCalledOnce()
    })
})
