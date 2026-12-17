import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, getAccessToken, getCurrentUser, setAccessToken } from '../auth/session'
import { ApiError, login, logout } from '../services/api'
import { fetchCurrentUser } from '../services/users'
import type { CurrentUserResponse } from '../types/api'
import LoginPage from './LoginPage'

// Only the call itself: the page and its messages use the real ApiError.
vi.mock('../services/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../services/api')>()),
    login: vi.fn(),
    logout: vi.fn(),
}))
vi.mock('../services/users')

const me: CurrentUserResponse = {
    id: 7,
    email: 'test@example.com',
    firstName: 'Test',
    lastName: 'Testsson',
    role: 'USER',
    organization: { id: 1, name: 'Piteå kommun' },
}

// Stands in for every other page.
function PageStandIn() {
    const { pathname, search } = useLocation()
    return <p>Sida: {pathname + search}</p>
}

// from: the page RequireAuth sent the user away from, if any.
function renderLogin(from?: { pathname: string; search?: string }) {
    const user = userEvent.setup()
    render(
        <MemoryRouter initialEntries={[{ pathname: '/logga-in', state: from ? { from } : null }]}>
            <Routes>
                <Route path="/logga-in" element={<LoginPage />} />
                <Route path="*" element={<PageStandIn />} />
            </Routes>
        </MemoryRouter>,
    )
    return user
}

type User = ReturnType<typeof userEvent.setup>

const emailField = () => screen.getByLabelText('E-post')
const passwordField = () => screen.getByLabelText('Lösenord')
const submit = (user: User) => user.click(screen.getByRole('button', { name: 'Logga in' }))

async function signIn(user: User) {
    await user.type(emailField(), 'test@example.com')
    await user.type(passwordField(), 'hemligt')
    await submit(user)
}

beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(login).mockImplementation(async () => {
        setAccessToken('new-token')
        return {
            sessionId: '550e8400-e29b-41d4-a716-446655440000',
            accessToken: 'new-token',
            tokenType: 'Bearer',
            expiresAt: '2026-12-15T20:00:00Z',
            sessionExpiresAt: '2026-12-20T19:45:00Z',
        }
    })
    vi.mocked(fetchCurrentUser).mockResolvedValue(me)
})

describe('unconfirmed logout', () => {
    const sid = '550e8400-e29b-41d4-a716-446655440001'

    it('keeps retry available while login is blocked and enables login only after confirmation', async () => {
        clearAccessToken('logout-unconfirmed', sid)
        vi.mocked(logout).mockRejectedValueOnce(new ApiError(503)).mockImplementationOnce(async () => clearAccessToken())
        const user = renderLogin()
        const retry = () => user.click(screen.getByRole('button', { name: 'Försök logga ut igen' }))
        await retry()
        expect(screen.getByRole('button', { name: 'Logga in' })).toBeDisabled()
        await submit(user)
        expect(login).not.toHaveBeenCalled()
        await retry()
        expect(screen.getByRole('button', { name: 'Logga in' })).toBeEnabled()
    })

    it('warns before replacing a rejected logout and allows cancellation', async () => {
        clearAccessToken('logout-rejected', sid)
        const user = renderLogin()
        await signIn(user)
        expect(screen.getByRole('dialog')).toHaveTextContent('Den tidigare sessionen kan fortfarande vara aktiv')
        await user.click(screen.getByRole('button', { name: 'Avbryt' }))
        expect(login).not.toHaveBeenCalled()
        await submit(user)
        await user.click(screen.getByRole('button', { name: 'Logga in ändå' }))
        expect(login).toHaveBeenCalledWith('test@example.com', 'hemligt', sid)
    })
})

describe('LoginPage fields', () => {
    it('shows an error at each empty field and sends nothing', async () => {
        const user = renderLogin()

        await submit(user)

        expect(emailField()).toBeInvalid()
        expect(emailField()).toHaveAccessibleDescription('Ange din e-postadress.')
        expect(passwordField()).toBeInvalid()
        expect(passwordField()).toHaveAccessibleDescription('Ange ditt lösenord.')
        expect(emailField()).toHaveFocus()
        expect(login).not.toHaveBeenCalled()
    })

    it('asks only for the password when the e-mail is filled in', async () => {
        const user = renderLogin()
        await user.type(emailField(), 'test@example.com')

        await submit(user)

        expect(emailField()).toBeValid()
        expect(passwordField()).toHaveAccessibleDescription('Ange ditt lösenord.')
        expect(passwordField()).toHaveFocus()
        expect(login).not.toHaveBeenCalled()
    })
})

