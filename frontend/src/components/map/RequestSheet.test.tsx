import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MeasurementRequestResponse } from '../../types/api'
import RequestSheet from './RequestSheet'

const uppdrag: MeasurementRequestResponse = {
    id: 9,
    organizationId: 1,
    requestedBy: 12,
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
}

const onAccept = vi.fn()
const onClose = vi.fn()

function renderSheet(props: Partial<ComponentProps<typeof RequestSheet>> = {}) {
    const user = userEvent.setup()
    render(
        <MemoryRouter>
            <RequestSheet
                request={uppdrag}
                state="pending"
                claimant={null}
                canAccept={false}
                canPerform={false}
                accepting={false}
                onAccept={onAccept}
                onClose={onClose}
                {...props}
            />
        </MemoryRouter>,
    )
    return user
}

beforeEach(() => {
    vi.clearAllMocks()
})

describe('RequestSheet', () => {
    it('shows what to measure and where, and moves focus there', () => {
        renderSheet()

        expect(screen.getByRole('heading', { name: 'Mät på bron.' })).toHaveFocus()
        expect(screen.getByText(/Piteå stadsdistrikt ·/)).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Visa uppdraget' })).toHaveAttribute('href', '/forfragningar/9')
    })

    it('says whether the request is free, yours or taken', () => {
        renderSheet({ state: 'pending' })
        expect(screen.getByText('Väntar på någon')).toBeInTheDocument()

        renderSheet({ state: 'mine' })
        expect(screen.getByText('Ditt uppdrag')).toBeInTheDocument()

        renderSheet({ state: 'other' })
        expect(screen.getByText('Tagen av en kollega')).toBeInTheDocument()
    })

    it('can be taken by someone who may accept it', async () => {
        const user = renderSheet({ canAccept: true })

        expect(screen.queryByRole('link', { name: 'Utför mätning' })).not.toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'Ta uppdraget' }))
        expect(onAccept).toHaveBeenCalledOnce()
    })

    it('cannot be taken twice while it is being taken', async () => {
        const user = renderSheet({ canAccept: true, accepting: true })

        const button = screen.getByRole('button', { name: /Ta uppdraget/ })
        expect(button).toBeDisabled()
        await user.click(button)
        expect(onAccept).not.toHaveBeenCalled()
    })

    it('leads on to the measurement for the one who has taken it', () => {
        renderSheet({ state: 'mine', canPerform: true })

        expect(screen.getByRole('link', { name: 'Utför mätning' })).toHaveAttribute('href', '/forfragningar/9/utfor')
        expect(screen.queryByRole('button', { name: 'Ta uppdraget' })).not.toBeInTheDocument()
    })

    it('offers only the request page when the user can do neither', () => {
        renderSheet({ state: 'other' })

        expect(screen.queryByRole('button', { name: 'Ta uppdraget' })).not.toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'Utför mätning' })).not.toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Visa uppdraget' })).toBeInTheDocument()
    })

    it('closes with the X button', async () => {
        const user = renderSheet()

        await user.click(screen.getByRole('button', { name: 'Stäng' }))
        expect(onClose).toHaveBeenCalledOnce()
    })
})
