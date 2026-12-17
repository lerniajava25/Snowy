import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Id, MeasurementRequestResponse, ReportResponse } from '../../types/api'
import AreaSheet, { AreaSheetPeek } from './AreaSheet'
import { findArea } from './geo'

vi.mock('../../services/reports')
// The weather preview is a local setting (VITE_WEATHER_PREVIEW) and not part of the sheet here.
vi.mock('../../services/weather', () => ({ isWeatherPreviewEnabled: () => false }))

const CENTRE = { latitude: 65.3172, longitude: 21.4794 }
const area = findArea(CENTRE)!

function report(id: Id, overrides: Partial<ReportResponse> = {}): ReportResponse {
    return {
        id,
        organizationId: 1,
        userId: 7,
        ...CENTRE,
        snowDepthCm: 12,
        description: null,
        surfaceType: 'PACKED_SNOW',
        confirmedAt: '2026-12-15T08:00:05Z',
        aiStatus: 'COMPLETED',
        aiSurfaceType: 'ICE',
        aiAnalysis: null,
        aiModel: null,
        aiAnalyzedAt: '2026-12-15T08:00:03Z',
        editedAt: null,
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:05Z',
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
        ...CENTRE,
        message,
        status: 'PENDING',
        createdAt: '2026-12-15T08:00:00Z',
        updatedAt: '2026-12-15T08:00:00Z',
        completedAt: null,
        ...overrides,
    }
}

const onRetry = vi.fn()
const onClose = vi.fn()

function renderSheet(props: Partial<ComponentProps<typeof AreaSheet>> = {}) {
    const user = userEvent.setup()
    render(
        <MemoryRouter>
            <AreaSheet
                area={area}
                reports={[]}
                openRequests={[]}
                error={null}
                retrying={false}
                onRetry={onRetry}
                onClose={onClose}
                {...props}
            />
        </MemoryRouter>,
    )
    return user
}

// The request cards, without the "Visa alla" link under them.
const requestLinks = () =>
    within(screen.getByRole('region', { name: 'Öppna uppdrag' }))
        .getAllByRole('link')
        .filter((link) => link.getAttribute('href')?.startsWith('/forfragningar/'))

beforeEach(() => {
    vi.clearAllMocks()
})

describe('AreaSheet measurements', () => {
    it('says that the measurements are loading', () => {
        renderSheet({ reports: null })

        expect(screen.getByRole('status')).toHaveTextContent('Hämtar mätningar…')
        expect(screen.queryByText('Inga mätningar här ännu')).not.toBeInTheDocument()
    })

    it('explains an area without measurements and what to do', () => {
        renderSheet()

        expect(screen.getByRole('heading', { name: 'Inga mätningar här ännu' })).toBeInTheDocument()
        expect(
            screen.getByText(`${area.name} har inga mätningar än. Tryck på Ny mätning för att göra den första.`),
        ).toBeInTheDocument()
    })

    it('links each measurement with its depth and confirmed surface', () => {
        renderSheet({ reports: [report(1)] })

        const link = screen.getByRole('link', { name: /12 cm · Packad snö/ })
        expect(link).toHaveAttribute('href', '/rapporter/1')
    })

    it('never shows the AI suggestion as the surface', () => {
        renderSheet({ reports: [report(1, { surfaceType: null, confirmedAt: null, aiSurfaceType: 'ICE' })] })

        expect(screen.getByRole('link', { name: /12 cm · Väglag okänt/ })).toBeInTheDocument()
        expect(screen.queryByText(/\bIs\b/)).not.toBeInTheDocument()
    })

    it('shows three measurements without a link to more', () => {
        renderSheet({ reports: [report(1), report(2), report(3)] })

        expect(screen.getAllByRole('link', { name: /12 cm/ })).toHaveLength(3)
        expect(screen.queryByRole('link', { name: /Visa alla/ })).not.toBeInTheDocument()
    })

    it('shows the first three of four and links to them all', () => {
        renderSheet({ reports: [report(1), report(2), report(3), report(4)] })

        const links = screen.getAllByRole('link', { name: /12 cm/ })
        expect(links.map((link) => link.getAttribute('href'))).toEqual(['/rapporter/1', '/rapporter/2', '/rapporter/3'])
        // jsdom drops the space before the visually hidden part of the name.
        const all = screen.getByRole('link', { name: new RegExp(`^Visa alla ?mätningar i ${area.name}$`) })
        expect(all).toHaveAttribute('href', `/rapporter?omrade=${area.id}`)
    })

    it('shows an error with a retry, not the empty state', async () => {
        const user = renderSheet({ reports: null, error: 'Servern svarar inte.' })

        expect(screen.getByRole('alert')).toHaveTextContent('Servern svarar inte.')
        expect(screen.queryByText('Inga mätningar här ännu')).not.toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        expect(onRetry).toHaveBeenCalledOnce()
    })

    it('tells screen readers which measurements were sent for a request', () => {
        renderSheet({ reports: [report(1), report(2, { snowDepthCm: 30 })], fromRequestIds: new Set([2]) })

        expect(screen.getByRole('link', { name: /30 cm/ })).toHaveAccessibleName(/Från uppdrag$/)
        expect(screen.getByRole('link', { name: /12 cm/ })).not.toHaveAccessibleName(/Från uppdrag/)
    })

    it('keeps the loaded measurements when a refresh fails', () => {
        renderSheet({ reports: [report(1)], error: 'Servern svarar inte.' })

        expect(screen.getByRole('alert')).toBeInTheDocument()
        expect(screen.getByRole('link', { name: /12 cm/ })).toBeInTheDocument()
    })
})

