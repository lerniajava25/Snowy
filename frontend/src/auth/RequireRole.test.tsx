import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { Role } from '../types/api'
import RequireRole from './RequireRole'
import { setAccessToken, setCurrentUser } from './session'

function renderAs(role: Role) {
    setAccessToken('test-token')
    setCurrentUser({
        id: 7,
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'Testsson',
        role,
        organization: { id: 1, name: 'Piteå kommun' },
    })
    render(
        <MemoryRouter initialEntries={['/ai-chatt']}>
            <Routes>
                <Route path="/" element={<p>Startsida</p>} />
                <Route element={<RequireRole role="AGENT" />}>
                    <Route path="/ai-chatt" element={<button type="button">Fråga AI</button>} />
                </Route>
            </Routes>
        </MemoryRouter>,
    )
}

describe('RequireRole', () => {
    it('hides an AGENT-only control from a USER and sends them to the start page', () => {
        renderAs('USER')

        expect(screen.queryByRole('button', { name: 'Fråga AI' })).not.toBeInTheDocument()
        expect(screen.getByText('Startsida')).toBeInTheDocument()
    })

    it.each<Role>(['AGENT', 'ADMIN'])('shows it to an %s', (role) => {
        renderAs(role)

        expect(screen.getByRole('button', { name: 'Fråga AI' })).toBeInTheDocument()
        expect(screen.queryByText('Startsida')).not.toBeInTheDocument()
    })

    it('shows it to nobody who is signed out', () => {
        render(
            <MemoryRouter initialEntries={['/ai-chatt']}>
                <Routes>
                    <Route path="/" element={<p>Startsida</p>} />
                    <Route element={<RequireRole role="AGENT" />}>
                        <Route path="/ai-chatt" element={<button type="button">Fråga AI</button>} />
                    </Route>
                </Routes>
            </MemoryRouter>,
        )

        expect(screen.queryByRole('button', { name: 'Fråga AI' })).not.toBeInTheDocument()
    })
})
