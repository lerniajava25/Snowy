import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../services/api'
import { getReport, replaceReportImage } from '../../services/reports'
import type { ReportResponse } from '../../types/api'
import { toResizedJpeg } from '../../utils/image'
import ReplaceImageForm from './ReplaceImageForm'

vi.mock('../../services/reports')
// jsdom has no canvas to resize the photo with.
vi.mock('../../utils/image', () => ({
    ACCEPTED_IMAGE_TYPES: ['image/jpeg', 'image/png', 'image/webp'],
    toResizedJpeg: vi.fn(),
}))

const report: ReportResponse = {
    id: 41,
    organizationId: 1,
    userId: 7,
    latitude: 65.3172,
    longitude: 21.4794,
    snowDepthCm: 12,
    description: null,
    surfaceType: 'PACKED_SNOW',
    confirmedAt: '2026-12-15T08:00:05Z',
    aiStatus: 'COMPLETED',
    aiSurfaceType: null,
    aiAnalysis: null,
    aiModel: null,
    aiAnalyzedAt: null,
    editedAt: null,
    createdAt: '2026-12-15T08:00:00Z',
    updatedAt: '2026-12-15T08:00:05Z',
    version: 2,
}
// The server clears the surface, since it was about the old image.
const replaced: ReportResponse = { ...report, surfaceType: null, confirmedAt: null, version: 3 }
const photo = new File(['photo'], 'road.jpg', { type: 'image/jpeg' })

const onSaved = vi.fn()
const onReloaded = vi.fn()
const onUnavailable = vi.fn()
const onCancel = vi.fn()

function renderForm(props: Partial<ComponentProps<typeof ReplaceImageForm>> = {}) {
    const user = userEvent.setup()
    render(
        <ReplaceImageForm
            report={report}
            image={{ url: 'blob:old', failed: false, retry: vi.fn(), markBroken: vi.fn() }}
            isAuthor
            onSaved={onSaved}
            onReloaded={onReloaded}
            onUnavailable={onUnavailable}
            onCancel={onCancel}
            {...props}
        />,
    )
    return user
}

type User = ReturnType<typeof userEvent.setup>

async function choosePhoto(user: User) {
    await user.upload(screen.getByLabelText('Ta bild'), photo)
    await screen.findByRole('img', { name: 'Den nya bilden av vägbanan' })
}

const saveButton = () => screen.getByRole('button', { name: 'Spara bild' })
const cancelButton = () => screen.getByRole('button', { name: 'Avbryt' })

beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(URL.createObjectURL).mockReturnValue('blob:new')
    vi.mocked(toResizedJpeg).mockImplementation(async (file) => file)
    vi.mocked(replaceReportImage).mockResolvedValue(replaced)
})

describe('ReplaceImageForm', () => {
    it('shows the current image and cannot save before another is chosen', () => {
        renderForm()

        expect(screen.getByRole('img', { name: 'Mätningens nuvarande bild av vägbanan' })).toBeInTheDocument()
        expect(saveButton()).toBeDisabled()
    })

    it.each(['Ta bild', 'Välj bild från galleriet'])('saves the image chosen with %s', async (label) => {
        const user = renderForm()
        await user.upload(screen.getByLabelText(label), photo)
        expect(await screen.findByRole('heading', { name: 'Ny bild' })).toBeInTheDocument()
        expect(replaceReportImage).not.toHaveBeenCalled()

        await user.click(saveButton())
        await waitFor(() => expect(onSaved).toHaveBeenCalledExactlyOnceWith(replaced))
        expect(replaceReportImage).toHaveBeenCalledExactlyOnceWith(41, 2, photo)
    })

    it('tells what happens with the surface, depending on who may confirm it again', () => {
        renderForm()
        expect(screen.getByText('När bilden byts behöver du bekräfta väglaget igen.')).toBeInTheDocument()
    })

    it('tells an admin that only the author can confirm the surface again', () => {
        renderForm({ isAuthor: false })
        expect(screen.getByText(/Bara den som gjorde mätningen kan bekräfta det igen\./)).toBeInTheDocument()
    })

    it('saves nothing on Avbryt', async () => {
        const user = renderForm()
        await choosePhoto(user)
        await user.click(cancelButton())

        expect(onCancel).toHaveBeenCalledOnce()
        expect(replaceReportImage).not.toHaveBeenCalled()
    })
})

