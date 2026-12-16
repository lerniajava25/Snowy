import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken, setCurrentUser } from '../auth/session'
import { ApiError } from '../services/api'
import { confirmReportSurface, deleteReport, getReport, getReportImage, updateReport } from '../services/reports'
import type { ReportResponse, Role } from '../types/api'
import ReportPage from './ReportPage'

vi.mock('../services/reports')
// Leaflet is not what is tested here.
vi.mock('../components/report/LocationMap', () => ({ default: () => null }))

const MY_ID = 7

function report(overrides: Partial<ReportResponse> = {}): ReportResponse {
    return {
        id: 41,
        organizationId: 1,
        userId: MY_ID,
        latitude: 65.3172,
        longitude: 21.4794,
        snowDepthCm: 12,
        description: 'Vid bron',
        surfaceType: 'PACKED_SNOW',
        confirmedAt: '2026-12-15T08:00:05Z',
        aiStatus: 'COMPLETED',
        aiSurfaceType: 'ICE',
        aiAnalysis: 'Vägen ser isig ut.',
        aiModel: 'test',
        aiAnalyzedAt: '2026-12-15T08:00:03Z',
        editedAt: null,
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:05Z',
        version: 2,
        ...overrides,
    }
}

const own = report()
const colleagues = report({ userId: 20 })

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

function BoardStandIn() {
    const { search, state } = useLocation()
    return (
        <p>
            Uppdrag {search} {state?.notice}
        </p>
    )
}

function renderPage(path = '/rapporter/41') {
    const user = userEvent.setup()
    render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/rapporter/:id" element={<ReportPage />} />
                <Route path="/rapporter/:id/forfragan" element={<p>Be om ny mätning här</p>} />
                <Route path="/forfragningar" element={<BoardStandIn />} />
            </Routes>
        </MemoryRouter>,
    )
    return user
}

const loaded = () => screen.findByRole('region', { name: 'Mätningen' })
const actions = () => screen.getAllByRole('button').map((button) => button.textContent)

// Opens the dialog and confirms it.
async function remove(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: 'Ta bort mätning' }))
    const dialog = screen.getByRole('dialog', { name: 'Ta bort mätning?' })
    await user.click(within(dialog).getByRole('button', { name: 'Ta bort' }))
}

async function openEditForm(user: ReturnType<typeof userEvent.setup>) {
    await loaded()
    await user.click(screen.getByRole('button', { name: 'Redigera' }))
    // Opening moves focus to the title a frame later; typing before that would lose it.
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Redigera mätning' })).toHaveFocus())
}

beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(getReport).mockResolvedValue(own)
    vi.mocked(getReportImage).mockResolvedValue('blob:test-photo')
    signIn('USER')
})

describe('ReportPage loading', () => {
    it('shows what the reporter entered, never the AI result', async () => {
        renderPage()
        const card = await loaded()

        expect(within(card).getByText('Packad snö')).toBeInTheDocument()
        expect(within(card).getByText('12 cm')).toBeInTheDocument()
        expect(within(card).getByText('Vid bron')).toBeInTheDocument()
        expect(screen.queryByText('Is')).not.toBeInTheDocument()
        expect(screen.queryByText(/isig/)).not.toBeInTheDocument()
    })

    it('says when the surface is not confirmed', async () => {
        vi.mocked(getReport).mockResolvedValue(report({ surfaceType: null, confirmedAt: null }))
        renderPage()

        expect(within(await loaded()).getByText('Väglag ej bekräftat')).toBeInTheDocument()
    })

    it('shows the measurement also when its photo cannot be loaded', async () => {
        vi.mocked(getReportImage).mockRejectedValue(new ApiError(503))
        renderPage()

        expect(within(await loaded()).getByText('12 cm')).toBeInTheDocument()
        expect(screen.queryByText('Mätningen kunde inte hämtas')).not.toBeInTheDocument()
    })

    it('shows a measurement that does not exist as unavailable', async () => {
        vi.mocked(getReport).mockRejectedValue(new ApiError(404))
        renderPage()

        expect(await screen.findByText('Mätningen finns inte eller är inte tillgänglig')).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Till Uppdrag' })).toBeInTheDocument()
    })

    it('can try again after a failed load', async () => {
        vi.mocked(getReport).mockRejectedValueOnce(new ApiError(503))
        const user = renderPage()

        expect(await screen.findByRole('alert')).toHaveTextContent('Mätningen kunde inte hämtas')
        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        expect(await loaded()).toBeInTheDocument()
    })
})

