// Snow depth is entered in whole millimetres; the API takes centimetres (0..9999.99, max two decimals).
// Whole millimetres divided by 10 always have at most one decimal, so the conversion never needs rounding.
export const MAX_SNOW_DEPTH_MM = 99_999

export type SnowDepthResult = { valid: true; mm: number } | { valid: false; error: string }

export function parseSnowDepthMm(text: string): SnowDepthResult {
    const value = text.trim()

    if (value === '') {
        return { valid: false, error: 'Ange snömängden i millimeter.' }
    }
    if (value.startsWith('-')) {
        return { valid: false, error: 'Snömängden kan inte vara negativ. Ange 0 eller mer.' }
    }
    if (!/^\d+$/.test(value)) {
        return { valid: false, error: 'Ange snömängden i hela millimeter, utan decimaler.' }
    }

    const mm = Number(value)
    if (mm > MAX_SNOW_DEPTH_MM) {
        return { valid: false, error: 'Ange högst 99 999 mm.' }
    }
    return { valid: true, mm }
}

// 25 mm -> 2.5 cm
export function mmToCm(mm: number): number {
    return mm / 10
}