describe('LoginPage refused', () => {
    // A wrong password, an unknown address or an inactive account must look the same, so the page never tells
    // whether an account exists.
    it.each([
        ['wrong credentials', new ApiError(401, { code: 'INVALID_CREDENTIALS', detail: 'Invalid credentials.' })],
        ['another known reason', new ApiError(401, { code: 'UNAUTHENTICATED', detail: 'Account is disabled.' })],
        ['no reason at all', new ApiError(401)],
    ])('shows the same message on 401 with %s', async (_, error) => {
        vi.mocked(login).mockRejectedValue(error)
        const user = renderLogin()

        await signIn(user)

        const banner = await screen.findByRole('alert')
        expect(banner).toHaveTextContent(
            /^Inloggningen misslyckadesE-post eller lösenord stämmer inte\. Kontrollera och försök igen\.$/,
        )
        // Neither field is singled out, and what the user typed is kept.
        expect(emailField()).toBeValid()
        expect(passwordField()).toBeValid()
        expect(emailField()).toHaveValue('test@example.com')
        expect(getAccessToken()).toBeNull()
    })

    it('never leaves the user half signed in when the account cannot be read', async () => {
        vi.mocked(fetchCurrentUser).mockRejectedValue(new ApiError(503))
        const user = renderLogin()

        await signIn(user)

        expect(await screen.findByRole('alert')).toHaveTextContent('Inloggningen kunde inte slutföras')
        expect(screen.queryByText(/^Sida:/)).not.toBeInTheDocument()
        expect(getAccessToken()).toBeNull()
        expect(getCurrentUser()).toBeNull()
    })
})

describe('LoginPage after login', () => {
    it.each([
        ['the page the user came from', { pathname: '/forfragningar', search: '?status=klara' }, '/forfragningar?status=klara'],
        ['the start page when they came from /profil', { pathname: '/profil' }, '/'],
        ['the start page when they opened the login page', undefined, '/'],
    ])('goes to %s', async (_, from, target) => {
        const user = renderLogin(from)

        await signIn(user)

        await waitFor(() => expect(screen.getByText(`Sida: ${target}`)).toBeInTheDocument())
        expect(login).toHaveBeenCalledWith('test@example.com', 'hemligt')
        expect(getAccessToken()).toBe('new-token')
        expect(getCurrentUser()).toEqual(me)
    })
})

describe('LoginPage without an answer', () => {
    it.each([
        ['there is no connection', new TypeError('Failed to fetch'), 'Det gick inte att ansluta.'],
        ['the server is down', new ApiError(503), 'Tjänsten är tillfälligt otillgänglig.'],
    ])('can try again when %s, without calling the password wrong', async (_, error, text) => {
        vi.mocked(login).mockRejectedValueOnce(error)
        const user = renderLogin()

        await signIn(user)

        const banner = await screen.findByRole('alert')
        expect(banner).toHaveTextContent(text)
        expect(banner).not.toHaveTextContent('E-post eller lösenord stämmer inte')
        expect(passwordField()).toHaveValue('hemligt')

        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        expect(await screen.findByText('Sida: /')).toBeInTheDocument()
        expect(login).toHaveBeenCalledTimes(2)
    })

    it('offers no retry after too many tries, only to wait', async () => {
        vi.mocked(login).mockRejectedValue(new ApiError(429, { code: 'RATE_LIMITED' }))
        const user = renderLogin()

        await signIn(user)

        const banner = await screen.findByRole('alert')
        expect(banner).toHaveTextContent('För många inloggningsförsök. Försök igen senare.')
        expect(banner).toHaveFocus()
        expect(emailField()).toHaveValue('test@example.com')
        expect(passwordField()).toHaveValue('hemligt')
        expect(screen.queryByRole('button', { name: 'Försök igen' })).not.toBeInTheDocument()
        expect(login).toHaveBeenCalledOnce()
        expect(fetchCurrentUser).not.toHaveBeenCalled()
    })

    it('sends once for a double tap', async () => {
        vi.mocked(login).mockReturnValue(new Promise(() => {}))
        const user = renderLogin()
        await user.type(emailField(), 'test@example.com')
        await user.type(passwordField(), 'hemligt')

        await user.dblClick(screen.getByRole('button', { name: 'Logga in' }))

        expect(login).toHaveBeenCalledOnce()
    })
})
