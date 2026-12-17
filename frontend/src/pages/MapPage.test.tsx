import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken, setCurrentUser } from '../auth/session'
import { useMeasurementRequestsLoader } from '../hooks/useMeasurementRequests'
import { ApiError } from '../services/api'
import {
    acceptMeasurementRequest,
    getMeasurementRequest,
    listAllMeasurementRequests,
} from '../services/measurementRequests'
import { listAllReports } from '../services/reports'
import { fetchWeather } from '../services/weather'
import type { Id, MeasurementRequestResponse, ReportResponse, Role } from '../types/api'
import MapPage from './MapPage'

// Piteå centre, inside "Piteå stadsdistrikt", and a point in the sea outside every district.
const HERE = { latitude: 65.3172, longitude: 21.4794 }
const AT_SEA = { latitude: 64.9, longitude: 22.6 }
const MY_ID = 7

type Location = {
    status: 'loading' | 'ok' | 'denied' | 'unavailable'
    position: typeof HERE | null
    accuracy: number | null
    stale: boolean
    retry: () => void
}

// What the device reports as its position; set per test.
const geolocation = vi.hoisted(() => ({ current: null as unknown }))

vi.mock('../services/reports')
vi.mock('../services/measurementRequests')
vi.mock('../components/map/AreaWeather', () => ({ default: () => null }))
vi.mock('../services/weather')
// The real hook reads navigator.geolocation once, when the module loads.
vi.mock('../hooks/useGeolocation', () => ({ useGeolocation: () => geolocation.current }))

const retryLocation = vi.fn()

function locate(overrides: Partial<Location> = {}) {
    const location: Location = { status: 'ok', position: HERE, accuracy: 5, stale: false, retry: retryLocation, ...overrides }
    geolocation.current = location
}

function request(id: Id, message: string, overrides: Partial<MeasurementRequestResponse> = {}): MeasurementRequestResponse {
    return {
        id,
        organizationId: 1,
        requestedBy: 12,
        assignedTo: null,
        assignmentType: 'BROADCAST',
        sourceReportId: null,
        resultReportId: null,
        ...HERE,
        message,
        status: 'PENDING',
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:00Z',
        completedAt: null,
        ...overrides,
    }
}

const free = request(1, 'Mät på bron.')
const mine = request(2, 'Mät vid skolan.', { status: 'IN_PROGRESS', assignedTo: MY_ID })
const taken = request(3, 'Mät vid hamnen.', { status: 'IN_PROGRESS', assignedTo: 20 })
const completed = request(4, 'Mät vid torget.', { status: 'COMPLETED', assignedTo: MY_ID, resultReportId: 41 })
const cancelled = request(5, 'Mät vid parken.', { status: 'CANCELLED' })

const report: ReportResponse = {
    id: 41,
    organizationId: 1,
    userId: MY_ID,
    ...HERE,
    snowDepthCm: 12,
    description: null,
    surfaceType: 'PACKED_SNOW',
    confirmedAt: '2026-12-15T08:00:05Z',
    editedAt: null,
    createdAt: '2026-12-15T08:00:00Z',
    updatedAt: '2026-12-15T08:00:05Z',
    version: 2,
}

// What the server has; taking a request changes it, as the list is loaded again afterwards.
let onServer: MeasurementRequestResponse[]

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

// The list of requests is loaded by AppLayout, which is not part of these tests.
function Page() {
    useMeasurementRequestsLoader()
    const { pathname, search } = useLocation()
    return (
        <>
            <p data-testid="address">{pathname + search}</p>
            <MapPage />
        </>
    )
}

function NewRequestStandIn() {
    const { state } = useLocation()
    return <p>Ny förfrågan på {JSON.stringify(state.position)}</p>
}

function renderMap(path = '/karta') {
    const user = userEvent.setup()
    render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/karta" element={<Page />} />
                <Route path="/forfragningar/ny" element={<NewRequestStandIn />} />
            </Routes>
        </MemoryRouter>,
    )
    return user
}

