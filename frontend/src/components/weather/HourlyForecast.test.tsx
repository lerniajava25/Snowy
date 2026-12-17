import { render } from '@testing-library/react'
import { expect, it } from 'vitest'
import type { WeatherHour } from '../../services/weather'
import { CloudIcon, DropIcon, SnowflakeIcon } from '../icons'
import HourlyForecast from './HourlyForecast'

const drawing = (container: HTMLElement) => container.querySelector('svg')!.innerHTML

it.each([
    { name: 'snow', type: 'SNOW', mm: 1, Icon: SnowflakeIcon },
    { name: 'rain', type: 'RAIN', mm: 1, Icon: DropIcon },
    { name: 'sleet', type: 'MIXED', mm: 1, Icon: DropIcon },
    { name: 'an unknown type', type: null, mm: 1, Icon: DropIcon },
    { name: 'a dry hour', type: null, mm: 0, Icon: CloudIcon },
] as const)('has its own icon for $name', ({ type, mm, Icon }) => {
    const hour: WeatherHour = {
        startsAt: '2026-12-16T12:00:00Z',
        endsAt: '2026-12-16T13:00:00Z',
        temperatureC: 1,
        precipitationMm: mm,
        precipitationType: type,
        windSpeedMps: null,
        description: null,
    }
    const { container } = render(
        <HourlyForecast
            place="Rosvik"
            forecast={{
                latitude: 65.4,
                longitude: 21.7,
                temperatureC: 1,
                precipitationMmPerHour: null,
                windSpeedMps: null,
                description: null,
                forecastAt: hour.startsAt,
                source: 'SMHI',
                hourly: [hour],
            }}
        />,
    )
    expect(drawing(container)).toBe(drawing(render(<Icon />).container))
})
