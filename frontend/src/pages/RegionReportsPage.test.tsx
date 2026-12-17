import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken, setCurrentUser } from '../auth/session'
import { useMeasurementRequestsLoader } from '../hooks/useMeasurementRequests'
import { ApiError } from '../services/api'
import { listAllMeasurementRequests } from '../services/measurementRequests'
import { listAllReports } from '../services/reports'
import type { Id, MeasurementRequestResponse, ReportResponse } from '../types/api'
import RegionReportsPage from './RegionReportsPage'

vi.mock('../services/reports')
vi.mock('../services/measurementRequests')

// Piteå centre, inside "Piteå stadsdistrikt", and a point in the sea outside every district.
const INSIDE = { latitude: 65.3172, longitude: 21.4794 }
const AT_SEA = { latitude: 64.9, longitude: 22.6 }

function report(id: Id, overrides: Partial<ReportResponse> = {}): ReportResponse {
    return {
        id,
        organizationId: 1,
        userId: 7,
        ...INSIDE,
        snowDepthCm: 12,
        description: null,
        surfaceType: 'PACKED_SNOW',
        confirmedAt: '2026-12-01T10:00:05Z',
        aiStatus: 'COMPLETED',
        aiSurfaceType: 'ICE',
        aiAnalysis: null,
        aiModel: null,
        aiAnalyzedAt: '2026-12-01T10:00:03Z',
        editedAt: null,
        createdAt: '2025-12-01T10:00:00Z',
        updatedAt: '2025-12-01T10:00:05Z',
        version: 2,
        ...overrides,
    }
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
        ...INSIDE,
        message,
        status: 'PENDING',
        createdAt: '2025-12-01T10:00:00Z',
        updatedAt: '2025-12-01T10:00:00Z',
        completedAt: null,
        ...overrides,
    }
}

function signIn() {
    setAccessToken('test-token')
    setCurrentUser({
        id: 7,
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'Testsson',
        role: 'AGENT',
        organization: { id: 1, name: 'Piteå kommun' },
    })
}

// The list of requests is loaded by AppLayout, which is not part of these tests.
function Page() {
    useMeasurementRequestsLoader()
    return <RegionReportsPage />
}

function BoardStandIn() {
    return <p>Uppdrag {useLocation().search}</p>
}

function renderPage(path = '/rapporter?omrade=pitea-stadsdistrikt') {
    const user = userEvent.setup()
    render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/rapporter" element={<Page />} />
                <Route path="/forfragningar" element={<BoardStandIn />} />
            </Routes>
        </MemoryRouter>,
    )
    return user
}

beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(listAllReports).mockResolvedValue([])
    vi.mocked(listAllMeasurementRequests).mockResolvedValue([])
})

