import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken, setCurrentUser } from '../auth/session'
import { useMeasurementRequestsLoader } from '../hooks/useMeasurementRequests'
import { ApiError } from '../services/api'
import {
    acceptMeasurementRequest,
    cancelMeasurementRequest,
    listAllMeasurementRequests,
} from '../services/measurementRequests'
import { listReports } from '../services/reports'
import { setScreen } from '../test/matchMedia'
import type { Id, MeasurementRequestResponse, Role } from '../types/api'
import RequestsPage from './RequestsPage'

vi.mock('../services/reports')
vi.mock('../services/measurementRequests')

const MY_ID = 7

function request(id: Id, message: string, overrides: Partial<MeasurementRequestResponse> = {}): MeasurementRequestResponse {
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
        message,
        status: 'PENDING',
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:00Z',
        completedAt: null,
        ...overrides,
    }
}

// Short messages, which are the card's title as they are.
const bridge = request(1, 'Mät på bron.')
const school = request(2, 'Mät vid skolan.')

// What the server has; taking or cancelling a request changes it, as the list is loaded again afterwards.
let onServer: MeasurementRequestResponse[]

function change(id: Id, overrides: Partial<MeasurementRequestResponse>): MeasurementRequestResponse {
    onServer = onServer.map((current) => (current.id === id ? { ...current, ...overrides } : current))
    return onServer.find((current) => current.id === id)!
}

function signIn(role: Role) {
    setAccessToken('test-token')
    setCurrentUser({
        id: MY_ID,
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'Testsson',
        role,
        organization: { id: 1, name: 'Piteå kommun' },
    })
}

// The list is loaded by AppLayout, which is not part of these tests.
function Board() {
    useMeasurementRequestsLoader()
    return <RequestsPage />
}

function renderBoard() {
    const user = userEvent.setup()
    render(
        <MemoryRouter initialEntries={['/forfragningar']}>
            <Board />
        </MemoryRouter>,
    )
    return user
}

// The whole card, found by the link that is its title.
async function card(title: string) {
    const link = await screen.findByRole('link', { name: title })
    return within(link.closest('li')!)
}

const tab = (name: RegExp) => screen.getByRole('tab', { name })

beforeEach(() => {
    vi.resetAllMocks()
    onServer = [bridge, school]
    vi.mocked(listAllMeasurementRequests).mockImplementation(async () => onServer)
    vi.mocked(listReports).mockResolvedValue({ items: [], page: 0, size: 20, totalElements: 0, totalPages: 0 })
    vi.mocked(acceptMeasurementRequest).mockImplementation(async (id) =>
        change(id, { status: 'IN_PROGRESS', assignedTo: MY_ID }),
    )
    vi.mocked(cancelMeasurementRequest).mockImplementation(async (id) => change(id, { status: 'CANCELLED' }))
    signIn('USER')
})

describe('RequestsPage choices', () => {
    it('gives a USER no Mina/Alla choice and no new request', async () => {
        renderBoard()
        await card('Mät på bron.')

        expect(screen.queryByRole('group', { name: 'Visa' })).not.toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'Ny förfrågan' })).not.toBeInTheDocument()
    })

    it('lets an AGENT choose between their own and everyone’s requests', async () => {
        signIn('AGENT')
        onServer = [bridge, { ...school, requestedBy: MY_ID }]
        const user = renderBoard()
        await card('Mät på bron.')
        const choice = within(screen.getByRole('group', { name: 'Visa' }))
        expect(choice.getByRole('button', { name: 'Alla' })).toHaveAttribute('aria-pressed', 'true')

        await user.click(choice.getByRole('button', { name: 'Mina' }))

        expect(choice.getByRole('button', { name: 'Mina' })).toHaveAttribute('aria-pressed', 'true')
        expect(screen.getByRole('link', { name: 'Mät vid skolan.' })).toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'Mät på bron.' })).not.toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Ny förfrågan' })).toBeInTheDocument()
    })
})

describe('RequestsPage layout', () => {
    it('shows one status at a time with tabs on a phone, and all three at once on a wide screen', async () => {
        onServer = [bridge, { ...school, status: 'IN_PROGRESS', assignedTo: 8 }]
        signIn('AGENT')
        renderBoard()
        await card('Mät på bron.')
        expect(screen.getAllByRole('tab')).toHaveLength(3)
        expect(screen.queryByRole('link', { name: 'Mät vid skolan.' })).not.toBeInTheDocument()

        setScreen('wide')

        expect(screen.queryByRole('tab')).not.toBeInTheDocument()
        expect(within(screen.getByRole('region', { name: /Väntar/ })).getByText('Mät på bron.')).toBeInTheDocument()
        expect(within(screen.getByRole('region', { name: /Pågår/ })).getByText('Mät vid skolan.')).toBeInTheDocument()
        expect(screen.getByRole('region', { name: /Klara/ })).toBeInTheDocument()
    })
})

