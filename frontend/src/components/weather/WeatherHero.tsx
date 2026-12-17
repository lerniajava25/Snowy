import type { WeatherRow } from '../../hooks/useWeatherForecasts'
import type { WeatherForecast } from '../../services/weather'
import {
    amount,
    clockTime,
    degrees,
    precipitationHeadline,
    temperatureRange,
    todayPrecipitation,
    wholeDegrees,
    windLabel,
} from '../../utils/weatherFormat'
import { DropIcon, MapPinIcon, WindIcon } from '../icons'

type WeatherHeroProps = { name: string; forecast: WeatherForecast; row: WeatherRow }

// The blue card for the selected area. Values SMHI does not give are left out.
function WeatherHero({ name, forecast, row }: WeatherHeroProps) {
    const precipitation = todayPrecipitation(forecast)
    const range = temperatureRange(forecast)
    const { temperatureC, windSpeedMps } = forecast

    return (
        <section className="weather-hero" aria-labelledby="weather-area">
            <h2 id="weather-area" className="weather-hero__name">
                <MapPinIcon />
                {name}
            </h2>
            {row.error && row.fetchedAt && (
                <p className="weather-hero__old">Tidigare prognos från {clockTime.format(row.fetchedAt)}</p>
            )}
            {precipitation && (
                <p className="weather-hero__headline">
                    {precipitation.none ? 'Ingen nederbörd idag' : precipitationHeadline(precipitation)}
                </p>
            )}
            {temperatureC != null && (
                <div className="weather-hero__now">
                    <p className="weather-hero__temperature">{degrees(temperatureC)}</p>
                    <div className="weather-hero__range">
                        <p>Just nu</p>
                        {range && <p>Idag {rangeText(range)}</p>}
                    </div>
                </div>
            )}
            {(windSpeedMps != null || precipitation) && (
                <dl className="weather-hero__facts">
                    {windSpeedMps != null && (
                        <div>
                            <dt>
                                <WindIcon />
                                Vind
                            </dt>
                            <dd className="weather-hero__value">
                                {amount.format(windSpeedMps)} <small>m/s</small>
                            </dd>
                            <dd>{windLabel(windSpeedMps)}</dd>
                        </div>
                    )}
                    {precipitation && (
                        <div>
                            <dt>
                                <DropIcon />
                                Nederbörd
                            </dt>
                            <dd className="weather-hero__value">
                                {precipitation.amount} <small>mm</small>
                            </dd>
                            <dd>{precipitationNote(precipitation)}</dd>
                        </div>
                    )}
                </dl>
            )}
        </section>
    )
}

function rangeText({ min, max }: { min: number; max: number }) {
    const [low, high] = [wholeDegrees(min), wholeDegrees(max)]
    return low === high ? low : `${low} till ${high}`
}

function precipitationNote({ none, fromHour }: { none: boolean; fromHour: string | null }) {
    if (none) return 'Inget väntas idag'
    return fromHour ? `Från kl. ${fromHour}` : 'Idag'
}

export default WeatherHero
