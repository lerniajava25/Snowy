export type Step = 'photo' | 'surface' | 'depth' | 'summary' | 'sent'

const STEP_TITLES: Record<Exclude<Step, 'summary'>, string> = {
    photo: 'Ta bild',
    surface: 'Väglag',
    depth: 'Snödjup',
    sent: 'Klart',
}

export const STEP_NUMBERS: Record<Exclude<Step, 'sent'>, number> = { photo: 1, surface: 2, depth: 3, summary: 4 }
export const STEP_COUNT = 4

// "Steg 2 av 4 · Väglag", from the step alone, so errors never change it. The last step is only "Steg 4 av 4":
// its heading "Kontrollera och skicka" is right below.
export function stepLabel(step: Step): string {
    if (step === 'sent') return STEP_TITLES.sent
    const number = `Steg ${STEP_NUMBERS[step]} av ${STEP_COUNT}`
    return step === 'summary' ? number : `${number} · ${STEP_TITLES[step]}`
}