describe('ReplaceImageForm errors', () => {
    it('keeps the current image when the new one cannot be read', async () => {
        vi.mocked(toResizedJpeg).mockRejectedValue(new Error('decode'))
        const user = renderForm()
        await user.upload(screen.getByLabelText('Ta bild'), photo)

        expect(await screen.findByText('Bilden kunde inte läsas. Ta en ny bild eller välj en annan.')).toBeInTheDocument()
        expect(screen.getByRole('img', { name: 'Mätningens nuvarande bild av vägbanan' })).toBeInTheDocument()
        expect(saveButton()).toBeDisabled()
    })

    it('keeps the new image when the server fails, and can save again', async () => {
        vi.mocked(replaceReportImage).mockRejectedValueOnce(new ApiError(503))
        const user = renderForm()
        await choosePhoto(user)
        await user.click(saveButton())

        const alert = await screen.findByRole('alert')
        expect(alert).toHaveTextContent('Bilden sparades inte')
        expect(alert).toHaveFocus()
        expect(screen.getByRole('img', { name: 'Den nya bilden av vägbanan' })).toBeInTheDocument()

        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        await waitFor(() => expect(onSaved).toHaveBeenCalledWith(replaced))
    })

    it.each([
        { name: 'is too large', error: new ApiError(413), text: 'Bilden är för stor.' },
        { name: 'has the wrong format', error: new ApiError(415), text: 'Filformatet stöds inte.' },
        { name: 'may not be replaced', error: new ApiError(403), text: 'Du har inte behörighet' },
    ])('offers no retry with the same image when it $name', async ({ error, text }) => {
        vi.mocked(replaceReportImage).mockRejectedValue(error)
        const user = renderForm()
        await choosePhoto(user)
        await user.click(saveButton())

        expect(await screen.findByRole('alert')).toHaveTextContent(text)
        expect(screen.queryByRole('button', { name: 'Försök igen' })).not.toBeInTheDocument()
    })

    it('loads the report again when someone has changed it, and does not save by itself', async () => {
        const latest = { ...report, snowDepthCm: 20, version: 5 }
        vi.mocked(replaceReportImage).mockRejectedValue(new ApiError(409))
        vi.mocked(getReport).mockResolvedValue(latest)
        const user = renderForm()
        await choosePhoto(user)
        await user.click(saveButton())

        expect(await screen.findByRole('alert')).toHaveTextContent('Vi har laddat om den och din nya bild är kvar.')
        expect(onReloaded).toHaveBeenCalledExactlyOnceWith(latest)
        expect(replaceReportImage).toHaveBeenCalledOnce()
        expect(onSaved).not.toHaveBeenCalled()
    })

    it('reads the report again after a lost answer, and does not claim that it failed', async () => {
        vi.mocked(replaceReportImage).mockRejectedValue(new TypeError('Failed to fetch'))
        vi.mocked(getReport).mockResolvedValue(replaced)
        const user = renderForm()
        await choosePhoto(user)
        await user.click(saveButton())

        expect(await screen.findByRole('alert')).toHaveTextContent('Vi vet inte om bilden sparades')
        expect(onReloaded).toHaveBeenCalledExactlyOnceWith(replaced)
        expect(cancelButton()).toBeEnabled()
    })

    it('stays open until the report has been read after a lost answer', async () => {
        vi.mocked(replaceReportImage).mockRejectedValue(new TypeError('Failed to fetch'))
        vi.mocked(getReport).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(replaced)
        const user = renderForm()
        await choosePhoto(user)
        await user.click(saveButton())

        expect(await screen.findByRole('alert')).toHaveTextContent('Mätningen kunde inte laddas om.')
        expect(cancelButton()).toBeDisabled()

        // Reads the report again; the image is not sent a second time.
        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        await waitFor(() => expect(onReloaded).toHaveBeenCalledWith(replaced))
        expect(replaceReportImage).toHaveBeenCalledOnce()
        await waitFor(() => expect(cancelButton()).toBeEnabled())
    })

    it('closes when the report is gone', async () => {
        vi.mocked(replaceReportImage).mockRejectedValue(new ApiError(404))
        const user = renderForm()
        await choosePhoto(user)
        await user.click(saveButton())

        await waitFor(() => expect(onUnavailable).toHaveBeenCalledOnce())
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
})