describe('ReportPage actions per role', () => {
    const EDIT = 'Redigera'
    const IMAGE = 'Byt bild'
    const REQUEST = 'Be om ny mätning'
    const DELETE = 'Ta bort mätning'

    it.each([
        { role: 'USER', whose: 'their own', current: own, expected: [EDIT] },
        { role: 'USER', whose: "a colleague's", current: colleagues, expected: [] },
        { role: 'AGENT', whose: 'their own', current: own, expected: [EDIT, IMAGE, REQUEST] },
        { role: 'AGENT', whose: "a colleague's", current: colleagues, expected: [REQUEST] },
        { role: 'ADMIN', whose: 'their own', current: own, expected: [EDIT, IMAGE, REQUEST, DELETE] },
        { role: 'ADMIN', whose: "a colleague's", current: colleagues, expected: [IMAGE, REQUEST, DELETE] },
    ] as const)('gives $role the right actions on $whose measurement', async ({ role, current, expected }) => {
        signIn(role)
        vi.mocked(getReport).mockResolvedValue(current)
        renderPage()
        await loaded()

        const all = [EDIT, IMAGE, REQUEST, DELETE]
        expect(actions().filter((name) => all.includes(name ?? ''))).toEqual(expected)
    })
})

describe('ReportPage deleting', () => {
    beforeEach(() => {
        signIn('ADMIN')
        vi.mocked(getReport).mockResolvedValue(colleagues)
    })

    it('asks first, then deletes and goes to the list', async () => {
        vi.mocked(deleteReport).mockResolvedValue()
        const user = renderPage()
        await loaded()

        await user.click(screen.getByRole('button', { name: 'Ta bort mätning' }))
        expect(deleteReport).not.toHaveBeenCalled()
        await user.click(screen.getByRole('button', { name: 'Ta bort' }))

        expect(await screen.findByText('Uppdrag ?visa=alla&status=klara deleted')).toBeInTheDocument()
        expect(deleteReport).toHaveBeenCalledExactlyOnceWith(41, 2)
    })

    it('deletes nothing when the user changes their mind', async () => {
        const user = renderPage()
        await loaded()

        await user.click(screen.getByRole('button', { name: 'Ta bort mätning' }))
        await user.click(screen.getByRole('button', { name: 'Avbryt' }))

        expect(deleteReport).not.toHaveBeenCalled()
        await waitFor(() => expect(screen.getByRole('button', { name: 'Ta bort mätning' })).toHaveFocus())
    })

    it('shows the new version instead of deleting when someone has changed it', async () => {
        vi.mocked(deleteReport).mockRejectedValueOnce(new ApiError(409)).mockResolvedValueOnce()
        const user = renderPage()
        await loaded()
        vi.mocked(getReport).mockResolvedValue({ ...colleagues, snowDepthCm: 20, version: 3 })

        await remove(user)

        expect(await screen.findByRole('alert')).toHaveTextContent('Mätningen har ändrats av någon annan.')
        expect(screen.getByText('20 cm')).toBeInTheDocument()
        // Never repeated by itself, and not offered as a retry either.
        expect(deleteReport).toHaveBeenCalledTimes(1)
        expect(screen.queryByRole('button', { name: 'Försök igen' })).not.toBeInTheDocument()

        await remove(user)
        expect(deleteReport).toHaveBeenLastCalledWith(41, 3)
    })

    it('does not claim that it failed when the answer was lost', async () => {
        vi.mocked(deleteReport)
            .mockRejectedValueOnce(new TypeError('Failed to fetch'))
            .mockRejectedValueOnce(new ApiError(404))
        const user = renderPage()
        await loaded()

        await remove(user)
        expect(await screen.findByRole('alert')).toHaveTextContent('Vi vet inte om mätningen togs bort')

        // It was deleted after all.
        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        expect(await screen.findByText('Mätningen finns inte eller är inte tillgänglig')).toBeInTheDocument()
    })

    it('keeps the measurement and can try again when the server refuses', async () => {
        vi.mocked(deleteReport).mockRejectedValue(new ApiError(503))
        const user = renderPage()
        await loaded()

        await remove(user)

        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent('Mätningen togs inte bort')
        await waitFor(() => expect(alert).toHaveFocus())
        expect(screen.getByRole('region', { name: 'Mätningen' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Försök igen' })).toBeInTheDocument()
    })
})

describe('ReportPage editing', () => {
    const depth = () => screen.getByRole('textbox', { name: /Snödjup/ })

    async function typeDepth(user: ReturnType<typeof userEvent.setup>, text: string) {
        await user.clear(depth())
        await user.type(depth(), text)
    }

    it('sends only what was changed, and the surface on its own', async () => {
        vi.mocked(updateReport).mockResolvedValue(report({ snowDepthCm: 15, version: 3 }))
        vi.mocked(confirmReportSurface).mockResolvedValue(
            report({ snowDepthCm: 15, surfaceType: 'SLUSH', version: 4 }),
        )
        const user = renderPage()
        await openEditForm(user)
        expect(screen.getByRole('button', { name: 'Spara' })).toBeDisabled()

        await typeDepth(user, '15')
        await user.click(screen.getByRole('radio', { name: 'Slask' }))
        await user.click(screen.getByRole('button', { name: 'Spara' }))

        expect(await screen.findByText('Ändringarna är sparade.')).toBeInTheDocument()
        expect(updateReport).toHaveBeenCalledExactlyOnceWith(41, { version: 2, snowDepthCm: 15 })
        expect(confirmReportSurface).toHaveBeenCalledExactlyOnceWith(41, { version: 3, surfaceType: 'SLUSH' })
        expect(screen.getByText('15 cm')).toBeInTheDocument()
        expect(screen.getByText('Slask')).toBeInTheDocument()
    })

    it('says which part was saved, and sends only the rest again', async () => {
        vi.mocked(updateReport).mockResolvedValue(report({ snowDepthCm: 15, version: 3 }))
        vi.mocked(confirmReportSurface)
            .mockRejectedValueOnce(new ApiError(503))
            .mockResolvedValueOnce(report({ snowDepthCm: 15, surfaceType: 'SLUSH', version: 4 }))
        const user = renderPage()
        await openEditForm(user)
        await typeDepth(user, '15')
        await user.click(screen.getByRole('radio', { name: 'Slask' }))

        await user.click(screen.getByRole('button', { name: 'Spara' }))

        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent('Väglaget sparades inte')
        expect(alert).toHaveTextContent('Snödjup sparades.')
        expect(screen.getByRole('radio', { name: 'Slask' })).toBeChecked()

        await user.click(screen.getByRole('button', { name: 'Spara igen' }))
        expect(await screen.findByText('Ändringarna är sparade.')).toBeInTheDocument()
        expect(updateReport).toHaveBeenCalledTimes(1)
        expect(confirmReportSurface).toHaveBeenCalledTimes(2)
        expect(confirmReportSurface).toHaveBeenNthCalledWith(2, 41, { version: 3, surfaceType: 'SLUSH' })
    })

    it("keeps the user's change and takes the other one when someone else has changed the report", async () => {
        vi.mocked(updateReport).mockRejectedValueOnce(new ApiError(409))
        const user = renderPage()
        await openEditForm(user)
        vi.mocked(getReport).mockResolvedValue(report({ description: 'Norr om bron', version: 3 }))

        await typeDepth(user, '15')
        await user.click(screen.getByRole('button', { name: 'Spara' }))

        expect(await screen.findByRole('alert')).toHaveTextContent('Dina ändringar är kvar.')
        expect(depth()).toHaveValue('15')
        expect(screen.getByRole('textbox', { name: 'Kommentar' })).toHaveValue('Norr om bron')

        vi.mocked(updateReport).mockResolvedValueOnce(
            report({ snowDepthCm: 15, description: 'Norr om bron', version: 4 }),
        )
        await user.click(screen.getByRole('button', { name: 'Spara igen' }))
        expect(await screen.findByText('Ändringarna är sparade.')).toBeInTheDocument()
        expect(updateReport).toHaveBeenLastCalledWith(41, { version: 3, snowDepthCm: 15 })
    })

    it('does not send a depth that is not a whole number', async () => {
        const user = renderPage()
        await openEditForm(user)

        await typeDepth(user, '-3')
        await user.click(screen.getByRole('button', { name: 'Spara' }))

        expect(depth()).toBeInvalid()
        expect(updateReport).not.toHaveBeenCalled()
    })

    it('drops the changes with Avbryt', async () => {
        const user = renderPage()
        await openEditForm(user)

        await typeDepth(user, '15')
        await user.click(screen.getByRole('button', { name: 'Avbryt' }))

        expect(within(await loaded()).getByText('12 cm')).toBeInTheDocument()
        expect(updateReport).not.toHaveBeenCalled()
    })
})
