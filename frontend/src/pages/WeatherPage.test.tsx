import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RequireRole from '../auth/RequireRole'
import { setAccessToken, setCurrentUser } from '../auth/session'
import { ApiError } from '../services/api'
import { fetchWeather, type WeatherForecast } from '../services/weather'
import type { Role } from '../types/api'
import WeatherPage from './WeatherPage'

vi.mock('../services/weather')

// 13:00 in Sweden. Snow from 14:00.
const forecast: WeatherForecast = {
    latitude: 65.32,
    longitude: 21.48,
    temperatureC: -6.2,
    precipitationMmPerHour: null,
    windSpeedMps: 5,
    description: null,
    forecastAt: '2026-12-16T12:00:00Z',
    source: 'SMHI',
    precipitationFrom: '2026-12-16T12:00:00Z',
    todayPrecipitationMm: 1.2,
    hourly: [
        {
            startsAt: '2026-12-16T12:00:00Z',
            endsAt: '2026-12-16T13:00:00Z',
            temperatureC: -8,
            precipitationMm: 0,
            windSpeedMps: null,
            description: null,
        },
        {
            startsAt: '2026-12-16T13:00:00Z',
            endsAt: '2026-12-16T14:00:00Z',
            temperatureC: -9,
            precipitationMm: 1.2,
            precipitationType: 'SNOW',
            windSpeedMps: null,
            description: null,
        },
    ],
}

const AREA_LONGITUDE = 21.483 // Piteå stadsdistrikt
const ROSVIK_LONGITUDE = 21.693

function failFor(...longitudes: number[]) {
    vi.mocked(fetchWeather).mockImplementation(async (_latitude, longitude) => {
        if (longitudes.includes(longitude)) throw new ApiError(503)
        return forecast
    })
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

function renderPage(path = '/vader?omrade=pitea-stadsdistrikt') {
    return render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/" element={<p>Startsidan</p>} />
                <Route element={<RequireRole role="AGENT" />}>
                    <Route path="/vader" element={<WeatherPage />} />
                </Route>
            </Routes>
        </MemoryRouter>,
    )
}

// The page loads again every minute, so the clock is controlled here.
const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))
const areaCard = () => screen.getByRole('region', { name: 'Piteå stadsdistrikt' })
const placeList = (heading = 'Andra orter') => screen.getByRole('region', { name: heading })
const placeRows = () => within(placeList()).getAllByRole('listitem')

beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-16T12:05:00Z') })
    vi.mocked(fetchWeather).mockReset().mockResolvedValue(forecast)
    signIn('AGENT')
})

afterEach(() => {
    vi.useRealTimers()
})

describe('WeatherPage', () => {
    it('shows the selected area first, with its hours, and then every place', async () => {
        renderPage()
        expect(screen.getByRole('status')).toHaveTextContent('Hämtar prognoser.')
        await settle()

        expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
            'Väder idag', 'Piteå stadsdistrikt', 'Timme för timme', 'Andra orter',
        ])
        expect(areaCard()).toHaveTextContent('Snö 1,2 mm från kl. 14')
        expect(areaCard()).toHaveTextContent('−6,2°Just nuIdag −9° till −6°')
        expect(areaCard()).toHaveTextContent('5 m/sMåttlig vind')
        expect(areaCard()).toHaveTextContent('1,2 mmFrån kl. 14')

        const hours = screen.getByRole('list', { name: 'Timme för timme i Piteå stadsdistrikt' })
        expect(within(hours).getByText('Nu, −6 grader, uppehåll')).toBeInTheDocument()
        expect(within(hours).getByText('kl. 14, −8 grader, snö')).toBeInTheDocument()

        expect(within(placeList()).getAllByRole('button')).toHaveLength(6)
        expect(screen.getByText('Källa: SMHI · uppdaterad 13:05')).toBeInTheDocument()
    })

    it('opens the hours of one place at a time', async () => {
        renderPage()
        await settle()
        const rosvik = screen.getByRole('button', { name: /^Rosvik/ })
        const roknas = screen.getByRole('button', { name: /^Roknäs/ })
        expect(rosvik).toHaveAttribute('aria-expanded', 'false')

        fireEvent.click(rosvik)
        expect(rosvik).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByRole('list', { name: 'Timme för timme i Rosvik' })).toBeInTheDocument()

        fireEvent.click(roknas)
        expect(rosvik).toHaveAttribute('aria-expanded', 'false')
        expect(screen.queryByRole('list', { name: 'Timme för timme i Rosvik' })).not.toBeInTheDocument()
    })

    it.each(['/vader', '/vader?omrade=finns-inte'])('shows only the places on %s', async (path) => {
        renderPage(path)
        await settle()
        expect(fetchWeather).toHaveBeenCalledTimes(6)
        expect(within(placeList('Orter')).getAllByRole('button')).toHaveLength(6)
        expect(screen.queryByText('Timme för timme')).not.toBeInTheDocument()
    })

    it('leaves out values SMHI does not give', async () => {
        vi.mocked(fetchWeather).mockResolvedValue({
            ...forecast, temperatureC: null, windSpeedMps: null, todayPrecipitationMm: null, hourly: [],
        })
        renderPage()
        await settle()
        expect(areaCard()).toHaveTextContent(/^Piteå stadsdistrikt$/)
        expect(screen.queryByText('Timme för timme')).not.toBeInTheDocument()
    })

    it('loads again every minute until the page closes', async () => {
        const { unmount } = renderPage()
        await settle()
        expect(fetchWeather).toHaveBeenCalledTimes(7)
        await settle(60_000)
        expect(fetchWeather).toHaveBeenCalledTimes(14)

        unmount()
        await settle(120_000)
        expect(fetchWeather).toHaveBeenCalledTimes(14)
    })

    it('sends a USER to the start page', () => {
        signIn('USER')
        renderPage()
        expect(screen.getByText('Startsidan')).toBeInTheDocument()
        expect(fetchWeather).not.toHaveBeenCalled()
    })
})