describe('RegionReportsPage', () => {
    it('lists the measurements of the district by day, newest first', async () => {
        vi.mocked(listAllReports).mockResolvedValue([
            report(3, { createdAt: '2025-12-03T12:00:00Z' }),
            report(2, { createdAt: '2025-12-03T10:00:00Z' }),
            report(1, { createdAt: '2025-12-01T10:00:00Z' }),
        ])
        renderPage()

        const links = await screen.findAllByRole('link', { name: /12 cm/ })
        expect(links.map((link) => link.getAttribute('href'))).toEqual(['/rapporter/3', '/rapporter/2', '/rapporter/1'])
        expect(screen.getByRole('heading', { name: 'Piteå stadsdistrikt' })).toBeInTheDocument()
        expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(2)
        // The page shows the server's order, so it has to ask for the newest first.
        expect(listAllReports).toHaveBeenCalledWith(
            expect.objectContaining({ sort: 'createdAt,desc' }),
            expect.any(AbortSignal),
        )
    })

    it('leaves out measurements outside the district, and never shows the AI suggestion', async () => {
        vi.mocked(listAllReports).mockResolvedValue([
            report(1, { surfaceType: null, confirmedAt: null }),
            // The server answers for the box around the district.
            report(2, AT_SEA),
        ])
        renderPage()

        expect(await screen.findByRole('link')).toHaveAttribute('href', '/rapporter/1')
        expect(screen.getByText('Väglag okänt')).toBeInTheDocument()
        expect(screen.queryByText('Is')).not.toBeInTheDocument()
    })

    it('explains an empty district and what to do', async () => {
        renderPage()

        expect(await screen.findByText('Inga mätningar här ännu')).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Ny mätning' })).toHaveAttribute('href', '/rapport/ny')
    })

    it.each([
        { path: '/rapporter', search: '?status=klara' },
        { path: '/rapporter?visa=alla', search: '?visa=alla&status=klara' },
        { path: '/rapporter?omrade=finns-inte', search: '?status=klara' },
    ])('sends the old address $path on to Uppdrag', ({ path, search }) => {
        renderPage(path)

        expect(screen.getByText(`Uppdrag ${search}`)).toBeInTheDocument()
        expect(listAllReports).not.toHaveBeenCalled()
    })

    it('says that the measurements are loading', () => {
        vi.mocked(listAllReports).mockReturnValue(new Promise(() => {}))
        renderPage()

        expect(screen.getByRole('status')).toHaveTextContent('Hämtar mätningar…')
    })

    it.each([
        { name: 'the server fails', error: new ApiError(500) },
        { name: 'there is no connection', error: new TypeError('Failed to fetch') },
    ])('can load again when $name, and does not claim that there are none', async ({ error }) => {
        vi.mocked(listAllReports).mockRejectedValueOnce(error).mockResolvedValueOnce([report(1)])
        const user = renderPage()

        expect(await screen.findByRole('alert')).toBeInTheDocument()
        expect(screen.queryByText('Inga mätningar här ännu')).not.toBeInTheDocument()

        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        expect(await screen.findByRole('link', { name: /12 cm/ })).toBeInTheDocument()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
})

describe('RegionReportsPage requests', () => {
    beforeEach(() => {
        signIn()
        vi.mocked(listAllReports).mockResolvedValue([report(1)])
    })

    const requestsSection = () => screen.getByRole('region', { name: 'Öppna uppdrag' })

    it('lists every open request in the district, newest first, above the measurements', async () => {
        vi.mocked(listAllMeasurementRequests).mockResolvedValue([
            request(1, 'Äldst', { createdAt: '2025-12-01T08:00:00Z' }),
            request(2, 'Nyast', { createdAt: '2025-12-04T08:00:00Z', status: 'IN_PROGRESS', assignedTo: 7 }),
            request(3, 'Mitten', { createdAt: '2025-12-02T08:00:00Z' }),
            request(4, 'Näst nyast', { createdAt: '2025-12-03T08:00:00Z' }),
            request(5, 'Klar', { status: 'COMPLETED' }),
            request(6, 'Till havs', AT_SEA),
        ])
        renderPage()

        await screen.findByRole('region', { name: 'Öppna uppdrag' })
        const links = within(requestsSection()).getAllByRole('link')
        expect(links.map((link) => link.getAttribute('href'))).toEqual([
            '/forfragningar/2',
            '/forfragningar/4',
            '/forfragningar/3',
            '/forfragningar/1',
        ])
        expect(links[0]).toHaveAccessibleName(/^Uppdrag, pågår: Nyast, /)
        expect(links[1]).toHaveAccessibleName(/^Uppdrag, väntar: Näst nyast, /)
        const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
        expect(headings).toEqual(['Öppna uppdrag', 'Mätningar från Piteå stadsdistrikt'])
        expect(await screen.findByRole('link', { name: /12 cm/ })).toBeInTheDocument()
    })

    it('has no requests section when the district has no open requests', async () => {
        vi.mocked(listAllMeasurementRequests).mockResolvedValue([
            request(5, 'Klar', { status: 'COMPLETED' }),
            request(6, 'Till havs', AT_SEA),
        ])
        renderPage()

        expect(await screen.findByRole('link', { name: /12 cm/ })).toBeInTheDocument()
        await waitFor(() => expect(listAllMeasurementRequests).toHaveBeenCalled())
        expect(screen.queryByRole('region', { name: 'Öppna uppdrag' })).not.toBeInTheDocument()
        expect(screen.queryByText('Klar')).not.toBeInTheDocument()
    })

    it('still shows the measurements when the requests fail to load, and can load them again', async () => {
        vi.mocked(listAllMeasurementRequests)
            .mockRejectedValueOnce(new ApiError(503))
            .mockResolvedValueOnce([request(1, 'Mät på bron.')])
        const user = renderPage()

        expect(await screen.findByRole('alert')).toBeInTheDocument()
        expect(await screen.findByRole('link', { name: /12 cm/ })).toBeInTheDocument()

        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        expect(await screen.findByRole('link', { name: /Mät på bron\./ })).toBeInTheDocument()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
})
