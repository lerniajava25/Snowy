import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken, setCurrentUser } from '../auth/session'
import type { Coordinates } from '../components/report/types'
import { ApiError } from '../services/api'
import { completeMeasurementRequest, listAllMeasurementRequests } from '../services/measurementRequests'
import { confirmReportSurface, createReport, getReport } from '../services/reports'
import type { MeasurementRequestResponse, ReportResponse, Role } from '../types/api'
import NewReportPage from './NewReportPage'

// Piteå centre, inside "Piteå stadsdistrikt".
const HERE: Coordinates = { latitude: 65.3172, longitude: 21.4794 }

// What the device reports as its position; set per test.
const geolocation = vi.hoisted(() => ({
    current: {
        status: 'ok' as const,
        position: null as Coordinates | null,
        accuracy: 5 as number | null,
        stale: false,
        retry: undefined,
    },
}))

vi.mock('../services/reports')
vi.mock('../services/measurementRequests')
// The real hook reads navigator.geolocation once, when the module loads.
vi.mock('../hooks/useGeolocation', () => ({ useGeolocation: () => geolocation.current }))
// jsdom has no canvas to resize the photo with: the file is used as it is.
vi.mock('../utils/image', () => ({
    ACCEPTED_IMAGE_TYPES: ['image/jpeg', 'image/png', 'image/webp'],
    toResizedJpeg: vi.fn(async (file: File) => file),
}))
// Leaflet cannot be dragged in jsdom. The stand-in moves the pin 0.001° north, about 111 m.
vi.mock('../components/report/LocationMap', () => ({
    default: ({ position, onChange }: { position: Coordinates; onChange: (next: Coordinates) => void }) => (
        <button type="button" onClick={() => onChange({ ...position, latitude: position.latitude + 0.001 })}>
            Flytta nålen 111 m norrut
        </button>
    ),
}))

function savedReport(overrides: Partial<ReportResponse> = {}): ReportResponse {
    return {
        id: 41,
        organizationId: 1,
        userId: 7,
        latitude: HERE.latitude,
        longitude: HERE.longitude,
        snowDepthCm: 12,
        description: null,
        surfaceType: null,
        confirmedAt: null,
        aiStatus: 'PENDING',
        aiSurfaceType: null,
        aiAnalysis: null,
        aiModel: null,
        aiAnalyzedAt: null,
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:00Z',
        version: 1,
        ...overrides,
    }
}

const confirmed = (overrides: Partial<ReportResponse> = {}) =>
    savedReport({ surfaceType: 'PACKED_SNOW', confirmedAt: '2026-12-15T08:00:05Z', version: 2, ...overrides })

const uppdrag: MeasurementRequestResponse = {
    id: 9,
    organizationId: 1,
    requestedBy: 12,
    assignedTo: 7,
    assignmentType: 'BROADCAST',
    sourceReportId: null,
    resultReportId: null,
    latitude: HERE.latitude,
    longitude: HERE.longitude,
    message: 'Mät snödjupet på vägen mot Hortlax.',
    status: 'IN_PROGRESS',
    createdAt: '2026-12-15T07:00:00Z',
    updatedAt: '2026-12-15T07:30:00Z',
    completedAt: null,
}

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

function renderPage(measurementRequest?: MeasurementRequestResponse) {
    const user = userEvent.setup()
    render(
        <MemoryRouter>
            <NewReportPage measurementRequest={measurementRequest} />
        </MemoryRouter>,
    )
    return user
}

type User = ReturnType<typeof userEvent.setup>

// After a step change the page moves focus to the step's heading one animation frame later. Typing before that
// would lose keystrokes to the heading, so wait until it has focus, as it has for a real user.
async function onStep(name: RegExp) {
    const heading = await screen.findByRole('heading', { name })
    await waitFor(() => expect(heading).toHaveFocus())
}

async function takePhoto(user: User) {
    await user.upload(screen.getByLabelText('Ta bild'), new File(['photo'], 'road.jpg', { type: 'image/jpeg' }))
    await user.click(await screen.findByRole('button', { name: 'Använd bild' }))
}

async function chooseSurface(user: User) {
    await user.click(screen.getByRole('radio', { name: 'Packad snö' }))
    await user.click(screen.getByRole('button', { name: 'Bekräfta väglag' }))
}

async function enterDepth(user: User) {
    await onStep(/^Steg 3 av 4/)
    await user.type(screen.getByLabelText('Snödjup (cm)'), '12')
    await user.click(screen.getByRole('button', { name: 'Fortsätt' }))
}