describe('WeatherPage errors', () => {
    it('says so on the row when one place fails, and can load again', async () => {
        failFor(ROSVIK_LONGITUDE)
        renderPage()
        await settle()

        expect(placeRows()[5]).toHaveTextContent('Rosvik Prognos saknas')
        expect(within(placeRows()[5]).queryByRole('button')).not.toBeInTheDocument()
        expect(within(placeList()).getAllByRole('button')).toHaveLength(5)
        expect(areaCard()).toBeInTheDocument()
        expect(screen.getByRole('alert')).toHaveTextContent('En eller flera prognoser kunde inte uppdateras.')

        vi.mocked(fetchWeather).mockResolvedValue(forecast)
        fireEvent.click(screen.getByRole('button', { name: 'Försök igen' }))
        await settle()
        expect(within(placeList()).getAllByRole('button')).toHaveLength(6)
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('can load the selected area again when only that one fails', async () => {
        failFor(AREA_LONGITUDE)
        renderPage()
        await settle()
        expect(screen.getByRole('alert')).toHaveTextContent('Prognosen för Piteå stadsdistrikt kunde inte hämtas.')
        expect(placeRows()).toHaveLength(6)

        vi.mocked(fetchWeather).mockResolvedValue(forecast)
        fireEvent.click(screen.getByRole('button', { name: 'Försök igen' }))
        await settle()
        expect(areaCard()).toBeInTheDocument()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('shows one message with a retry when everything fails', async () => {
        vi.mocked(fetchWeather).mockRejectedValue(new ApiError(503))
        renderPage()
        await settle()
        expect(screen.getByRole('alert')).toHaveTextContent('Väderprognosen från SMHI kunde inte hämtas.')
        expect(screen.queryByText('Andra orter')).not.toBeInTheDocument()

        vi.mocked(fetchWeather).mockResolvedValue(forecast)
        fireEvent.click(screen.getByRole('button', { name: 'Försök igen' }))
        await settle()
        expect(placeRows()).toHaveLength(6)
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('keeps an earlier forecast when a refresh fails, and says that it is old', async () => {
        renderPage()
        await settle()
        failFor(AREA_LONGITUDE, ROSVIK_LONGITUDE)
        await settle(60_000)

        expect(screen.getByRole('alert')).toHaveTextContent('En eller flera prognoser kunde inte uppdateras.')
        expect(areaCard()).toHaveTextContent('Tidigare prognos från 13:05')
        expect(placeRows()[5]).toHaveTextContent('Tidigare prognos från 13:05')
        expect(placeRows()[0]).not.toHaveTextContent('Tidigare prognos')
        expect(screen.getByText('Källa: SMHI · uppdaterad 13:06')).toBeInTheDocument()
    })

    it('explains it when the server has no weather at all', async () => {
        vi.mocked(fetchWeather).mockRejectedValue(new ApiError(404))
        renderPage()
        await settle()
        expect(screen.getByRole('alert')).toHaveTextContent('Väderfunktionen är inte tillgänglig just nu.')
    })
})
