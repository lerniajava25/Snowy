import { describe, expect, it } from 'vitest'
import { ApiError } from './api'
import { getErrorMessage } from './errorMessages'

describe('getErrorMessage', () => {
    it('shows a Swedish message for field errors, never the server text', () => {
        const error = new ApiError(400, {
            code: 'VALIDATION_FAILED',
            detail: 'Request validation failed',
            fieldErrors: [{ field: 'snowDepthCm', code: 'Min', message: 'must be greater than or equal to 0' }],
        })

        const message = getErrorMessage(error)

        expect(message).toBe('Några uppgifter är inte giltiga. Kontrollera fälten och försök igen.')
        expect(message).not.toContain('must be')
        expect(message).not.toContain('validation')
    })

    it('says the user has been signed out on 401, and wrong login details on a failed login', () => {
        expect(getErrorMessage(new ApiError(401))).toBe('Du har blivit utloggad. Logga in igen.')
        expect(getErrorMessage(new ApiError(401, { code: 'INVALID_CREDENTIALS' }))).toBe(
            'Felaktig e-postadress eller lösenord.',
        )
    })

    it('keeps the general 429 message outside login', () => {
        expect(getErrorMessage(new ApiError(429, { code: 'RATE_LIMITED' }))).toBe(
            'För många förfrågningar just nu. Vänta en stund och försök igen.',
        )
    })

    it('says the user may not do it on 403', () => {
        expect(getErrorMessage(new ApiError(403))).toBe('Du har inte behörighet att göra det här.')
    })

    it('explains a 409 by its code, with a general text otherwise', () => {
        expect(getErrorMessage(new ApiError(409, { code: 'REPORT_VERSION_CONFLICT' }))).toBe(
            'Mätningen har ändrats sedan du öppnade den. Ladda om och gör ändringen igen.',
        )
        expect(getErrorMessage(new ApiError(409, { code: 'INVALID_STATE_TRANSITION' }))).toBe(
            'Förfrågan har ändrats. Uppdatera och försök igen.',
        )
        expect(getErrorMessage(new ApiError(409))).toBe('Åtgärden går inte att utföra just nu. Ladda om och försök igen.')
    })

    it('treats anything that is not an API answer as a connection problem', () => {
        expect(getErrorMessage(new TypeError('Failed to fetch'))).toBe(
            'Det gick inte att ansluta. Kontrollera din internetanslutning och försök igen.',
        )
        expect(getErrorMessage('something odd')).toBe(
            'Det gick inte att ansluta. Kontrollera din internetanslutning och försök igen.',
        )
    })

    it('has a general text for statuses without their own', () => {
        expect(getErrorMessage(new ApiError(418))).toBe('Något gick fel. Försök igen.')
    })

    it('says nothing for a request the app cancelled itself', () => {
        expect(getErrorMessage(new DOMException('The operation was aborted.', 'AbortError'))).toBeNull()
    })
})
