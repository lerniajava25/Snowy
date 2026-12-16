import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { setAccessToken, setCurrentUser } from './auth/session'
import { listAllMeasurementRequests } from './services/measurementRequests'
import type { MeasurementRequestResponse, Role } from './types/api'

vi.mock('./services/measurementRequests')
vi.mock('./services/reports')
vi.mock('./services/users')
// The small API status in the corner, shown in development only, asks the server by itself.
vi.mock('./components/layout/DevHealthIndicator', () => ({ default: () => null }))
// jsdom has no fonts to wait for; the splash screen has its own tests.
vi.mock('./components/SplashScreen', () => ({ default: () => null }))

// The pages have their own tests. Here it only matters which one an address opens, and for whom.
const standIn = vi.hoisted(() => (name: string) => ({ default: () => <h1>{name}</h1> }))
vi.mock('./pages/LoginPage', () => standIn('Logga in'))
vi.mock('./pages/MapPage', () => standIn('Kartsidan'))
vi.mock('./pages/RequestsPage', () => standIn('Uppdragssidan'))
vi.mock('./pages/RequestPage', () => standIn('Ett uppdrag'))
vi.mock('./pages/PerformRequestPage', () => standIn('Utför uppdrag'))
vi.mock('./pages/CreateRequestPage', () => standIn('Ny förfrågan'))
vi.mock('./pages/NewReportPage', () => standIn('Ny mätning'))
vi.mock('./pages/ReportPage', () => standIn('En mätning'))
vi.mock('./pages/ProfilePage', () => standIn('Profilsidan'))
vi.mock('./pages/ChangePasswordPage', () => standIn('Lösenordssidan'))
vi.mock('./pages/AiChatPage', () => standIn('AI-sidan'))
vi.mock('./pages/AdminUsersPage', () => standIn('Användarlistan'))
vi.mock('./pages/AddUserPage', () => standIn('Ny användare'))
vi.mock('./pages/UserDetailPage', () => standIn('En användare'))

function signIn(role: Role) {
    setAccessToken('test-token')
    setCurrentUser({
        id: 7,
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'Testsson',
        role,
        organization: { id: 1, name: 'Piteå kommun' },
    })
}

function renderApp(path: string) {
    const user = userEvent.setup()
    render(
        <MemoryRouter initialEntries={[path]}>
            <App />
        </MemoryRouter>,
    )
    return user
}

const page = (name: string) => screen.findByRole('heading', { level: 1, name })
const menu = () => screen.queryByRole('navigation', { name: 'Huvudmeny' })
const menuItems = () => within(menu()!).getAllByRole('link').map((link) => link.textContent)

function request(id: number, status: MeasurementRequestResponse['status']): MeasurementRequestResponse {
    return {
        id,
        organizationId: 1,
        requestedBy: 12,
        assignedTo: null,
        assignmentType: 'BROADCAST',
        sourceReportId: null,
        resultReportId: null,
        latitude: 65.3172,
        longitude: 21.4794,
        message: 'Mät på bron.',
        status,
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:00Z',
        completedAt: null,
    }
}

beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(listAllMeasurementRequests).mockResolvedValue([])
})

describe('App signed out', () => {
    it.each(['/', '/karta', '/forfragningar/9', '/profil', '/admin/anvandare'])('sends %s to the login page', async (path) => {
        renderApp(path)

        expect(await page('Logga in')).toBeInTheDocument()
        expect(menu()).not.toBeInTheDocument()
        expect(listAllMeasurementRequests).not.toHaveBeenCalled()
    })
})

describe('App start page', () => {
    it.each([
        { role: 'USER', start: 'Uppdragssidan' },
        { role: 'AGENT', start: 'Kartsidan' },
        { role: 'ADMIN', start: 'Kartsidan' },
    ] as const)('opens $start for $role', async ({ role, start }) => {
        signIn(role)
        renderApp('/')
        expect(await page(start)).toBeInTheDocument()
    })
})

