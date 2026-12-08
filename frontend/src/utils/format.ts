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

// Heading for a group of reports from one day: "Idag", "Igår" or "3 dec.".
export function formatDayHeading(instant: string): string {
    const days = daysAgo(instant)
    if (days === 0) return 'Idag'
    if (days === 1) return 'Igår'
    return dayFormat.format(new Date(instant))
}

// Groups items that are already sorted newest first by local calendar day.
export function groupByDay<T>(items: T[], instantOf: (item: T) => string): { heading: string; items: T[] }[] {
    const groups: { heading: string; items: T[] }[] = []
    for (const item of items) {
        const heading = formatDayHeading(instantOf(item))
        const last = groups[groups.length - 1]
        if (last?.heading === heading) {
            last.items.push(item)
        } else {
            groups.push({ heading, items: [item] })
        }
    }
    return groups
}