const FREE_PIN = 'Uppdrag, ledigt: Mät på bron.'
const MY_PIN = 'Uppdrag, ditt: Mät vid skolan.'
const TAKEN_PIN = 'Uppdrag, tagen av en kollega: Mät vid hamnen.'

// Leaflet's own pins: the hidden label is the button's name.
const findPin = (name: string) => screen.findByRole('button', { name })
const pinNames = () => screen.getAllByRole('button', { name: /^Uppdrag, / }).map((pin) => pin.textContent)
const requestSheet = () => screen.findByRole('region', { name: 'Uppdrag' })
const address = () => screen.getByTestId('address')
const areaSheet = (name = 'Piteå stadsdistrikt') => screen.findByRole('region', { name: `Område ${name}` })

beforeEach(() => {
    vi.resetAllMocks()
    // jsdom has no layout: Leaflet needs a size to work out what is visible.
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(390)
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(800)
    onServer = [free, mine, taken, completed, cancelled]
    vi.mocked(listAllMeasurementRequests).mockImplementation(async () => onServer)
    vi.mocked(listAllReports).mockResolvedValue([])
    vi.mocked(acceptMeasurementRequest).mockImplementation(async (id) => {
        const accepted = { ...free, id, status: 'IN_PROGRESS' as const, assignedTo: MY_ID }
        onServer = onServer.map((current) => (current.id === id ? accepted : current))
        return accepted
    })
    locate()
    signIn('USER')
})

describe('MapPage weather', () => {
    it.each(['USER', 'AGENT', 'ADMIN'] as const)('has no weather panel and asks for no forecasts for an %s', async (role) => {
        signIn(role)
        renderMap()
        await areaSheet()

        expect(screen.queryByText('Väderprognos')).not.toBeInTheDocument()
        expect(fetchWeather).not.toHaveBeenCalled()
    })

    it('opens the area it was left with, not the one the user is in', async () => {
        renderMap('/karta?omrade=hortlax')
        expect(await areaSheet('Hortlax')).toBeInTheDocument()
    })

    it('keeps the chosen area in the address, so Back and Forward find it', async () => {
        const user = renderMap('/karta?omrade=hortlax')
        await areaSheet('Hortlax')

        await user.type(screen.getByRole('combobox'), 'Norrfjärden{ArrowDown}{Enter}')
        expect(await areaSheet('Norrfjärden')).toBeInTheDocument()
        await waitFor(() => expect(address()).toHaveTextContent('/karta?omrade=norrfjarden'))

        // A pin chooses the district it is in, and closing the request keeps it.
        await user.click(await findPin(FREE_PIN))
        await waitFor(() => expect(address()).toHaveTextContent('/karta?omrade=pitea-stadsdistrikt&uppdrag=1'))
        await user.click(within(await requestSheet()).getByRole('button', { name: 'Stäng' }))
        await waitFor(() => expect(address()).toHaveTextContent(/^\/karta\?omrade=pitea-stadsdistrikt$/))
    })

    it("shows the user's own area when the one in the address is unknown", async () => {
        renderMap('/karta?omrade=finns-inte')
        expect(await areaSheet()).toBeInTheDocument()
    })
})

