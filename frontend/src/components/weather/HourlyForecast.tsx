import type { WeatherForecast } from '../../services/weather'
import { hourColumns } from '../../utils/weatherFormat'
import { CloudIcon, DropIcon, SnowflakeIcon } from '../icons'

// The coming hours in a row that scrolls sideways; focusable, so the arrow keys can scroll it too.
function HourlyForecast({ forecast, place }: { forecast: WeatherForecast; place: string }) {
    return (
        <ul className="weather-hours" aria-label={`Timme för timme i ${place}`} tabIndex={0}>
            {hourColumns(forecast).map(({ startsAt, label, temperature, precipitation, description }) => {
                // The drop stands for all other precipitation: rain, sleet and unknown. Never a snowflake for rain.
                const WetIcon = precipitation === 'SNOW' ? SnowflakeIcon : DropIcon
                const WeatherIcon = precipitation ? WetIcon : CloudIcon
                return (
                    <li key={startsAt} className="weather-hours__hour">
                        <span className="visually-hidden">{description}</span>
                        <span className="weather-hours__label" aria-hidden="true">
                            {label}
                        </span>
                        <WeatherIcon />
                        {temperature && <span aria-hidden="true">{temperature}</span>}
                    </li>
                )
            })}
        </ul>
    )
}

export default HourlyForecast
