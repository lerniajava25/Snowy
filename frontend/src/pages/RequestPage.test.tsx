import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken, setCurrentUser } from '../auth/session'
import { useMeasurementRequestsLoader } from '../hooks/useMeasurementRequests'
import { ApiError } from '../services/api'
import {
    acceptMeasurementRequest,
    cancelMeasurementRequest,
    getMeasurementRequest,
    listAllMeasurementRequests,
} from '../services/measurementRequests'
import type { MeasurementRequestResponse, Role } from '../types/api'
import RequestPage, { type RequestLocationState } from './RequestPage'

vi.mock('../services/measurementRequests')
// A map with a pin that cannot be moved here; Leaflet is not what is tested.
vi.mock('../components/report/LocationMap', () => ({ default: () => null }))

const MY_ID = 7
const COLLEAGUE = 12

function request(overrides: Partial<MeasurementRequestResponse> = {}): MeasurementRequestResponse {
    return {
        id: 9,
        organizationId: 1,
        requestedBy: COLLEAGUE,
        assignedTo: null,
        assignmentType: 'BROADCAST',
        sourceReportId: null,
        resultReportId: null,
        latitude: 65.3172,
        longitude: 21.4794,
        message: 'Mät på bron.',
        status: 'PENDING',
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:00Z',
        completedAt: null,
        ...overrides,
    }
}

const free = request()
const mine = request({ status: 'IN_PROGRESS', assignedTo: MY_ID })
const taken = request({ status: 'IN_PROGRESS', assignedTo: 20 })
const cancelled = request({ status: 'CANCELLED' })
const completed = request({
    status: 'COMPLETED',
    assignedTo: MY_ID,
    resultReportId: 41,
    completedAt: '2026-12-15T09:00:00Z',
})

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

// The shared list is loaded by AppLayout, which is not part of these tests, and again after every change.
function Page() {
    useMeasurementRequestsLoader()
    return <RequestPage />
}

function renderPage(path = '/forfragningar/9', state: RequestLocationState = null) {
    const user = userEvent.setup()
    render(
        <MemoryRouter initialEntries={[{ pathname: path, state }]}>
            <Routes>
                <Route path="/forfragningar/:id" element={<Page />} />
                <Route path="/forfragningar" element={<p>Uppdragslistan</p>} />
            </Routes>
        </MemoryRouter>,
    )
    return user
}

const loaded = () => screen.findByRole('heading', { name: 'Mät på bron.' })
const events = () => within(screen.getByRole('list', { name: 'Händelser' })).getAllByRole('listitem')
const acceptButton = () => screen.queryByRole('button', { name: 'Ta uppdraget' })
const performLink = () => screen.queryByRole('link', { name: 'Utför mätning' })
const cancelButton = () => screen.queryByRole('button', { name: 'Avbryt förfrågan' })

beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getMeasurementRequest).mockResolvedValue(free)
    vi.mocked(listAllMeasurementRequests).mockResolvedValue([])
    signIn('USER')
})

