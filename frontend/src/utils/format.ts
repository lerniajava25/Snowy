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
