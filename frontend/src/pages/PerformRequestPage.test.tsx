import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken, setCurrentUser } from '../auth/session'
import { ApiError } from '../services/api'
import { getMeasurementRequest } from '../services/measurementRequests'
import type { MeasurementRequestResponse } from '../types/api'
import PerformRequestPage from './PerformRequestPage'

vi.mock('../services/measurementRequests')
// The report flow has its own tests; here it only matters whether it opens, and for which request.
vi.mock('./NewReportPage', () => ({
    default: ({ measurementRequest }: { measurementRequest: MeasurementRequestResponse }) => (
        <p>Mät för uppdrag {measurementRequest.id}</p>
    ),
}))

const MY_ID = 7

function request(overrides: Partial<MeasurementRequestResponse> = {}): MeasurementRequestResponse {
    return {
        id: 9,
        organizationId: 1,
        requestedBy: 12,
        assignedTo: MY_ID,
        assignmentType: 'BROADCAST',
        sourceReportId: null,
        resultReportId: null,
        latitude: 65.3172,
        longitude: 21.4794,
        message: 'Mät på bron.',
        status: 'IN_PROGRESS',
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:00Z',
        completedAt: null,
        ...overrides,
    }
}

function renderPage(path = '/forfragningar/9/utfor') {
    const user = userEvent.setup()
    render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/forfragningar/:id/utfor" element={<PerformRequestPage />} />
            </Routes>
        </MemoryRouter>,
    )
    return user
}

beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getMeasurementRequest).mockResolvedValue(request())
    setAccessToken('test-token')
    setCurrentUser({
        id: MY_ID,
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'Testsson',
        role: 'USER',
        organization: { id: 1, name: 'Piteå kommun' },
    })
})

describe('PerformRequestPage', () => {
    it('opens the report flow for a request the user has taken', async () => {
        renderPage()

        expect(await screen.findByText('Mät för uppdrag 9')).toBeInTheDocument()
    })

    it.each([
        { name: 'nobody has taken', overrides: { status: 'PENDING', assignedTo: null } },
        { name: 'is assigned to the user but not accepted', overrides: { status: 'PENDING' } },
        { name: 'someone else has taken', overrides: { assignedTo: 20 } },
        { name: 'is completed', overrides: { status: 'COMPLETED', resultReportId: 41 } },
        { name: 'is cancelled', overrides: { status: 'CANCELLED' } },
    ] as const)('does not open it for a request that $name', async ({ overrides }) => {
        vi.mocked(getMeasurementRequest).mockResolvedValue(request(overrides))
        renderPage()

        expect(
            await screen.findByText('Mätningen kan inte utföras. Förfrågan måste pågå och vara tilldelad dig.'),
        ).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Till förfrågan' })).toHaveAttribute('href', '/forfragningar/9')
        expect(screen.queryByText('Mät för uppdrag 9')).not.toBeInTheDocument()
    })

    it('shows a request that does not exist as unavailable', async () => {
        vi.mocked(getMeasurementRequest).mockRejectedValue(new ApiError(404))
        renderPage()

        expect(await screen.findByText('Förfrågan finns inte eller är inte tillgänglig')).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Till Uppdrag' })).toHaveAttribute('href', '/forfragningar')
    })

    it('can try again after a failed load', async () => {
        vi.mocked(getMeasurementRequest).mockRejectedValueOnce(new ApiError(503))
        const user = renderPage()

        expect(await screen.findByRole('alert')).toHaveTextContent('Förfrågan kunde inte hämtas')
        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        expect(await screen.findByText('Mät för uppdrag 9')).toBeInTheDocument()
    })
})