describe('RequestPage loading', () => {
    it('says that the request is loading, then shows it', async () => {
        renderPage()

        expect(screen.getByRole('status')).toHaveTextContent('Hämtar förfrågan…')
        expect(await loaded()).toBeInTheDocument()
        expect(getMeasurementRequest).toHaveBeenCalledWith(9, expect.any(AbortSignal))
    })

    it('shows a request that does not exist as unavailable, with a way back', async () => {
        vi.mocked(getMeasurementRequest).mockRejectedValue(new ApiError(404))
        const user = renderPage()

        expect(await screen.findByText('Förfrågan finns inte eller är inte tillgänglig')).toBeInTheDocument()
        await user.click(screen.getByRole('link', { name: 'Till Uppdrag' }))
        expect(screen.getByText('Uppdragslistan')).toBeInTheDocument()
    })

    it('asks the server nothing for an address without a valid ID', () => {
        renderPage('/forfragningar/abc')

        expect(screen.getByText('Förfrågan finns inte eller är inte tillgänglig')).toBeInTheDocument()
        expect(getMeasurementRequest).not.toHaveBeenCalled()
    })

    it('can try again after a failed load', async () => {
        vi.mocked(getMeasurementRequest).mockRejectedValueOnce(new ApiError(503))
        const user = renderPage()

        expect(await screen.findByRole('alert')).toHaveTextContent('Förfrågan kunde inte hämtas')
        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        expect(await loaded()).toBeInTheDocument()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('confirms a request that was just created', async () => {
        renderPage('/forfragningar/9', { notice: 'created' })

        await loaded()
        expect(screen.getByText('Förfrågan är skapad.')).toBeInTheDocument()
    })
})

describe('RequestPage content', () => {
    it('links an open request to its pin on the map', async () => {
        renderPage()
        await loaded()

        expect(screen.getByText('Piteå stadsdistrikt')).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Visa på karta' })).toHaveAttribute('href', '/karta?uppdrag=9')
        expect(screen.getByText('Öppen för alla i organisationen')).toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'Visa tidigare mätning' })).not.toBeInTheDocument()
    })

    it('links to the measurement it was asked from', async () => {
        vi.mocked(getMeasurementRequest).mockResolvedValue(request({ sourceReportId: 30 }))
        renderPage()
        await loaded()

        expect(screen.getByRole('link', { name: 'Visa tidigare mätning' })).toHaveAttribute('href', '/rapporter/30')
    })

    it('tells a USER that the management made it, and that nobody has taken it', async () => {
        renderPage()
        await loaded()

        expect(events()).toHaveLength(2)
        expect(events()[0]).toHaveTextContent('Skapad av arbetsledningen')
        expect(events()[1]).toHaveTextContent('Ingen har tagit uppdraget än')
    })

    it('tells the creator that they made it', async () => {
        signIn('AGENT')
        vi.mocked(getMeasurementRequest).mockResolvedValue(request({ requestedBy: MY_ID }))
        renderPage()
        await loaded()

        expect(events()[0]).toHaveTextContent('Skapad av dig')
    })

    it('tells the user that they have taken it', async () => {
        vi.mocked(getMeasurementRequest).mockResolvedValue(mine)
        renderPage()
        await loaded()
        expect(events()[1]).toHaveTextContent('Taget av dig')
    })

    it('does not say who else has taken it', async () => {
        signIn('AGENT')
        vi.mocked(getMeasurementRequest).mockResolvedValue(taken)
        renderPage()
        await loaded()

        expect(events()[1]).toHaveTextContent('Uppdraget är taget')
    })

    it('shows a completed request with its measurement and no pin', async () => {
        vi.mocked(getMeasurementRequest).mockResolvedValue(completed)
        renderPage()
        await loaded()

        expect(events().at(-1)).toHaveTextContent('Mätningen är skickad')
        expect(screen.getByRole('link', { name: 'Visa mätningen' })).toHaveAttribute('href', '/rapporter/41')
        expect(screen.queryByRole('link', { name: 'Visa på karta' })).not.toBeInTheDocument()
    })
})

describe('RequestPage actions per role', () => {
    it.each([
        { name: 'a free request', current: free, accept: true, perform: false },
        { name: 'their own request', current: mine, accept: false, perform: true },
        { name: 'a cancelled request', current: cancelled, accept: false, perform: false },
        { name: 'a completed request', current: completed, accept: false, perform: false },
    ])('gives a USER the right actions for $name', async ({ current, accept, perform }) => {
        vi.mocked(getMeasurementRequest).mockResolvedValue(current)
        renderPage()
        await loaded()

        expect(acceptButton() !== null).toBe(accept)
        expect(performLink() !== null).toBe(perform)
        expect(cancelButton()).not.toBeInTheDocument()
    })

    it('lets an AGENT cancel only the requests they made', async () => {
        signIn('AGENT')
        vi.mocked(getMeasurementRequest).mockResolvedValue(request({ requestedBy: MY_ID }))
        renderPage()
        await loaded()
        expect(cancelButton()).toBeInTheDocument()
    })

    it("does not let an AGENT cancel a colleague's request", async () => {
        signIn('AGENT')
        renderPage()
        await loaded()
        expect(cancelButton()).not.toBeInTheDocument()
    })

    it("lets an ADMIN cancel a colleague's request, also when it is taken", async () => {
        signIn('ADMIN')
        vi.mocked(getMeasurementRequest).mockResolvedValue(taken)
        renderPage()
        await loaded()

        expect(cancelButton()).toBeInTheDocument()
        expect(acceptButton()).not.toBeInTheDocument()
        expect(performLink()).not.toBeInTheDocument()
    })
})

