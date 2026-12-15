import { act, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, type Location } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import RequireAuth from './RequireAuth'
import { clearAccessToken, setAccessToken } from './session'

// Stands in for the login page and shows where it would send the user back to.
function LoginStandIn() {
    const { from } = useLocation().state as { from: Location }
    return <p>Logga in, sedan till {from.pathname + from.search}</p>
}

function renderAt(path: string) {
    render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/logga-in" element={<LoginStandIn />} />
                <Route element={<RequireAuth />}>
                    <Route path="/forfragningar" element={<h1>Uppdrag</h1>} />
                </Route>
            </Routes>
        </MemoryRouter>,
    )
}

describe('RequireAuth', () => {
    it('sends a signed-out user to the login page with the page they wanted', () => {
        renderAt('/forfragningar?status=klara')

        expect(screen.getByText('Logga in, sedan till /forfragningar?status=klara')).toBeInTheDocument()
        expect(screen.queryByRole('heading', { name: 'Uppdrag' })).not.toBeInTheDocument()
    })

    it('shows the page to a signed-in user', () => {
        setAccessToken('test-token')
        renderAt('/forfragningar')

        expect(screen.getByRole('heading', { name: 'Uppdrag' })).toBeInTheDocument()
    })

    it('leaves the page when the session ends while it is shown', () => {
        setAccessToken('test-token')
        renderAt('/forfragningar?status=pagar')
        expect(screen.getByRole('heading', { name: 'Uppdrag' })).toBeInTheDocument()

        act(() => clearAccessToken('session-expired'))

        expect(screen.getByText('Logga in, sedan till /forfragningar?status=pagar')).toBeInTheDocument()
        expect(screen.queryByRole('heading', { name: 'Uppdrag' })).not.toBeInTheDocument()
    })
})
