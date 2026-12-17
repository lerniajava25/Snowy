import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ClockIcon } from '../components/icons'
import type { Area } from '../components/map/areas'
import { areaCenter, findAreaById } from '../components/map/geo'
import ErrorBanner from '../components/ui/ErrorBanner'
import PageHeader from '../components/ui/PageHeader'
import HourlyForecast from '../components/weather/HourlyForecast'
import PlaceRow from '../components/weather/PlaceRow'
import WeatherHero from '../components/weather/WeatherHero'
import { useFocusTitle } from '../hooks/useFocusTitle'
import { useWeatherForecasts, type WeatherRow } from '../hooks/useWeatherForecasts'
import { clockTime, temperatureRange } from '../utils/weatherFormat'
import './WeatherPage.css'

const places = [
    { name: 'Piteå', latitude: 65.32, longitude: 21.48 },
    { name: 'Bergsviken', latitude: 65.309, longitude: 21.389 },
    { name: 'Hortlax', latitude: 65.283, longitude: 21.410 },
    { name: 'Öjebyn', latitude: 65.35, longitude: 21.40 },
    { name: 'Roknäs', latitude: 65.345, longitude: 21.182 },
    { name: 'Rosvik', latitude: 65.427, longitude: 21.693 },
]

// /vader (AGENT and ADMIN), opened from the weather row in the map's area sheet with ?omrade=<area id>.
// Without a known area only the list of places is shown.
function WeatherPage() {
    const [searchParams] = useSearchParams()
    const area = findAreaById(searchParams.get('omrade'))
    const titleRef = useFocusTitle()

    return (
        <div className="weather-page">
            <PageHeader title="Väder idag" titleRef={titleRef} />
            {/* The key starts over for another area. */}
            <WeatherContent key={area?.id} area={area} />
        </div>
    )
}

function WeatherContent({ area }: { area: Area | undefined }) {
    // The selected area first, when there is one, then the places.
    const [points] = useState(() => (area ? [areaCenter(area), ...places] : places))
    const { rows, retry, retrying } = useWeatherForecasts(points)
    const [openPlace, setOpenPlace] = useState<string | null>(null)

    if (rows.length === 0) return <WeatherSkeleton withArea={area !== undefined} />

    const areaRow = area ? rows[0] : undefined
    const placeRows = area ? rows.slice(1) : rows
    const allFailed = rows.every(({ error }) => error)
    const newest = Math.max(...rows.map(({ fetchedAt }) => fetchedAt?.getTime() ?? 0))

    return (
        <div className="page weather-page__content">
            {allFailed && (
                <ErrorBanner
                    message={
                        rows.every(({ error }) => error === 'missingEndpoint')
                            ? 'Väderfunktionen är inte tillgänglig just nu.'
                            : 'Väderprognosen från SMHI kunde inte hämtas.'
                    }
                    onRetry={retry}
                    retrying={retrying}
                />
            )}

            {area && areaRow?.forecast && (
                <>
                    <WeatherHero name={area.name} forecast={areaRow.forecast} row={areaRow} />
                    {Boolean(areaRow.forecast.hourly?.length) && (
                        <section className="weather-card weather-card--hours" aria-labelledby="weather-hours">
                            <h2 id="weather-hours" className="weather-card__caption">
                                <ClockIcon />
                                Timme för timme
                            </h2>
                            <HourlyForecast forecast={areaRow.forecast} place={area.name} />
                        </section>
                    )}
                </>
            )}
            {area && !areaRow?.forecast && !allFailed && (
                <ErrorBanner
                    message={`Prognosen för ${area.name} kunde inte hämtas.`}
                    onRetry={retry}
                    retrying={retrying}
                />
            )}

            {newest > 0 && (
                <>
                    <section className="weather-page__places" aria-labelledby="weather-places">
                        <h2 id="weather-places" className="weather-page__heading">
                            {area ? 'Andra orter' : 'Orter'}
                        </h2>
                        <ul className="weather-card weather-page__list">
                            {places.map(({ name }, index) => (
                                <PlaceRow
                                    key={name}
                                    name={name}
                                    row={placeRows[index]}
                                    scale={sharedScale(placeRows)}
                                    open={openPlace === name}
                                    onToggle={() => setOpenPlace(openPlace === name ? null : name)}
                                />
                            ))}
                        </ul>
                    </section>
                    {/* SMHI's own publication time is not in the API: this is when the app fetched the forecast. */}
                    <p className="weather-page__source">
                        Källa: SMHI · uppdaterad {clockTime.format(new Date(newest))}
                    </p>
                </>
            )}
        </div>
    )
}

function sharedScale(rows: WeatherRow[]) {
    const ranges = rows
        .map(({ forecast }) => (forecast ? temperatureRange(forecast) : null))
        .filter((range) => range !== null)
    if (ranges.length === 0) return null
    return { min: Math.min(...ranges.map(({ min }) => min)), max: Math.max(...ranges.map(({ max }) => max)) }
}

function WeatherSkeleton({ withArea }: { withArea: boolean }) {
    return (
        <div className="page weather-page__content">
            <p className="visually-hidden" role="status">
                Hämtar prognoser.
            </p>
            {withArea && (
                <>
                    <div className="weather-hero weather-hero--skeleton" aria-hidden="true" />
                    <div className="weather-card weather-card--skeleton" aria-hidden="true" />
                </>
            )}
            <div className="weather-card weather-card--skeleton-list" aria-hidden="true" />
        </div>
    )
}

export default WeatherPage
