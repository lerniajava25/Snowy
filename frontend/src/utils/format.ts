const snowDepthFormat = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 2 })
const dateTimeFormat = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'medium', timeStyle: 'short' })

// 12.5 -> "12,5 cm"
export function formatSnowDepth(snowDepthCm: number): string {
    return `${snowDepthFormat.format(snowDepthCm)} cm`
}

// ISO instant -> local Swedish date and time, e.g. "4 dec. 2026 13:45"
export function formatDateTime(instant: string): string {
    return dateTimeFormat.format(new Date(instant))
}

const timeFormat = new Intl.DateTimeFormat('sv-SE', { hour: '2-digit', minute: '2-digit' })
const dayFormat = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short' })
const dayWithYearFormat = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' })

function startOfDay(date: Date): number {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

function daysAgo(instant: string, now = new Date()): number {
    return Math.round((startOfDay(now) - startOfDay(new Date(instant))) / 86_400_000)
}

// ISO instant -> "13:04"
export function formatTime(instant: string): string {
    return timeFormat.format(new Date(instant))
}

// "13:04" today, otherwise "3 dec. 13:04", so an old time is never mistaken for today's.
export function formatRecentTime(instant: string): string {
    return daysAgo(instant) === 0 ? formatTime(instant) : `${dayFormat.format(new Date(instant))} ${formatTime(instant)}`
}

// "Idag 09:40", "Igår 21:40" or "3 dec. 13:04".
export function formatDayTime(instant: string): string {
    return `${formatDayHeading(instant)} ${formatTime(instant)}`
}

// Beside a clock on a measurement card: "Idag kl. 09:40", "Igår kl. 21:40", "3 dec kl. 13:04" or
// "3 dec 2025 kl. 13:04". Swedish short months end with a period ("dec."), which reads badly before "kl.".
export function formatClockTime(instant: string, now = new Date()): string {
    return `${formatDayHeading(instant, now).replace('.', '')} kl. ${formatTime(instant)}`
}

// Today as elapsed time ("Nyss", "12 min sedan", "3 tim sedan"), earlier as "Igår 21:40" or "3 dec. 13:04".
export function formatTimeAgo(instant: string, now = new Date()): string {
    if (daysAgo(instant, now) !== 0) return formatDayTime(instant)
    const minutes = Math.floor((now.getTime() - new Date(instant).getTime()) / 60_000)
    if (minutes < 1) return 'Nyss'
    return minutes < 60 ? `${minutes} min sedan` : `${Math.floor(minutes / 60)} tim sedan`
}

// Heading for a group of reports from one day: "Idag", "Igår", "3 dec." this year, "3 dec. 2024" earlier.
export function formatDayHeading(instant: string, now = new Date()): string {
    const days = daysAgo(instant, now)
    if (days === 0) return 'Idag'
    if (days === 1) return 'Igår'
    const date = new Date(instant)
    return date.getFullYear() === now.getFullYear() ? dayFormat.format(date) : dayWithYearFormat.format(date)
}

// "14 dec kl. 10:54", or "14 dec 2025 kl. 10:54" for an earlier year.
export function formatEditedAt(instant: string, now = new Date()): string {
    const date = new Date(instant)
    const format = date.getFullYear() === now.getFullYear() ? dayFormat : dayWithYearFormat
    // Swedish short months end with a period ("dec."), which reads badly before "kl.".
    return `${format.format(date).replace('.', '')} kl. ${formatTime(instant)}`
}

// Local calendar day as "2024-12-03": unique per day, unlike the heading ("3 dec." exists every year).
function localDayKey(instant: string): string {
    const date = new Date(instant)
    const pad = (value: number) => String(value).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

// Groups items that are already sorted newest first by local calendar day.
// key identifies the day (use it as the React key); heading is the text to show.
export function groupByDay<T>(items: T[], instantOf: (item: T) => string): { key: string; heading: string; items: T[] }[] {
    const groups: { key: string; heading: string; items: T[] }[] = []
    for (const item of items) {
        const key = localDayKey(instantOf(item))
        const last = groups[groups.length - 1]
        if (last?.key === key) {
            last.items.push(item)
        } else {
            groups.push({ key, heading: formatDayHeading(instantOf(item)), items: [item] })
        }
    }
    return groups
}