// Photo, Väglag and Snödjup, ending on "Kontrollera och skicka".
async function fillIn(user: User) {
    await takePhoto(user)
    await chooseSurface(user)
    await enterDepth(user)
    await screen.findByRole('heading', { name: 'Kontrollera och skicka' })
    await onStep(/^Steg 4 av 4/)
}

const send = (user: User) => user.click(screen.getByRole('button', { name: 'Skicka mätning' }))
const sentHeading = () => screen.findByRole('heading', { name: /Mätningen är skickad/ })

beforeEach(() => {
    vi.clearAllMocks()
    geolocation.current = { status: 'ok', position: HERE, accuracy: 5, stale: false, retry: undefined }
    vi.mocked(listAllMeasurementRequests).mockResolvedValue([])
    signIn('USER')
})

describe('NewReportPage without an uppdrag', () => {
    it('creates the report once, then confirms the chosen surface once', async () => {
        vi.mocked(createReport).mockResolvedValue(savedReport())
        vi.mocked(confirmReportSurface).mockResolvedValue(confirmed())
        const user = renderPage()

        await fillIn(user)
        await send(user)

        expect(await sentHeading()).toBeInTheDocument()
        expect(createReport).toHaveBeenCalledTimes(1)
        expect(createReport).toHaveBeenCalledWith(
            { latitude: HERE.latitude, longitude: HERE.longitude, snowDepthCm: 12 },
            expect.any(File),
        )
        expect(confirmReportSurface).toHaveBeenCalledTimes(1)
        expect(confirmReportSurface).toHaveBeenCalledWith(41, { version: 1, surfaceType: 'PACKED_SNOW' })
        expect(completeMeasurementRequest).not.toHaveBeenCalled()
    })

    it('keeps everything the user entered when sending fails, and sends again on retry', async () => {
        vi.mocked(createReport).mockRejectedValueOnce(new ApiError(503)).mockResolvedValueOnce(savedReport())
        vi.mocked(confirmReportSurface).mockResolvedValue(confirmed())
        const user = renderPage()

        await fillIn(user)
        await user.type(screen.getByLabelText('Vill du lägga till något?'), 'Plogat i morse.')
        await send(user)

        const banner = await screen.findByRole('alert')
        expect(banner).toHaveTextContent('Tjänsten är tillfälligt otillgänglig.')
        // Nothing is lost: photo, surface, depth and comment are all still there.
        expect(screen.getByRole('img', { name: 'Bilden du tog av vägbanan' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /Ändra väglag, nu Packad snö/ })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /Ändra snödjup, nu 12 cm/ })).toBeInTheDocument()
        expect(screen.getByLabelText('Vill du lägga till något?')).toHaveValue('Plogat i morse.')

        await user.click(within(banner).getByRole('button', { name: 'Skicka igen' }))

        expect(await sentHeading()).toBeInTheDocument()
        expect(createReport).toHaveBeenCalledTimes(2)
        expect(confirmReportSurface).toHaveBeenCalledTimes(1)
    })

    it('only confirms the surface again when the report was saved but the surface was not', async () => {
        vi.mocked(createReport).mockResolvedValue(savedReport())
        vi.mocked(confirmReportSurface).mockRejectedValueOnce(new ApiError(500)).mockResolvedValueOnce(confirmed())
        const user = renderPage()

        await fillIn(user)
        await send(user)

        const banner = await screen.findByRole('alert')
        expect(banner).toHaveTextContent('Mätningen är sparad, men väglaget kunde inte sparas')
        await user.click(within(banner).getByRole('button', { name: 'Försök igen' }))

        expect(await sentHeading()).toBeInTheDocument()
        expect(confirmReportSurface).toHaveBeenCalledTimes(2)
        // Never created twice.
        expect(createReport).toHaveBeenCalledTimes(1)
        expect(completeMeasurementRequest).not.toHaveBeenCalled()
    })

    it('reads the report on 409 and goes to Klart when the surface is already saved', async () => {
        vi.mocked(createReport).mockResolvedValue(savedReport())
        vi.mocked(confirmReportSurface).mockRejectedValue(new ApiError(409, { code: 'REPORT_VERSION_CONFLICT' }))
        vi.mocked(getReport).mockResolvedValue(confirmed({ version: 3 }))
        const user = renderPage()

        await fillIn(user)
        await send(user)

        expect(await sentHeading()).toBeInTheDocument()
        expect(getReport).toHaveBeenCalledWith(41)
        expect(confirmReportSurface).toHaveBeenCalledTimes(1)
        expect(createReport).toHaveBeenCalledTimes(1)
    })

    it('offers a retry with the new version on 409 when the surface is not saved yet', async () => {
        vi.mocked(createReport).mockResolvedValue(savedReport())
        vi.mocked(confirmReportSurface)
            .mockRejectedValueOnce(new ApiError(409, { code: 'REPORT_VERSION_CONFLICT' }))
            .mockResolvedValueOnce(confirmed({ version: 3 }))
        vi.mocked(getReport).mockResolvedValue(savedReport({ version: 2, aiStatus: 'COMPLETED' }))
        const user = renderPage()

        await fillIn(user)
        await send(user)

        const banner = await screen.findByRole('alert')
        expect(getReport).toHaveBeenCalledWith(41)
        await user.click(within(banner).getByRole('button', { name: 'Försök igen' }))

        expect(await sentHeading()).toBeInTheDocument()
        expect(confirmReportSurface).toHaveBeenLastCalledWith(41, { version: 2, surfaceType: 'PACKED_SNOW' })
        expect(createReport).toHaveBeenCalledTimes(1)
    })
})

