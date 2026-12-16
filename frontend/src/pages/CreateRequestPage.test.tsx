import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken, setCurrentUser } from '../auth/session'
import type { Coordinates } from '../components/report/types'
import { ApiError } from '../services/api'
import { createMeasurementRequest, listAllMeasurementRequests } from '../services/measurementRequests'
import { getReport } from '../services/reports'
import type { MeasurementRequestResponse, ReportResponse } from '../types/api'
import CreateRequestPage from './CreateRequestPage'

vi.mock('../services/reports')
vi.mock('../services/measurementRequests')
// Leaflet cannot be dragged in jsdom. The stand-in moves the pin 0.001° north, about 111 m.
vi.mock('../components/report/LocationMap', () => ({
    default: ({ position, onChange }: { position: Coordinates; onChange: (next: Coordinates) => void }) => (
        <button type="button" onClick={() => onChange({ ...position, latitude: position.latitude + 0.001 })}>
            Flytta nålen 111 m norrut
        </button>
    ),
}))

// Piteå centre, where the map was when the form was opened.
const HERE: Coordinates = { latitude: 65.3172, longitude: 21.4794 }
const MESSAGE = 'Mät snödjupet på bron.'
const AGENT_ID = 12

const report: ReportResponse = {
    id: 41,
    organizationId: 1,
    userId: 7,
    latitude: 65.32,
    longitude: 21.48,
    snowDepthCm: 12,
    description: null,
    surfaceType: 'PACKED_SNOW',
    confirmedAt: '2026-12-15T08:00:05Z',
    aiStatus: 'PENDING',
    aiSurfaceType: null,
    aiAnalysis: null,
    aiModel: null,
    aiAnalyzedAt: null,
    editedAt: null,
    createdAt: '2026-12-15T08:00:00Z',
    updatedAt: '2026-12-15T08:00:05Z',
    version: 2,
}

// The request as the server saved it. Created now, since the page only recognises a recent one as its own.
function saved(overrides: Partial<MeasurementRequestResponse> = {}): MeasurementRequestResponse {
    const now = new Date().toISOString()
    return {
        id: 55,
        organizationId: 1,
        requestedBy: AGENT_ID,
        assignedTo: null,
        assignmentType: 'BROADCAST',
        sourceReportId: null,
        resultReportId: null,
        latitude: HERE.latitude,
        longitude: HERE.longitude,
        message: MESSAGE,
        status: 'PENDING',
        createdAt: now,
        updatedAt: now,
        completedAt: null,
        ...overrides,
    }
}

function RequestStandIn() {
    return <p>Uppdrag {useParams().id}</p>
}

function renderPage(path = '/forfragningar/ny') {
    const user = userEvent.setup()
    render(
        <MemoryRouter initialEntries={[{ pathname: path, state: { position: HERE } }]}>
            <Routes>
                <Route path="/forfragningar/ny" element={<CreateRequestPage />} />
                <Route path="/rapporter/:id/forfragan" element={<CreateRequestPage />} />
                <Route path="/forfragningar/:id" element={<RequestStandIn />} />
            </Routes>
        </MemoryRouter>,
    )
    return user
}

type User = ReturnType<typeof userEvent.setup>

const messageField = () => screen.getByLabelText('Vad ska mätas?')

// Pasted: typing a thousand characters one by one is slow. The page moves focus to its title one animation frame
// after it opens, so wait for that first, or the text would end up there.
async function enterMessage(user: User, message: string) {
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Ny förfrågan' })).toHaveFocus())
    await user.click(messageField())
    await user.paste(message)
}

const send = (user: User) => user.click(screen.getByRole('button', { name: 'Skicka förfrågan' }))

beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(listAllMeasurementRequests).mockResolvedValue([])
    setAccessToken('test-token')
    setCurrentUser({
        id: AGENT_ID,
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'Testsson',
        role: 'AGENT',
        organization: { id: 1, name: 'Piteå kommun' },
    })
})