describe('MapPage pins per role', () => {
    it('shows a USER the free requests and their own, not those someone else has taken', async () => {
        renderMap()
        await findPin(FREE_PIN)

        expect(pinNames()).toHaveLength(2)
        expect(screen.getByRole('button', { name: MY_PIN })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: TAKEN_PIN })).not.toBeInTheDocument()
    })

    it.each(['AGENT', 'ADMIN'] as const)('also shows an %s the requests someone else has taken', async (role) => {
        signIn(role)
        renderMap()
        await findPin(FREE_PIN)

        expect(pinNames()).toHaveLength(3)
        expect(screen.getByRole('button', { name: MY_PIN })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: TAKEN_PIN })).toBeInTheDocument()
    })

    it("marks only the user's own request with Du", async () => {
        signIn('AGENT')
        renderMap()

        expect(within(await findPin(MY_PIN)).getByText('Du')).toBeInTheDocument()
        expect(within(await findPin(FREE_PIN)).queryByText('Du')).not.toBeInTheDocument()
        expect(within(await findPin(TAKEN_PIN)).queryByText('Du')).not.toBeInTheDocument()
    })

    it('explains the grey pin only to those who can see one', async () => {
        renderMap()
        await findPin(FREE_PIN)
        expect(screen.getByText('Ledigt uppdrag')).toBeInTheDocument()
        expect(screen.getByText('Ditt uppdrag')).toBeInTheDocument()
        expect(screen.queryByText('Taget av någon annan')).not.toBeInTheDocument()

        act(() => signIn('AGENT'))
        expect(screen.getByText('Taget av någon annan')).toBeInTheDocument()
    })

    it('shows a measurement with its depth and confirmed surface', async () => {
        vi.mocked(listAllReports).mockResolvedValue([report])
        const user = renderMap()

        // Loaded a moment after the map has stopped moving.
        await user.click(await screen.findByRole('button', { name: /^Mätning: 12 cm snö/ }, { timeout: 3000 }))

        expect(await screen.findByText(/^Packad snö · 12 cm$/)).toBeInTheDocument()
        expect(screen.queryByText(/\bIs\b/)).not.toBeInTheDocument()
    })
})

describe('MapPage request sheet', () => {
    it('opens a request from its pin and gives focus back when it closes', async () => {
        const user = renderMap()

        await user.click(await findPin(FREE_PIN))

        const sheet = await requestSheet()
        expect(within(sheet).getByRole('heading', { name: 'Mät på bron.' })).toHaveFocus()
        await user.click(within(sheet).getByRole('button', { name: 'Stäng' }))

        expect(await areaSheet()).toBeInTheDocument()
        await waitFor(() => expect(screen.getByRole('button', { name: FREE_PIN })).toHaveFocus())
    })

    it('opens with the keyboard and closes with Escape', async () => {
        const user = renderMap()
        const pin = await findPin(FREE_PIN)

        act(() => pin.focus())
        await user.keyboard('{Enter}')
        expect(within(await requestSheet()).getByRole('heading', { name: 'Mät på bron.' })).toHaveFocus()

        await user.keyboard('{Escape}')
        expect(await areaSheet()).toBeInTheDocument()
    })

    it('opens the request in the address', async () => {
        renderMap('/karta?uppdrag=2')

        const sheet = await requestSheet()
        expect(within(sheet).getByRole('heading', { name: 'Mät vid skolan.' })).toBeInTheDocument()
        expect(within(sheet).getByRole('link', { name: 'Utför mätning' })).toHaveAttribute(
            'href',
            '/forfragningar/2/utfor',
        )
    })

    it('shows the district instead when the request in the address is closed', async () => {
        renderMap('/karta?uppdrag=4')
        await findPin(FREE_PIN)

        expect(await areaSheet()).toBeInTheDocument()
        expect(screen.queryByRole('region', { name: 'Uppdrag' })).not.toBeInTheDocument()
    })

    it("shows an AGENT a colleague's request without any action on it", async () => {
        signIn('AGENT')
        const user = renderMap()
        await user.click(await findPin(TAKEN_PIN))

        const sheet = await requestSheet()
        expect(within(sheet).getByText('Tagen av en kollega')).toBeInTheDocument()
        expect(within(sheet).queryByRole('button', { name: 'Ta uppdraget' })).not.toBeInTheDocument()
        expect(within(sheet).queryByRole('link', { name: 'Utför mätning' })).not.toBeInTheDocument()
    })
})