describe('NewReportPage from an uppdrag', () => {
    it('completes the uppdrag once and never creates a report on its own', async () => {
        vi.mocked(completeMeasurementRequest).mockResolvedValue({
            measurementRequest: { ...uppdrag, status: 'COMPLETED', resultReportId: 41 },
            report: savedReport(),
        })
        vi.mocked(confirmReportSurface).mockResolvedValue(confirmed())
        const user = renderPage(uppdrag)

        await fillIn(user)
        await send(user)

        expect(await sentHeading()).toBeInTheDocument()
        expect(completeMeasurementRequest).toHaveBeenCalledTimes(1)
        expect(completeMeasurementRequest).toHaveBeenCalledWith(
            9,
            { latitude: HERE.latitude, longitude: HERE.longitude, snowDepthCm: 12 },
            expect.any(File),
        )
        expect(createReport).not.toHaveBeenCalled()
        expect(confirmReportSurface).toHaveBeenCalledWith(41, { version: 1, surfaceType: 'PACKED_SNOW' })
    })

    it('only confirms the surface again after a failed confirmation; the uppdrag is completed once', async () => {
        vi.mocked(completeMeasurementRequest).mockResolvedValue({
            measurementRequest: { ...uppdrag, status: 'COMPLETED', resultReportId: 41 },
            report: savedReport(),
        })
        vi.mocked(confirmReportSurface).mockRejectedValueOnce(new ApiError(500)).mockResolvedValueOnce(confirmed())
        const user = renderPage(uppdrag)

        await fillIn(user)
        await send(user)

        const banner = await screen.findByRole('alert')
        await user.click(within(banner).getByRole('button', { name: 'Försök igen' }))

        expect(await sentHeading()).toBeInTheDocument()
        expect(confirmReportSurface).toHaveBeenCalledTimes(2)
        expect(completeMeasurementRequest).toHaveBeenCalledTimes(1)
        expect(createReport).not.toHaveBeenCalled()
    })
})

describe('NewReportPage validation', () => {
    it('shows an inline error instead of a disabled button for a missing surface or depth', async () => {
        const user = renderPage()
        await takePhoto(user)

        const confirmSurface = screen.getByRole('button', { name: 'Bekräfta väglag' })
        expect(confirmSurface).toBeEnabled()
        await user.click(confirmSurface)
        expect(screen.getByText('Välj ett väglag.')).toBeInTheDocument()
        expect(screen.getByRole('heading', { name: /Väglag/ })).toBeInTheDocument()

        await chooseSurface(user)
        const next = screen.getByRole('button', { name: 'Fortsätt' })
        expect(next).toBeEnabled()
        await user.click(next)
        expect(screen.getByText('Ange snödjupet i hela centimeter.')).toBeInTheDocument()
        expect(screen.queryByRole('heading', { name: 'Kontrollera och skicka' })).not.toBeInTheDocument()
    })
})

describe('NewReportPage pin limit', () => {
    async function movePinFar(user: User) {
        await fillIn(user)
        await user.click(screen.getByRole('button', { name: /^Ändra plats/ }))
        await user.click(screen.getByRole('button', { name: 'Flytta nålen 111 m norrut' }))
    }

    it('stops a USER from moving the pin more than 50 m away', async () => {
        const user = renderPage()

        await movePinFar(user)

        expect(screen.getByText(/Platsen är 111 m från där du är\. Välj en plats högst 50 m bort/)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Klar' })).toBeDisabled()
    })

    it.each<Role>(['AGENT', 'ADMIN'])('lets an %s place the pin anywhere', async (role) => {
        signIn(role)
        const user = renderPage()

        await movePinFar(user)

        expect(screen.queryByText(/Platsen är \d+ m från där du är/)).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Klar' })).toBeEnabled()
    })
})
