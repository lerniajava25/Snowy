import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../services/api'
import { listAllReports } from '../services/reports'
import type { Id, ReportResponse } from '../types/api'
import RegionReportsPage from './RegionReportsPage'

vi.mock('../services/reports')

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

function BoardStandIn() {
    return <p>Uppdrag {useLocation().search}</p>
}

function renderPage(path = '/rapporter?omrade=pitea-stadsdistrikt') {
    const user = userEvent.setup()
    render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/rapporter" element={<RegionReportsPage />} />
                <Route path="/forfragningar" element={<BoardStandIn />} />
            </Routes>
        </MemoryRouter>,
    )
    return user
}

beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(listAllReports).mockResolvedValue([])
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
        expect(screen.getByText('Underlag ej bekräftat')).toBeInTheDocument()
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
