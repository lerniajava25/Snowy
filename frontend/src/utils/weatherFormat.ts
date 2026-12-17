import type { PrecipitationRange, WeatherForecast, WeatherHour } from '../services/weather'

// Swedish formatting for SMHI forecasts, shared by "Väder idag" and the area sheet's weather row.
// Null means "unknown", never zero: callers leave unknown values out instead of showing 0.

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

// One line for the area sheet, e.g. "−6 °C · Snö 0,5–1,2 mm · Vind 4 m/s". The amount is for the rest of today;
// "idag" does not fit at 390px.
// Unknown (null) values are left out; null when nothing is known at all.
export function weatherSummary(forecast: WeatherForecast): string | null {
    const parts = weatherParts(forecast)
    return parts.length > 0 ? parts.join(' · ') : null
}

// The same values as one sentence part for screen readers, e.g. "−6 °C, ingen nederbörd, vind 4 m/s".
export function weatherSummaryLabel(forecast: WeatherForecast): string {
    return weatherParts(forecast)
        .map((part) => part.charAt(0).toLowerCase() + part.slice(1))
        .join(', ')
}

function weatherParts(forecast: WeatherForecast): string[] {
    const parts: string[] = []

    if (forecast.temperatureC != null) parts.push(`${amount.format(forecast.temperatureC)} °C`)

    const range = forecast.todayPrecipitationRange
    const millimeters = forecast.todayPrecipitationMm
    if (range || millimeters != null) {
        const none = range ? range.maxMm === 0 : millimeters === 0
        if (none) {
            parts.push('Ingen nederbörd')
        } else {
            const types = forecast.precipitationFrom
                ? dailyPrecipitationTypes(forecast.precipitationFrom, forecast.hourly)
                : ''
            parts.push(`${types || 'Nederbörd'} ${precipitationText(range, millimeters, 'mm')}`)
        }
    }

    if (forecast.windSpeedMps != null) parts.push(`Vind ${amount.format(forecast.windSpeedMps)} m/s`)

    return parts
}

// "−14,1°"
export function degrees(celsius: number) {
    // || 0 turns −0 into 0.
    return `${amount.format(Math.round(celsius * 10) / 10 || 0)}°`
}

// "−14°"
export function wholeDegrees(celsius: number) {
    return `${amount.format(Math.round(celsius) || 0)}°`
}

const clockHour = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit' })

function isWet(hour: WeatherHour) {
    return (hour.precipitationRange?.maxMm ?? hour.precipitationMm ?? 0) > 0
}

// The hours left of today, Swedish time. The API never returns hours that have passed.
function hoursToday({ hourly = [] }: WeatherForecast) {
    if (hourly.length === 0) return []
    const today = forecastDate.format(new Date(hourly[0].startsAt))
    return hourly.filter((hour) => forecastDate.format(new Date(hour.startsAt)) === today)
}

// Lowest and highest temperature from now until midnight; null when no temperature is known.
export function temperatureRange(forecast: WeatherForecast): { min: number; max: number } | null {
    const temperatures = [forecast.temperatureC, ...hoursToday(forecast).map((hour) => hour.temperatureC)].filter(
        (temperature) => temperature != null,
    )
    if (temperatures.length === 0) return null
    return { min: Math.min(...temperatures), max: Math.max(...temperatures) }
}

export type TodayPrecipitation = {
    none: boolean
    // "0", "2–4" or "Under 0,1", in mm.
    amount: string
    // "Snö", "Regn", "Snö, Regn"; "Nederbörd" when the type is unknown.
    type: string
    // "13", the hour it starts. Null when nothing falls, when it already falls or when the hour is unknown.
    fromHour: string | null
}

// What is left of today's precipitation; null when SMHI gives no amount.
export function todayPrecipitation(forecast: WeatherForecast): TodayPrecipitation | null {
    const min = forecast.todayPrecipitationRange?.minMm ?? forecast.todayPrecipitationMm
    const max = forecast.todayPrecipitationRange?.maxMm ?? forecast.todayPrecipitationMm
    if (min == null || max == null) return null
    const hours = hoursToday(forecast)
    const firstWet = hours.findIndex(isWet)
    const [low, high] = [amount.format(min), amount.format(max)]
    let text = low === high ? high : `${low}–${high}`
    if (max > 0 && max < 0.1) text = 'Under 0,1'

    return {
        none: max === 0,
        amount: text,
        type: (hours.length > 0 && dailyPrecipitationTypes(hours[0].startsAt, hours)) || 'Nederbörd',
        fromHour: max > 0 && firstWet > 0 ? clockHour.format(new Date(hours[firstWet].startsAt)) : null,
    }
}

// "Snö 2–4 mm från kl. 13", or without the hour when it is unknown or already falling. Not for "none".
export function precipitationHeadline({ type, amount: millimeters, fromHour }: TodayPrecipitation) {
    return `${type} ${millimeters.toLowerCase()} mm${fromHour ? ` från kl. ${fromHour}` : ''}`
}

export function windLabel(metersPerSecond: number) {
    // Rounded like the number beside it, so 3.96 is "4 m/s, Måttlig vind".
    const speed = Math.round(metersPerSecond * 10) / 10
    if (speed < 4) return 'Svag vind'
    if (speed < 8) return 'Måttlig vind'
    if (speed <= 14) return 'Frisk vind'
    return 'Hård vind'
}

export type HourColumn = {
    startsAt: string
    // "Nu" or "15"
    label: string
    temperature: string | null
    // What falls during the hour, UNKNOWN when only the amount is known; null when it is dry or not known.
    precipitation: 'RAIN' | 'SNOW' | 'MIXED' | 'UNKNOWN' | null
    // For screen readers: "kl. 15, −14 grader, uppehåll".
    description: string
}

// One column per hour. An hour's temperature belongs to its end (endsAt), so the temperature at 15:00 comes from
// the hour before, while the precipitation is what falls from 15:00 to 16:00.
export function hourColumns({ temperatureC, hourly = [] }: WeatherForecast): HourColumn[] {
    return hourly.map((hour, index) => {
        const isNow = index === 0
        const clock = clockHour.format(new Date(hour.startsAt))
        const celsius = isNow ? temperatureC : hourly[index - 1].temperatureC
        const wet = isWet(hour)
        const known = hour.precipitationRange != null || hour.precipitationMm != null

        return {
            startsAt: hour.startsAt,
            label: isNow ? 'Nu' : clock,
            temperature: celsius == null ? null : wholeDegrees(celsius),
            precipitation: wet ? (hour.precipitationType ?? 'UNKNOWN') : null,
            description: [
                isNow ? 'Nu' : `kl. ${clock}`,
                celsius == null ? null : spokenDegrees(celsius),
                known ? (wet ? (precipitationLabel(hour) ?? 'nederbörd').toLowerCase() : 'uppehåll') : null,
            ]
                .filter((part) => part !== null)
                .join(', '),
        }
    })
}

function spokenDegrees(celsius: number) {
    const rounded = Math.round(celsius) || 0
    return `${amount.format(rounded)} ${Math.abs(rounded) === 1 ? 'grad' : 'grader'}`
}
