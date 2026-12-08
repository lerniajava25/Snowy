import type { PrecipitationRange, WeatherForecast, WeatherHour } from '../services/weather'

// Swedish formatting for SMHI forecasts, shared by WeatherPanel and the area sheet summary.
// Null means "unknown", never zero: callers leave unknown values out instead of showing 0.

export const forecastTime = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
})
export const clockTime = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit',
})
const forecastDate = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit',
})
// sv-SE uses the real minus sign (−6), not a hyphen.
export const amount = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 1 })
const precipitationAmount = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const precipitationLabels = { RAIN: 'Regn', SNOW: 'Snö', MIXED: 'Snö/regn' }

export function precipitationText(
    range: PrecipitationRange | null | undefined,
    millimeters: number | null | undefined,
    unitLabel = 'mm nederbörd',
) {
    if (range) {
        if (range.maxMm > 0 && range.maxMm < 0.1) return `Under 0,1 ${unitLabel}`
        return `${precipitationAmount.format(range.minMm)}–${precipitationAmount.format(range.maxMm)} ${unitLabel}`
    }
    if (millimeters == null) return 'Okänt hur mycket nederbörd som väntas'
    if (millimeters > 0 && millimeters < 0.1) return `Under 0,1 ${unitLabel}`
    return `${precipitationAmount.format(millimeters)} ${unitLabel}`
}

export function precipitationLabel(hour: WeatherHour) {
    if ((hour.precipitationRange?.maxMm ?? hour.precipitationMm) === 0) return null

    return hour.precipitationType ? precipitationLabels[hour.precipitationType] : null
}

export function dailyPrecipitationTypes(from: string, hours: WeatherHour[] = []) {
    const forecastDay = forecastDate.format(new Date(from))
    const types = hours
        .filter(hour => forecastDate.format(new Date(hour.startsAt)) === forecastDay)
        .map(precipitationLabel)
        .filter(type => type !== null)

    return [...new Set(types)].join(', ')
}

// One line for the area sheet, e.g. "−6 °C · Snö 0,5–1,2 mm idag · Vind 4 m/s".
// Unknown (null) values are left out; null when nothing is known at all.
export function weatherSummary(forecast: WeatherForecast): string | null {
    const parts: string[] = []

    if (forecast.temperatureC != null) parts.push(`${amount.format(forecast.temperatureC)} °C`)

    const range = forecast.todayPrecipitationRange
    const millimeters = forecast.todayPrecipitationMm
    if (range || millimeters != null) {
        const none = range ? range.maxMm === 0 : millimeters === 0
        if (none) {
            parts.push('Ingen nederbörd idag')
        } else {
            const types = forecast.precipitationFrom
                ? dailyPrecipitationTypes(forecast.precipitationFrom, forecast.hourly)
                : ''
            parts.push(`${types || 'Nederbörd'} ${precipitationText(range, millimeters, 'mm idag')}`)
        }
    }

    if (forecast.windSpeedMps != null) parts.push(`Vind ${amount.format(forecast.windSpeedMps)} m/s`)

    return parts.length > 0 ? parts.join(' · ') : null
}
