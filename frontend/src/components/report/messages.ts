// Validation messages shared by the report flow and the edit form of a sent report.
export const SURFACE_OTHER_REQUIRED = 'Beskriv väglaget med några ord.'
export const DEPTH_REJECTED = 'Snödjupet godtogs inte. Ange hela centimeter, från 0 till 9 999.'
export const POSITION_REJECTED = 'Platsen godtogs inte. Ändra platsen och försök igen.'
export const COMMENT_REJECTED = 'Kommentaren godtogs inte. Använd högst 1 000 tecken.'

export function commentTooLong(limit: number): string {
    return `Kommentaren är för lång. Använd högst ${limit} tecken.`
}
