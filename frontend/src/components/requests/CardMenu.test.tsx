import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CardMenu from './CardMenu'

const onCancelRequest = vi.fn()

function renderMenu(props: { disabled?: boolean; cancelling?: boolean } = {}) {
    const user = userEvent.setup()
    render(
        <MemoryRouter>
            <CardMenu
                requestId={9}
                describedBy="title"
                disabled={false}
                cancelling={false}
                onCancelRequest={onCancelRequest}
                {...props}
            />
            <button type="button">Utanför</button>
        </MemoryRouter>,
    )
    return user
}

const toggle = () => screen.getByRole('button', { name: 'Fler val' })
const cancel = () => screen.queryByRole('button', { name: 'Avbryt förfrågan' })

beforeEach(() => {
    vi.clearAllMocks()
})

describe('CardMenu', () => {
    it('opens with the choices for the request', async () => {
        const user = renderMenu()
        expect(cancel()).not.toBeInTheDocument()
        await user.click(toggle())

        expect(toggle()).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByRole('link', { name: 'Visa detaljer' })).toHaveAttribute('href', '/forfragningar/9')
        await user.click(cancel()!)
        expect(onCancelRequest).toHaveBeenCalledOnce()
        expect(cancel()).not.toBeInTheDocument()
    })

    it('closes with Escape and gives focus back', async () => {
        const user = renderMenu()
        await user.click(toggle())
        await user.tab()
        await user.keyboard('{Escape}')
        expect(cancel()).not.toBeInTheDocument()
        expect(toggle()).toHaveFocus()
    })

    it('closes when the user taps outside or tabs out', async () => {
        const user = renderMenu()
        await user.click(toggle())
        await user.click(screen.getByRole('button', { name: 'Utanför' }))
        expect(cancel()).not.toBeInTheDocument()

        await user.click(toggle())
        await user.tab()
        await user.tab()
        expect(cancel()).toBeInTheDocument()
        await user.tab()
        expect(cancel()).not.toBeInTheDocument()
        expect(onCancelRequest).not.toHaveBeenCalled()
    })

    it('cannot be opened while something is being saved', async () => {
        const user = renderMenu({ disabled: true, cancelling: true })
        const button = screen.getByRole('button', { name: 'Avbryter förfrågan…' })
        await user.click(button)
        expect(button).toBeDisabled()
        expect(cancel()).not.toBeInTheDocument()
    })
})
