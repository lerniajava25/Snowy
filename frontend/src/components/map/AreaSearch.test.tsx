import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AREAS } from './areas'
import AreaSearch from './AreaSearch'

const onSelect = vi.fn()

function renderSearch() {
    const user = userEvent.setup()
    render(<AreaSearch onSelect={onSelect} />)
    return user
}

const field = () => screen.getByRole('combobox', { name: 'Sök efter område' })
const options = () => screen.queryAllByRole('option').map((option) => option.textContent)
const sorted = AREAS.map(({ name }) => name).sort((a, b) => a.localeCompare(b, 'sv-SE'))

beforeEach(() => {
    vi.clearAllMocks()
})

describe('AreaSearch', () => {
    it('shows every district in Swedish order when opened', async () => {
        const user = renderSearch()
        expect(field()).toHaveAttribute('aria-expanded', 'false')
        await user.click(field())

        expect(options()).toEqual(sorted)
    })

    it('finds a district by any part of its name, whatever the case', async () => {
        const user = renderSearch()
        await user.type(field(), ' STADSD ')
        expect(options()).toEqual(['Piteå stadsdistrikt'])

        await user.click(screen.getByRole('option', { name: 'Piteå stadsdistrikt' }))
        expect(onSelect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Piteå stadsdistrikt' }))
        expect(field()).toHaveValue('')
        expect(options()).toEqual([])
    })

    it('can be used with the arrow keys and Enter', async () => {
        const user = renderSearch()
        await user.click(field())
        await user.keyboard('{ArrowDown}{ArrowDown}')
        expect(screen.getByRole('option', { selected: true })).toHaveTextContent(sorted[1])
        // From the first option up to the last.
        await user.keyboard('{ArrowUp}{ArrowUp}')
        expect(screen.getByRole('option', { selected: true })).toHaveTextContent(sorted.at(-1)!)

        await user.keyboard('{Enter}')
        expect(onSelect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: sorted.at(-1) }))
    })

    it('chooses the only match with Enter', async () => {
        const user = renderSearch()
        await user.type(field(), 'stadsd{Enter}')
        expect(onSelect).toHaveBeenCalledOnce()
    })

    it('closes the list with Escape, then clears the text', async () => {
        const user = renderSearch()
        await user.type(field(), 'pite')
        await user.keyboard('{Escape}')
        expect(options()).toEqual([])
        expect(field()).toHaveValue('pite')

        await user.keyboard('{Escape}')
        expect(field()).toHaveValue('')
    })
})

describe('AreaSearch without a match', () => {
    it('explains what to do, and Enter chooses nothing', async () => {
        const user = renderSearch()
        await user.type(field(), 'Stockholm')

        expect(screen.getByRole('status')).toHaveTextContent('Inga områden matchar ”Stockholm”. Kontrollera stavningen')
        await user.keyboard('{ArrowDown}{Enter}')
        expect(onSelect).not.toHaveBeenCalled()
    })

    it('does not guess when several districts match', async () => {
        const user = renderSearch()
        await user.type(field(), 'a{Enter}')

        expect(options().length).toBeGreaterThan(1)
        expect(onSelect).not.toHaveBeenCalled()
    })
})
