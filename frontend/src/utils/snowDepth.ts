// Snow depth is entered in whole centimetres and sent as is. The API accepts 0..9999.99 cm,
// so whole centimetres up to 9999 are always within the contract.
export const MAX_SNOW_DEPTH_CM = 9999

export type SnowDepthResult = { valid: true; cm: number } | { valid: false; error: string }

export function parseSnowDepthCm(text: string): SnowDepthResult {
    const value = text.trim()

    if (value === '') {
        return { valid: false, error: 'Ange snömängden i centimeter.' }
    }
    if (value.startsWith('-')) {
        return { valid: false, error: 'Snömängden kan inte vara negativ. Ange 0 eller mer.' }
    }
    if (!/^\d+$/.test(value)) {
        return { valid: false, error: 'Ange snömängden i hela centimeter, utan decimaler.' }
    }

    const cm = Number(value)
    if (cm > MAX_SNOW_DEPTH_CM) {
        return { valid: false, error: 'Ange högst 9 999 cm.' }
    }
    return { valid: true, cm }
}

// For the − and + buttons: one centimetre at a time, within 0..MAX_SNOW_DEPTH_CM.
export function stepSnowDepthCm(cm: number, delta: number): string {
    return String(Math.min(MAX_SNOW_DEPTH_CM, Math.max(0, cm + delta)))
}