describe('AreaSheet requests', () => {
    it('has no requests section when the area has none', () => {
        // In the sea, outside every district.
        renderSheet({ openRequests: [request(1, 'Långt bort', { latitude: 64, longitude: 23 })] })

        expect(screen.queryByRole('heading', { name: 'Öppna uppdrag' })).not.toBeInTheDocument()
        expect(screen.queryByText('Långt bort')).not.toBeInTheDocument()
    })

    it('lists the open requests above the measurements', () => {
        renderSheet({ reports: [report(1)], openRequests: [request(5, 'Mät på bron.')] })

        expect(requestLinks()).toHaveLength(1)
        expect(requestLinks()[0]).toHaveAttribute('href', '/forfragningar/5')
        expect(requestLinks()[0]).toHaveTextContent('Mät på bron.')
        const headings = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)
        expect(headings).toEqual(['Öppna uppdrag', 'Senaste mätningar'])
    })

    it('tells a waiting request from one that is taken by colour and icon, and by name for screen readers', () => {
        renderSheet({
            openRequests: [
                request(5, 'Mät på bron.'),
                request(6, 'Mät vid skolan.', { status: 'IN_PROGRESS', assignedTo: 7 }),
            ],
        })

        const waiting = screen.getByRole('link', { name: /^Uppdrag, väntar: Mät på bron\., / })
        const taken = screen.getByRole('link', { name: /^Uppdrag, pågår: Mät vid skolan\., / })
        expect(screen.queryByText(/Väntar|Pågår/)).not.toBeInTheDocument()
        // Not by colour alone (WCAG 1.4.1): the tiles show different icons.
        const tileIcon = (link: HTMLElement) => link.querySelector('.sheet-row__tile svg')?.innerHTML
        expect(tileIcon(waiting)).toBeTruthy()
        expect(tileIcon(taken)).toBeTruthy()
        expect(tileIcon(waiting)).not.toBe(tileIcon(taken))
    })

    describe('with the clock at noon', () => {
        beforeEach(() => {
            vi.useFakeTimers({ toFake: ['Date'] })
            vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
        })

        afterEach(() => {
            vi.useRealTimers()
        })

        it('shows the message and only how long ago it was sent', () => {
            renderSheet({ openRequests: [request(5, 'Mät på bron.', { createdAt: '2026-12-15T11:00:00Z' })] })

            const [card] = requestLinks()
            expect(card).toHaveTextContent(/^Mät på bron\.1 tim sedan$/)
            expect(card).toHaveAccessibleName('Uppdrag, väntar: Mät på bron., 1 tim sedan')
        })
    })

    it('shows the two newest requests, newest first, and a link to all of them', () => {
        renderSheet({
            openRequests: [
                request(1, 'Äldst', { createdAt: '2026-12-10T08:00:00Z' }),
                request(2, 'Nyast', { createdAt: '2026-12-14T08:00:00Z' }),
                request(3, 'Näst äldst', { createdAt: '2026-12-11T08:00:00Z' }),
                request(4, 'Näst nyast', { createdAt: '2026-12-13T08:00:00Z' }),
            ],
        })

        expect(requestLinks().map((link) => link.getAttribute('href'))).toEqual(['/forfragningar/2', '/forfragningar/4'])
        const all = screen.getByRole('link', { name: `Visa alla (4) uppdrag i ${area.name}` })
        expect(all).toHaveAttribute('href', `/rapporter?omrade=${area.id}`)
    })

    it('has no link to all requests when the sheet shows them all', () => {
        renderSheet({ openRequests: [request(1, 'Mät på bron.'), request(2, 'Mät vid skolan.')] })

        expect(requestLinks()).toHaveLength(2)
        expect(screen.queryByRole('link', { name: /uppdrag i/ })).not.toBeInTheDocument()
    })
})

describe('AreaSheet closing and opening', () => {
    it('closes with the X button', async () => {
        const user = renderSheet()

        await user.click(screen.getByRole('button', { name: 'Stäng' }))
        expect(onClose).toHaveBeenCalledOnce()
    })

    it('opens again from the collapsed bar', async () => {
        const onExpand = vi.fn()
        const user = userEvent.setup()
        render(<AreaSheetPeek area={area} onExpand={onExpand} />)

        await user.click(screen.getByRole('button', { name: new RegExp(`${area.name}.*Visa mätningar`) }))
        expect(onExpand).toHaveBeenCalledOnce()
    })
})