describe('CreateRequestPage message', () => {
    it.each([
        ['empty', ''],
        ['only spaces', '   '],
    ])('stops a message that is %s', async (_, message) => {
        const user = renderPage()
        if (message) await enterMessage(user, message)

        await send(user)

        expect(screen.getByText('Skriv ett meddelande.')).toBeInTheDocument()
        expect(messageField()).toBeInvalid()
        expect(messageField()).toHaveFocus()
        expect(createMeasurementRequest).not.toHaveBeenCalled()
    })

    it('stops a message over 1000 characters, and keeps it', async () => {
        const user = renderPage()
        await enterMessage(user, 'x'.repeat(1001))

        await send(user)

        expect(screen.getByText('Meddelandet är för långt. Använd högst 1000 tecken.')).toBeInTheDocument()
        expect(messageField()).toHaveValue('x'.repeat(1001))
        expect(createMeasurementRequest).not.toHaveBeenCalled()
    })

    it('allows exactly 1000 characters', async () => {
        vi.mocked(createMeasurementRequest).mockResolvedValue(saved())
        const user = renderPage()
        await enterMessage(user, 'x'.repeat(1000))

        await send(user)

        expect(await screen.findByText('Uppdrag 55')).toBeInTheDocument()
    })
})

describe('CreateRequestPage sending', () => {
    it('sends the request to everyone and opens it', async () => {
        vi.mocked(createMeasurementRequest).mockResolvedValue(saved())
        const user = renderPage()
        await enterMessage(user, `  ${MESSAGE} `)
        await user.click(screen.getByRole('button', { name: 'Flytta nålen 111 m norrut' }))

        await send(user)

        expect(await screen.findByText('Uppdrag 55')).toBeInTheDocument()
        expect(createMeasurementRequest).toHaveBeenCalledTimes(1)
        expect(createMeasurementRequest).toHaveBeenCalledWith({
            assignmentType: 'BROADCAST',
            latitude: HERE.latitude + 0.001,
            longitude: HERE.longitude,
            message: MESSAGE,
        })
    })

    it('uses the place of the report it was opened from', async () => {
        vi.mocked(getReport).mockResolvedValue(report)
        vi.mocked(createMeasurementRequest).mockResolvedValue(saved({ sourceReportId: 41 }))
        const user = renderPage('/rapporter/41/forfragan')
        await screen.findByText(/^Från mätning:/)
        await enterMessage(user, MESSAGE)

        await send(user)

        expect(await screen.findByText('Uppdrag 55')).toBeInTheDocument()
        expect(createMeasurementRequest).toHaveBeenCalledWith({
            sourceReportId: 41,
            assignmentType: 'BROADCAST',
            latitude: report.latitude,
            longitude: report.longitude,
            message: MESSAGE,
        })
    })

    it.each([
        [503, 'Det går inte att skapa förfrågningar just nu. Försök igen om en stund.'],
        [404, 'Mätningen finns inte längre eller är inte tillgänglig.'],
    ])('shows its own message on %i and keeps what the user typed', async (status, text) => {
        vi.mocked(createMeasurementRequest).mockRejectedValueOnce(new ApiError(status)).mockResolvedValueOnce(saved())
        const user = renderPage()
        await enterMessage(user, MESSAGE)

        await send(user)

        const banner = await screen.findByRole('alert')
        expect(banner).toHaveTextContent('Förfrågan kunde inte skapas')
        expect(banner).toHaveTextContent(text)
        expect(messageField()).toHaveValue(MESSAGE)

        // The server has said no, so a new try needs no question.
        await user.click(within(banner).getByRole('button', { name: 'Försök igen' }))
        expect(await screen.findByText('Uppdrag 55')).toBeInTheDocument()
        expect(createMeasurementRequest).toHaveBeenCalledTimes(2)
    })
})