describe('RequestsPage taking a request', () => {
    it.each<Role>(['USER', 'AGENT'])('moves a %s on a phone to Pågår, where the measurement can start', async (role) => {
        signIn(role)
        const user = renderBoard()
        expect(tab(/^Väntar/)).toHaveAttribute('aria-selected', 'true')

        await user.click((await card('Mät på bron.')).getByRole('button', { name: 'Ta uppdraget' }))

        await waitFor(() => expect(tab(/^Pågår/)).toHaveAttribute('aria-selected', 'true'))
        expect(acceptMeasurementRequest).toHaveBeenCalledTimes(1)
        expect(acceptMeasurementRequest).toHaveBeenCalledWith(1)
        expect(screen.getByText('Du har tagit uppdraget. Nu kan du utföra mätningen.')).toBeInTheDocument()
        const taken = await card('Mät på bron.')
        expect(taken.getByText('Du har uppdraget')).toBeInTheDocument()
        expect(taken.getByRole('link', { name: 'Utför mätning' })).toHaveAttribute('href', '/forfragningar/1/utfor')
        expect(screen.queryByRole('link', { name: 'Mät vid skolan.' })).not.toBeInTheDocument()
    })

    it('stays in Väntar with the card and a message when it could not be taken', async () => {
        vi.mocked(acceptMeasurementRequest).mockRejectedValue(new ApiError(503))
        const user = renderBoard()

        await user.click((await card('Mät på bron.')).getByRole('button', { name: 'Ta uppdraget' }))

        expect(await screen.findByRole('alert')).toHaveTextContent('Uppdraget kunde inte tas')
        expect(tab(/^Väntar/)).toHaveAttribute('aria-selected', 'true')
        expect((await card('Mät på bron.')).getByRole('button', { name: 'Ta uppdraget' })).toBeEnabled()
    })
})

describe('RequestsPage cancelling a request', () => {
    async function chooseCancel() {
        signIn('ADMIN')
        const user = renderBoard()
        const menu = await card('Mät på bron.')
        await user.click(menu.getByRole('button', { name: 'Fler val' }))
        await user.click(menu.getByRole('button', { name: 'Avbryt förfrågan' }))
        return { user, dialog: await screen.findByRole('dialog', { name: 'Avbryta förfrågan?' }) }
    }

    it('asks first, and cancels once the user has confirmed', async () => {
        const { user, dialog } = await chooseCancel()
        expect(cancelMeasurementRequest).not.toHaveBeenCalled()

        await user.click(within(dialog).getByRole('button', { name: 'Avbryt förfrågan' }))

        expect(await screen.findByText('Förfrågan är avbruten.')).toBeInTheDocument()
        expect(cancelMeasurementRequest).toHaveBeenCalledTimes(1)
        expect(cancelMeasurementRequest).toHaveBeenCalledWith(1)
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'Mät på bron.' })).not.toBeInTheDocument()
    })

    it('sends nothing when the user keeps the request', async () => {
        const { user, dialog } = await chooseCancel()

        await user.click(within(dialog).getByRole('button', { name: 'Behåll förfrågan' }))

        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Mät på bron.' })).toBeInTheDocument()
        expect(cancelMeasurementRequest).not.toHaveBeenCalled()
    })
})

describe('RequestsPage when the list cannot be loaded', () => {
    it('shows the error, and the cards once the retry works', async () => {
        vi.mocked(listAllMeasurementRequests).mockRejectedValueOnce(new ApiError(503))
        const user = renderBoard()

        const banner = await screen.findByRole('alert')
        expect(banner).toHaveTextContent('Uppdragen kunde inte hämtas')
        // Not "Inga uppdrag väntar": nobody knows that.
        expect(screen.queryByText('Inga uppdrag väntar')).not.toBeInTheDocument()

        await user.click(within(banner).getByRole('button', { name: 'Försök igen' }))

        await card('Mät på bron.')
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('keeps the cards that are already shown when a refresh fails', async () => {
        renderBoard()
        await card('Mät på bron.')
        vi.mocked(listAllMeasurementRequests).mockRejectedValueOnce(new ApiError(503))

        // The user comes back to the app, which loads the list again.
        act(() => void window.dispatchEvent(new Event('focus')))

        const banner = await screen.findByRole('alert')
        expect(banner).toHaveTextContent('Uppdragen kunde inte hämtas')
        expect(within(banner).getByRole('button', { name: 'Försök igen' })).toBeEnabled()
        expect(screen.getByRole('link', { name: 'Mät på bron.' })).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Mät vid skolan.' })).toBeInTheDocument()
    })
})