describe('App pages per role', () => {
    it.each([
        { path: '/karta', name: 'Kartsidan' },
        { path: '/rapport/ny', name: 'Ny mätning' },
        { path: '/rapporter/41', name: 'En mätning' },
        { path: '/forfragningar', name: 'Uppdragssidan' },
        { path: '/forfragningar/9', name: 'Ett uppdrag' },
        { path: '/forfragningar/9/utfor', name: 'Utför uppdrag' },
        { path: '/profil', name: 'Profilsidan' },
        { path: '/profil/losenord', name: 'Lösenordssidan' },
    ])('opens $path for a USER', async ({ path, name }) => {
        signIn('USER')
        renderApp(path)
        expect(await page(name)).toBeInTheDocument()
    })

    it.each([
        { path: '/ai-chatt', name: 'AI-sidan' },
        { path: '/forfragningar/ny', name: 'Ny förfrågan' },
        { path: '/rapporter/41/forfragan', name: 'Ny förfrågan' },
    ])('opens $path for an AGENT', async ({ path, name }) => {
        signIn('AGENT')
        renderApp(path)
        expect(await page(name)).toBeInTheDocument()
    })

    it.each(['/ai-chatt', '/forfragningar/ny', '/rapporter/41/forfragan', '/admin/anvandare'])(
        'does not open %s for a USER',
        async (path) => {
            signIn('USER')
            renderApp(path)
            expect(await page('Uppdragssidan')).toBeInTheDocument()
        },
    )

    it.each([
        { path: '/admin/anvandare', name: 'Användarlistan' },
        { path: '/admin/anvandare/ny', name: 'Ny användare' },
        { path: '/admin/anvandare/5', name: 'En användare' },
    ])('opens $path for an ADMIN', async ({ path, name }) => {
        signIn('ADMIN')
        renderApp(path)
        expect(await page(name)).toBeInTheDocument()
    })

    it.each(['/admin/anvandare', '/admin/anvandare/ny', '/admin/anvandare/5'])('does not open %s for an AGENT', async (path) => {
        signIn('AGENT')
        renderApp(path)
        expect(await page('Kartsidan')).toBeInTheDocument()
    })
})

describe('App unknown address', () => {
    it('says that the page does not exist and leads to the start page', async () => {
        signIn('USER')
        const user = renderApp('/finns/inte')

        expect(await page('404: Sidan finns inte')).toBeInTheDocument()
        await user.click(screen.getByRole('link', { name: 'Till startsidan' }))
        expect(await page('Uppdragssidan')).toBeInTheDocument()
    })
})

describe('App menu', () => {
    it.each([
        { role: 'USER', items: ['Karta', 'Uppdrag', 'Profil'] },
        { role: 'AGENT', items: ['Karta', 'Uppdrag', 'AI-chatt', 'Profil'] },
        { role: 'ADMIN', items: ['Karta', 'Uppdrag', 'AI-chatt', 'Admin'] },
    ] as const)('shows $role their own items', async ({ role, items }) => {
        signIn(role)
        renderApp('/karta')
        await page('Kartsidan')
        expect(menuItems()).toEqual(items)
    })

    it('opens a page from the menu', async () => {
        signIn('USER')
        const user = renderApp('/karta')
        await page('Kartsidan')
        await user.click(within(menu()!).getByRole('link', { name: 'Profil' }))
        expect(await page('Profilsidan')).toBeInTheDocument()
    })

    it('tells a USER how many requests are waiting', async () => {
        vi.mocked(listAllMeasurementRequests).mockResolvedValue([
            request(1, 'PENDING'),
            request(2, 'PENDING'),
            request(3, 'IN_PROGRESS'),
        ])
        signIn('USER')
        renderApp('/karta')
        expect(await screen.findByRole('link', { name: /Uppdrag.*2 väntande uppdrag/ })).toBeInTheDocument()
    })

    it.each(['/rapport/ny', '/forfragningar/9/utfor'])('is hidden on %s, where the user is measuring', async (path) => {
        signIn('USER')
        renderApp(path)
        await screen.findByRole('heading', { level: 1 })
        expect(menu()).not.toBeInTheDocument()
    })
})
