import { useId } from 'react'
import type { WeatherRow } from '../../hooks/useWeatherForecasts'
import {
    clockTime,
    degrees,
    precipitationHeadline,
    temperatureRange,
    todayPrecipitation,
} from '../../utils/weatherFormat'
import { ChevronRightIcon, MapPinIcon } from '../icons'
import HourlyForecast from './HourlyForecast'

type PlaceRowProps = {
    name: string
    row: WeatherRow
    // Lowest and highest temperature of all places, so the bars can be compared.
    scale: { min: number; max: number } | null
    open: boolean
    onToggle: () => void
}

// One place in the list. Opens its hourly forecast in place.
function PlaceRow({ name, row, scale, open, onToggle }: PlaceRowProps) {
    const hoursId = useId()
    const { forecast, error, fetchedAt } = row

    if (!forecast) {
        return (
            <li className="weather-place">
                <div className="weather-place__row">
                    <MapPinIcon className="weather-place__pin" />
                    <PlaceText name={name} details={['Prognos saknas']} />
                </div>
            </li>
        )
    }

    const precipitation = todayPrecipitation(forecast)
    const range = temperatureRange(forecast)
    const hasHours = Boolean(forecast.hourly?.length)
    const details = [
        precipitation && (precipitation.none ? 'Ingen nederbörd' : precipitationHeadline(precipitation)),
        error && fetchedAt && `Tidigare prognos från ${clockTime.format(fetchedAt)}`,
    ].filter((detail) => typeof detail === 'string')

    const content = (
        <>
            <MapPinIcon className="weather-place__pin" />
            <PlaceText name={name} details={details} />
            {range && scale && <TemperatureBar range={range} scale={scale} />}
            {forecast.temperatureC != null && (
                <span className="weather-place__temperature">{degrees(forecast.temperatureC)}</span>
            )}
        </>
    )

    if (!hasHours) {
        return (
            <li className="weather-place">
                <div className="weather-place__row">{content}</div>
            </li>
        )
    }

    return (
        <li className="weather-place">
            <button
                type="button"
                className="weather-place__row"
                aria-expanded={open}
                aria-controls={open ? hoursId : undefined}
                onClick={onToggle}
            >
                {content}
                <ChevronRightIcon className="weather-place__chevron" />
            </button>
            {open && (
                <div id={hoursId} className="weather-place__hours">
                    <HourlyForecast forecast={forecast} place={name} />
                </div>
            )}
        </li>
    )
}

function PlaceText({ name, details }: { name: string; details: string[] }) {
    return (
        <span className="weather-place__text">
            <span className="weather-place__name">{name}</span>{' '}
            {details.map((detail) => (
                <span key={detail} className="weather-place__detail">
                    {detail}{' '}
                </span>
            ))}
        </span>
    )
}

type TemperatureSpan = { min: number; max: number }

// Decorative: today's lowest to highest temperature on the shared scale.
function TemperatureBar({ range, scale }: { range: TemperatureSpan; scale: TemperatureSpan }) {
    // At least one degree, so equal temperatures do not divide by zero.
    const span = Math.max(scale.max - scale.min, 1)
    const left = ((range.min - scale.min) / span) * 100
    const right = 100 - ((range.max - scale.min) / span) * 100

    return (
        <span className="weather-place__bar" aria-hidden="true">
            <span style={{ left: `${left}%`, right: `${right}%` }} />
        </span>
    )
}

export default PlaceRow