describe('RequestPage taking and cancelling', () => {
    it('leads on to the measurement after taking the request', async () => {
        vi.mocked(acceptMeasurementRequest).mockResolvedValue(mine)
        const user = renderPage()
        await loaded()

        await user.click(acceptButton()!)

        expect(await screen.findByRole('link', { name: 'Utför mätning' })).toHaveAttribute(
            'href',
            '/forfragningar/9/utfor',
        )
        expect(screen.getByText('Du har tagit uppdraget. Nu kan du utföra mätningen.')).toBeInTheDocument()
        expect(events()[1]).toHaveTextContent('Taget av dig')
        expect(acceptMeasurementRequest).toHaveBeenCalledExactlyOnceWith(9)
    })

    it('shows the request as unavailable when someone else took it first', async () => {
        vi.mocked(acceptMeasurementRequest).mockRejectedValue(new ApiError(409))
        vi.mocked(getMeasurementRequest).mockResolvedValueOnce(free).mockRejectedValue(new ApiError(404))
        const user = renderPage()
        await loaded()

        await user.click(acceptButton()!)

        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent('Uppdraget kunde inte tas')
        await waitFor(() => expect(alert).toHaveFocus())
        expect(screen.queryByRole('heading', { name: 'Mät på bron.' })).not.toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Till Uppdrag' })).toBeInTheDocument()
    })

    it('keeps the request and can try again when the server does not answer', async () => {
        vi.mocked(acceptMeasurementRequest)
            .mockRejectedValueOnce(new TypeError('Failed to fetch'))
            .mockResolvedValueOnce(mine)
        const user = renderPage()
        await loaded()

        await user.click(acceptButton()!)
        expect(await screen.findByRole('alert')).toHaveTextContent('Vi vet inte om du fick uppdraget')
        expect(acceptButton()).toBeInTheDocument()

        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        expect(await screen.findByRole('link', { name: 'Utför mätning' })).toBeInTheDocument()
        expect(acceptMeasurementRequest).toHaveBeenCalledTimes(2)
    })

    it('asks before it cancels', async () => {
        signIn('ADMIN')
        vi.mocked(cancelMeasurementRequest).mockResolvedValue(cancelled)
        const user = renderPage()
        await loaded()

        await user.click(cancelButton()!)
        const dialog = screen.getByRole('dialog', { name: 'Avbryta förfrågan?' })
        expect(cancelMeasurementRequest).not.toHaveBeenCalled()

        await user.click(within(dialog).getByRole('button', { name: 'Avbryt förfrågan' }))

        expect(await screen.findByText('Förfrågan är avbruten.')).toBeInTheDocument()
        expect(cancelMeasurementRequest).toHaveBeenCalledExactlyOnceWith(9)
        expect(cancelButton()).not.toBeInTheDocument()
        expect(acceptButton()).not.toBeInTheDocument()
    })

    it('leaves the request alone when the user changes their mind', async () => {
        signIn('ADMIN')
        const user = renderPage()
        await loaded()

        await user.click(cancelButton()!)
        await user.click(screen.getByRole('button', { name: 'Behåll förfrågan' }))

        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
        expect(cancelMeasurementRequest).not.toHaveBeenCalled()
        await waitFor(() => expect(cancelButton()).toHaveFocus())
    })
})