describe('MapPage taking a request', () => {
    it.each(['USER', 'AGENT', 'ADMIN'] as const)('lets a %s take a free request and go on to measure', async (role) => {
        signIn(role)
        const user = renderMap('/karta?uppdrag=1')
        const sheet = await requestSheet()

        await user.click(within(sheet).getByRole('button', { name: 'Ta uppdraget' }))

        const perform = await within(sheet).findByRole('link', { name: 'Utför mätning' })
        expect(perform).toHaveAttribute('href', '/forfragningar/1/utfor')
        await waitFor(() => expect(perform).toHaveFocus())
        expect(within(sheet).getByText('Du har tagit uppdraget. Nu kan du utföra mätningen.')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Uppdrag, ditt: Mät på bron.' })).toBeInTheDocument()
        expect(acceptMeasurementRequest).toHaveBeenCalledExactlyOnceWith(1)
    })

    it('takes the pin away from a USER when someone else was first', async () => {
        vi.mocked(acceptMeasurementRequest).mockRejectedValue(new ApiError(409))
        vi.mocked(getMeasurementRequest).mockRejectedValue(new ApiError(404))
        const user = renderMap('/karta?uppdrag=1')
        const sheet = await requestSheet()
        onServer = [mine]

        await user.click(within(sheet).getByRole('button', { name: 'Ta uppdraget' }))

        expect(await screen.findByRole('alert')).toHaveTextContent('Uppdraget kunde inte tas')
        expect(screen.queryByRole('button', { name: FREE_PIN })).not.toBeInTheDocument()
        expect(await areaSheet()).toBeInTheDocument()
    })

    it('keeps the request open and can try again without an answer', async () => {
        vi.mocked(acceptMeasurementRequest).mockRejectedValueOnce(new TypeError('Failed to fetch'))
        const user = renderMap('/karta?uppdrag=1')
        const sheet = await requestSheet()

        await user.click(within(sheet).getByRole('button', { name: 'Ta uppdraget' }))
        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent('Vi vet inte om du fick uppdraget')
        expect(within(sheet).getByRole('button', { name: 'Ta uppdraget' })).toBeInTheDocument()

        await user.click(within(alert).getByRole('button', { name: 'Försök igen' }))
        expect(await within(sheet).findByRole('link', { name: 'Utför mätning' })).toBeInTheDocument()
    })
})

describe('MapPage districts', () => {
    it("shows the user's own district and its requests", async () => {
        renderMap()
        await findPin(FREE_PIN)

        const sheet = await areaSheet()
        expect(within(sheet).getByRole('link', { name: /Mät på bron\./ })).toHaveAttribute('href', '/forfragningar/1')
        expect(within(sheet).getByRole('link', { name: 'Ny mätning' })).toHaveAttribute('href', '/rapport/ny')
    })

    it('shows the district chosen in the search, also when a request is open', async () => {
        const user = renderMap('/karta?uppdrag=1')
        await requestSheet()

        await user.type(screen.getByRole('combobox', { name: 'Sök efter område' }), 'hortlax')
        await user.click(screen.getByRole('option', { name: /Hortlax/ }))

        const sheet = await screen.findByRole('region', { name: /^Område .*Hortlax/ })
        expect(screen.queryByRole('region', { name: 'Uppdrag' })).not.toBeInTheDocument()
        await waitFor(() => expect(within(sheet).getByRole('heading', { level: 2 })).toHaveFocus())
    })

    it('collapses to the name of the district and opens again', async () => {
        const user = renderMap()
        const sheet = await areaSheet()

        await user.click(within(sheet).getByRole('button', { name: 'Stäng' }))
        const peek = within(sheet).getByRole('button', { name: /Visa mätningar/ })
        await waitFor(() => expect(peek).toHaveFocus())

        await user.click(peek)
        expect(within(sheet).getByRole('button', { name: 'Stäng' })).toBeInTheDocument()
    })

    it('lets only AGENT and ADMIN ask for a measurement or ask the AI', async () => {
        renderMap()
        await areaSheet()
        expect(screen.queryByRole('button', { name: 'Ny förfrågan' })).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Öppna AI-chatt' })).not.toBeInTheDocument()

        for (const role of ['AGENT', 'ADMIN'] as const) {
            act(() => signIn(role))
            expect(screen.getByRole('button', { name: 'Ny förfrågan' })).toBeInTheDocument()
            expect(screen.getByRole('button', { name: 'Öppna AI-chatt' })).toBeInTheDocument()
        }
    })

    it('starts a new request at a place on the map', async () => {
        signIn('AGENT')
        const user = renderMap()
        await areaSheet()

        await user.click(screen.getByRole('button', { name: 'Ny förfrågan' }))
        // The map is centred on the user.
        expect(screen.getByText(/Ny förfrågan på \{"latitude":65\.3\d*,"longitude":21\.4\d*\}/)).toBeInTheDocument()
    })
})

describe('MapPage without a position', () => {
    it('explains how to turn location on, and still shows the map and a district', async () => {
        locate({ status: 'denied', position: null, accuracy: null })
        const user = renderMap()

        const sheet = await areaSheet()
        expect(within(sheet).getByText('Platsåtkomst är avstängd')).toBeInTheDocument()
        expect(within(sheet).getByText(/välj Behörigheter och tillåt Plats/)).toBeInTheDocument()
        expect(await findPin(FREE_PIN)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Centrera kartan på min position' })).toBeDisabled()

        await user.click(within(sheet).getByRole('button', { name: 'Försök igen' }))
        expect(retryLocation).toHaveBeenCalledOnce()
    })

    it('says that the position is being fetched', () => {
        locate({ status: 'loading', position: null, accuracy: null })
        renderMap()

        expect(screen.getByText('Hämtar din position…')).toBeInTheDocument()
    })

    it('lets a user outside every district dismiss the card and go on', async () => {
        locate({ position: AT_SEA })
        const user = renderMap()

        expect(await screen.findByRole('heading', { name: 'Du är utanför ditt område' })).toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'Avbryt' }))

        expect(screen.queryByText('Du är utanför ditt område')).not.toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Ny mätning' })).toBeInTheDocument()
    })
})

