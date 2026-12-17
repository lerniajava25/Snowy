import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { setAccessToken, setCurrentUser } from '../../auth/session'
import { ApiError } from '../../services/api'
import { fetchWeather, type WeatherForecast } from '../../services/weather'
import type { Role } from '../../types/api'
import AreaWeather from './AreaWeather'
import { findAreaById } from './geo'

vi.mock('../../services/weather')

const area = findAreaById('pitea-stadsdistrikt')!
const ROW = '−13,7 °C · Ingen nederbörd · Vind 2 m/s'

function renderAs(role: Role) {
    setAccessToken('test-token')
    setCurrentUser({
        id: 7,
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'Testsson',
        role,
        organization: { id: 1, name: 'Piteå kommun' },
    })
    render(
        <BrowserRouter>
            <Routes>
                <Route path="/karta" element={<AreaWeather area={area} />} />
                <Route path="/vader" element={<p>Väder idag</p>} />
            </Routes>
        </BrowserRouter>,
    )
}

beforeEach(() => {
    window.history.pushState(null, '', '/karta')
    vi.mocked(fetchWeather).mockReset().mockResolvedValue({
        latitude: 65.305,
        longitude: 21.483,
        temperatureC: -13.7,
        precipitationMmPerHour: 0,
        windSpeedMps: 2,
        description: null,
        forecastAt: '2026-12-16T12:00:00Z',
        source: 'SMHI',
        todayPrecipitationMm: 0,
    })
})

it('shows a USER the forecast as plain text', async () => {
    renderAs('USER')
    expect(await screen.findByText(ROW)).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
})

it.each(['AGENT', 'ADMIN'] as const)('gives an %s a link to the forecast for the area', async (role) => {
    renderAs(role)
    const link = await screen.findByRole('link', {
        name: 'Väder i Piteå stadsdistrikt: −13,7 °C, ingen nederbörd, vind 2 m/s. Visa prognos',
    })
    expect(link).toHaveTextContent(ROW)
    expect(link).toHaveAttribute('href', '/vader?omrade=pitea-stadsdistrikt')
})

it('leaves the area in the address of the map, for the way back', async () => {
    renderAs('AGENT')
    await userEvent.click(await screen.findByRole('link'))
    expect(await screen.findByText('Väder idag')).toBeInTheDocument()

    window.history.back()
    expect(await screen.findByRole('link')).toBeInTheDocument()
    expect(window.location.pathname + window.location.search).toBe('/karta?omrade=pitea-stadsdistrikt')
})

const nothingKnown: WeatherForecast = {
    latitude: 65.305,
    longitude: 21.483,
    temperatureC: null,
    precipitationMmPerHour: null,
    windSpeedMps: null,
    description: null,
    forecastAt: '2026-12-16T12:00:00Z',
    source: 'SMHI',
}

it.each([
    { name: 'fails', mock: () => vi.mocked(fetchWeather).mockRejectedValue(new ApiError(503)) },
    { name: 'has no values', mock: () => vi.mocked(fetchWeather).mockResolvedValue(nothingKnown) },
])('still leads an AGENT to the other places when the forecast $name', async ({ mock }) => {
    mock()
    renderAs('AGENT')
    expect(await screen.findByRole('link', { name: 'Visa väderprognoser' })).toHaveAttribute(
        'href',
        '/vader?omrade=pitea-stadsdistrikt',
    )
})

it('gives a USER a retry but no link when the forecast fails', async () => {
    vi.mocked(fetchWeather).mockRejectedValue(new ApiError(503))
    renderAs('USER')
    expect(await screen.findByRole('button', { name: 'Försök igen' })).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
})