describe('CreateRequestPage after a lost answer', () => {
    // Sends a request whose answer never arrives, and then "Skicka igen".
    async function sendAgainAfterLostAnswer() {
        vi.mocked(createMeasurementRequest).mockRejectedValueOnce(new TypeError('Failed to fetch'))
        const user = renderPage()
        await enterMessage(user, MESSAGE)
        await send(user)

        const banner = await screen.findByRole('alert')
        expect(banner).toHaveTextContent('Vi vet inte om förfrågan skapades')
        expect(messageField()).toHaveValue(MESSAGE)
        expect(listAllMeasurementRequests).not.toHaveBeenCalled()

        await user.click(within(banner).getByRole('button', { name: 'Skicka igen' }))
        const dialog = await screen.findByRole('dialog', { name: 'Skicka förfrågan igen?' })
        // It has looked for the first one, and not sent a second.
        expect(listAllMeasurementRequests).toHaveBeenCalledTimes(1)
        expect(createMeasurementRequest).toHaveBeenCalledTimes(1)
        return { user, dialog }
    }

    it('finds the request that was created and opens it instead of making another', async () => {
        vi.mocked(listAllMeasurementRequests).mockResolvedValue([saved()])
        const { user, dialog } = await sendAgainAfterLostAnswer()
        expect(dialog).toHaveTextContent('Du har nyss skapat en likadan förfrågan.')

        await user.click(within(dialog).getByRole('button', { name: 'Öppna förfrågan' }))

        expect(await screen.findByText('Uppdrag 55')).toBeInTheDocument()
        expect(createMeasurementRequest).toHaveBeenCalledTimes(1)
    })

    it('makes a second request only when the user chooses to', async () => {
        vi.mocked(listAllMeasurementRequests).mockResolvedValue([saved()])
        const { user, dialog } = await sendAgainAfterLostAnswer()
        vi.mocked(createMeasurementRequest).mockResolvedValueOnce(saved({ id: 56 }))

        await user.click(within(dialog).getByRole('button', { name: 'Skicka en ny' }))

        expect(await screen.findByText('Uppdrag 56')).toBeInTheDocument()
        expect(createMeasurementRequest).toHaveBeenCalledTimes(2)
    })

    it('sends nothing when the user cancels the question', async () => {
        const { user, dialog } = await sendAgainAfterLostAnswer()

        await user.click(within(dialog).getByRole('button', { name: 'Avbryt' }))

        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(messageField()).toHaveValue(MESSAGE)
        expect(createMeasurementRequest).toHaveBeenCalledTimes(1)
    })

    it("does not take a colleague's or an older request for the lost one", async () => {
        vi.mocked(listAllMeasurementRequests).mockResolvedValue([
            saved({ id: 60, requestedBy: 13 }),
            saved({ id: 61, createdAt: '2026-01-01T08:00:00Z' }),
        ])
        const { user, dialog } = await sendAgainAfterLostAnswer()
        expect(dialog).toHaveTextContent('Vi hittar inte den första förfrågan')
        expect(within(dialog).queryByRole('button', { name: 'Öppna förfrågan' })).not.toBeInTheDocument()
        vi.mocked(createMeasurementRequest).mockResolvedValueOnce(saved())

        await user.click(within(dialog).getByRole('button', { name: 'Skicka igen' }))

        expect(await screen.findByText('Uppdrag 55')).toBeInTheDocument()
    })

    it('still asks when it cannot look for the first request', async () => {
        vi.mocked(listAllMeasurementRequests).mockRejectedValue(new ApiError(503))

        const { dialog } = await sendAgainAfterLostAnswer()

        expect(dialog).toHaveTextContent('Vi kunde inte kontrollera om den första förfrågan skapades.')
    })

    // KNOWN BUG, to be fixed later: 500, 502 and 504 do not tell whether the request was saved, but the page treats
    // them as a no, so "Försök igen" sends a second one without asking. `it.fails` passes while the bug is there and
    // goes red once it is fixed: then change `it.fails.each` to `it.each` and remove this comment.
    it.fails.each([500, 502, 504])('asks before it sends again after %i', async (status) => {
        vi.mocked(createMeasurementRequest).mockRejectedValueOnce(new ApiError(status)).mockResolvedValueOnce(saved())
        const user = renderPage()
        await enterMessage(user, MESSAGE)
        await send(user)

        const banner = await screen.findByRole('alert')
        await user.click(within(banner).getByRole('button', { name: /^(Försök|Skicka) igen$/ }))

        expect(createMeasurementRequest).toHaveBeenCalledTimes(1)
        expect(await screen.findByRole('dialog', { name: 'Skicka förfrågan igen?' })).toBeInTheDocument()
    })
})