describe('MapPage errors', () => {
    it('can load the requests again after a failure', async () => {
        vi.mocked(listAllMeasurementRequests).mockRejectedValueOnce(new ApiError(503))
        const user = renderMap()

        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent('Uppdragen kunde inte hämtas')
        await user.click(within(alert).getByRole('button', { name: 'Försök igen' }))

        expect(await findPin(FREE_PIN)).toBeInTheDocument()
        expect(screen.queryByText('Uppdragen kunde inte hämtas')).not.toBeInTheDocument()
    })

    it('can load the measurements again after a failure, and keeps the requests', async () => {
        vi.mocked(listAllReports).mockRejectedValue(new ApiError(503))
        const user = renderMap()

        const sheet = await areaSheet()
        const alert = await within(sheet).findByRole('alert')
        expect(alert).toHaveTextContent('Tjänsten är tillfälligt otillgänglig.')
        expect(within(sheet).queryByText('Inga mätningar här ännu')).not.toBeInTheDocument()
        expect(await findPin(FREE_PIN)).toBeInTheDocument()

        vi.mocked(listAllReports).mockResolvedValue([report])
        await user.click(within(alert).getByRole('button', { name: 'Försök igen' }))
        expect(await within(sheet).findByRole('link', { name: /12 cm · Packad snö/ })).toBeInTheDocument()
    })

    it('keeps the old position when it cannot be updated, and says so', async () => {
        locate({ status: 'unavailable', stale: true })
        const user = renderMap()

        const alert = await screen.findByText('Vi kunde inte uppdatera din position. Försök igen.')
        expect(await areaSheet()).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Centrera kartan på min position' })).toBeEnabled()
        await user.click(within(alert.closest<HTMLElement>('[role="alert"]')!).getByRole('button', { name: 'Försök igen' }))
        expect(retryLocation).toHaveBeenCalledOnce()
    })
})
