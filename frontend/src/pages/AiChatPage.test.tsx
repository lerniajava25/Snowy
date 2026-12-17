import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { askAgent } from '../services/agent'
import { ApiError } from '../services/api'
import { getReport } from '../services/reports'
import type { AgentQueryResponse } from '../types/api'
import AiChatPage from './AiChatPage'

vi.mock('../services/agent')
vi.mock('../services/reports')

const UNAVAILABLE = 'AI-chatten är inte tillgänglig just nu. Försök igen om en stund.'

const reply = (answer: string): AgentQueryResponse => ({ answer, reportIds: [], generatedAt: '2026-12-16T08:00:00Z' })

function renderPage(path = '/ai-chatt') {
    const user = userEvent.setup()
    const { unmount } = render(
        <MemoryRouter initialEntries={[path]}>
            <AiChatPage />
        </MemoryRouter>,
    )
    return { user, unmount }
}

const input = () => screen.getByRole('textbox', { name: 'Din fråga' })
const sendButton = () => screen.queryByRole('button', { name: 'Skicka fråga' })

beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(askAgent).mockResolvedValue(reply('Ungefär 0,4 mm per timme.'))
})

describe('AiChatPage', () => {
    it('sends the question and shows the answer as a suggestion to check', async () => {
        const { user } = renderPage()
        await user.type(input(), '  Snöar det i Rosvik?  ')
        await user.click(sendButton()!)

        expect(await screen.findByText('Ungefär 0,4 mm per timme.')).toBeInTheDocument()
        expect(screen.getByText('AI-förslag – kontrollera innan du agerar')).toBeInTheDocument()
        expect(screen.getByText('Snöar det i Rosvik?')).toBeInTheDocument()
        expect(askAgent).toHaveBeenCalledExactlyOnceWith('Snöar det i Rosvik?', expect.any(AbortSignal))
        expect(input()).toHaveValue('')
    })

    it('sends with Enter and makes a new line with Shift+Enter', async () => {
        const { user } = renderPage()
        await user.type(input(), 'Rad ett{Shift>}{Enter}{/Shift}rad två')
        expect(askAgent).not.toHaveBeenCalled()

        await user.keyboard('{Enter}')
        expect(askAgent).toHaveBeenCalledWith('Rad ett\nrad två', expect.any(AbortSignal))
    })

    it('asks a suggested question with one tap', async () => {
        const { user } = renderPage()
        const question = 'Hur ser läget ut idag?'
        await user.click(screen.getByRole('button', { name: question }))

        expect(await screen.findByText('Ungefär 0,4 mm per timme.')).toBeInTheDocument()
        expect(askAgent).toHaveBeenCalledWith(question, expect.any(AbortSignal))
    })

    it('loads a report used in the AI answer when it is opened', async () => {
        vi.mocked(askAgent).mockResolvedValueOnce({ ...reply('Snödjupet är 12 cm.'), reportIds: [41] })
        vi.mocked(getReport).mockReturnValue(new Promise(() => {}))
        const { user } = renderPage()
        await user.click(screen.getByRole('button', { name: 'Hur ser läget ut idag?' }))

        await user.click(await screen.findByText('Rapporter i underlaget (1)'))
        expect(getReport).not.toHaveBeenCalled()

        await user.click(await screen.findByText('Rapport 41'))
        expect(getReport).toHaveBeenCalledExactlyOnceWith(41, expect.any(AbortSignal))
    })

    it('names the district it was opened from', () => {
        renderPage('/ai-chatt?omrade=pitea-stadsdistrikt')
        expect(screen.getByRole('heading', { name: 'Väderfrågor nära Piteå stadsdistrikt' })).toBeInTheDocument()
    })

    it('ignores a district that does not exist', () => {
        renderPage('/ai-chatt?omrade=finns-inte')
        expect(screen.getByRole('heading', { name: 'Vad vill du fråga AI:n?' })).toBeInTheDocument()
    })

    it('cannot send an empty question', async () => {
        const { user } = renderPage()
        await user.type(input(), '   {Enter}')

        expect(sendButton()).not.toBeInTheDocument()
        expect(askAgent).not.toHaveBeenCalled()
    })

    it('takes one question at a time, and keeps what is typed meanwhile', async () => {
        vi.mocked(askAgent).mockReturnValue(new Promise(() => {}))
        const { user } = renderPage()
        await user.type(input(), 'Första{Enter}')
        expect(screen.getByRole('status')).toHaveTextContent('AI:n svarar…')

        await user.type(input(), 'Andra{Enter}')
        expect(askAgent).toHaveBeenCalledOnce()
        expect(input()).toHaveValue('Andra')
        expect(sendButton()).toBeDisabled()
    })

    it('cancels the question when the user leaves', async () => {
        vi.mocked(askAgent).mockReturnValue(new Promise(() => {}))
        const { user, unmount } = renderPage()
        await user.type(input(), 'Första{Enter}')
        const signal = vi.mocked(askAgent).mock.calls[0][1]!

        unmount()
        expect(signal.aborted).toBe(true)
    })
})

describe('AiChatPage errors', () => {
    it.each([
        { name: 'the AI service is missing', error: new ApiError(404), text: UNAVAILABLE },
        { name: 'the AI service fails', error: new ApiError(500), text: UNAVAILABLE },
        { name: 'the AI service is down', error: new ApiError(503), text: UNAVAILABLE },
        { name: 'the quota is used up', error: new ApiError(429), text: 'För många förfrågningar just nu.' },
        { name: 'there is no connection', error: new TypeError('Failed to fetch'), text: 'Det gick inte att ansluta.' },
    ])('keeps the question and can ask again when $name', async ({ error, text }) => {
        vi.mocked(askAgent).mockRejectedValueOnce(error)
        const { user } = renderPage()
        await user.type(input(), 'Snöar det?{Enter}')

        expect(await screen.findByRole('alert')).toHaveTextContent(text)
        expect(screen.getByText('Snöar det?')).toBeInTheDocument()

        await user.click(screen.getByRole('button', { name: 'Försök igen' }))
        expect(await screen.findByText('Ungefär 0,4 mm per timme.')).toBeInTheDocument()
        expect(vi.mocked(askAgent).mock.calls.map(([question]) => question)).toEqual(['Snöar det?', 'Snöar det?'])
        // The question is not repeated in the conversation.
        expect(screen.getAllByText('Snöar det?')).toHaveLength(1)
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('shows no error on 401, since the login page says why', async () => {
        vi.mocked(askAgent).mockRejectedValue(new ApiError(401))
        const { user } = renderPage()
        await user.type(input(), 'Snöar det?{Enter}')

        await waitFor(() => expect(askAgent).toHaveBeenCalled())
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
})
