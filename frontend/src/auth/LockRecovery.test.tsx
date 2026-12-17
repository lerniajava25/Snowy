import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import LockRecovery from './LockRecovery'
import { getLockNotice, recoverAbandonedClaim } from './sessionCoordination'

vi.mock('./sessionCoordination', () => ({
    getLockNotice: vi.fn(),
    subscribeToLockNotice: () => () => {},
    recoverAbandonedClaim: vi.fn(),
}))

beforeEach(() => {
    vi.resetAllMocks()
})

it('requires explicit confirmation and distinguishes recovery from logout', async () => {
    const user = userEvent.setup()
    vi.mocked(getLockNotice).mockReturnValue('busy')
    vi.mocked(recoverAbandonedClaim).mockResolvedValue(undefined)
    const view = render(<LockRecovery />)
    const open = () => user.click(screen.getByRole('button', { name: 'Återställ lokalt lås' }))
    await open()
    await user.click(screen.getByRole('button', { name: 'Avbryt' }))
    expect(recoverAbandonedClaim).not.toHaveBeenCalled()
    await open()
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Återställ låset' }))
    expect(recoverAbandonedClaim).toHaveBeenCalledOnce()
    vi.mocked(getLockNotice).mockReturnValue('recovered')
    view.rerender(<LockRecovery />)
    expect(screen.getByRole('status')).toHaveTextContent('Detta bekräftar ingen utloggning')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it('distinguishes blocked recovery from unsafe claims and never initiates recovery on render', () => {
    vi.mocked(getLockNotice).mockReturnValue(null)
    const view = render(<LockRecovery />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    vi.mocked(getLockNotice).mockReturnValue('release')
    view.rerender(<LockRecovery />)
    expect(screen.getByRole('alert')).toHaveTextContent('frigjordes')
    vi.mocked(getLockNotice).mockReturnValue('blocked')
    view.rerender(<LockRecovery />)
    expect(screen.getByRole('alert')).toHaveTextContent('En annan anslutning')
    expect(screen.getByRole('button', { name: 'Återställ lokalt lås' })).toBeEnabled()
    vi.mocked(getLockNotice).mockReturnValue('unsafe')
    view.rerender(<LockRecovery />)
    expect(screen.getByRole('alert')).toHaveTextContent('kan inte återställas säkert')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(recoverAbandonedClaim).not.toHaveBeenCalled()
})
