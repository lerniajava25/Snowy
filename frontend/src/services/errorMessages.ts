import { CoordinationError } from '../auth/sessionCoordination'
import { ApiError, WriteNotRetriedError } from './api'

// Turns any error from the API layer into a Swedish message for the user.
// Raw backend text (detail, field error messages) is never shown.
// Returns null for cancelled requests, which need no message.
export function getErrorMessage(error: unknown): string | null {
    if (error instanceof CoordinationError) return error.message
    if (error instanceof WriteNotRetriedError) return 'Inloggningen har förnyats. Åtgärden utfördes inte. Försök igen.'
    if (error instanceof DOMException && error.name === 'AbortError') {
        return null
    }
    // fetch throws a TypeError when the server cannot be reached.
    if (!(error instanceof ApiError)) {
        return 'Det gick inte att ansluta. Kontrollera din internetanslutning och försök igen.'
    }

    switch (error.status) {
        case 400:
            if (error.code === 'INVALID_IMAGE') return 'Bilden kunde inte läsas. Välj en annan bild.'
            if (error.code === 'CURRENT_PASSWORD_INVALID') return 'Det nuvarande lösenordet är felaktigt.'
            if (error.code === 'VALIDATION_FAILED') return 'Några uppgifter är inte giltiga. Kontrollera fälten och försök igen.'
            return 'Förfrågan kunde inte behandlas. Försök igen.'
        case 401:
            if (error.code === 'INVALID_CREDENTIALS') return 'Felaktig e-postadress eller lösenord.'
            return 'Du har blivit utloggad. Logga in igen.'
        case 403:
            return 'Du har inte behörighet att göra det här.'
        case 404:
            return 'Det du söker finns inte eller är inte tillgängligt.'
        case 409:
            if (error.code === 'REPORT_VERSION_CONFLICT') {
                return 'Mätningen har ändrats sedan du öppnade den. Ladda om och gör ändringen igen.'
            }
            if (error.code === 'INVALID_STATE_TRANSITION') return 'Förfrågan har ändrats. Uppdatera och försök igen.'
            if (error.code === 'RECIPIENT_NOT_ELIGIBLE') return 'Mottagaren kan inte väljas. Välj någon annan.'
            if (error.code === 'EMAIL_UNAVAILABLE') return 'E-postadressen kan inte användas.'
            if (error.code === 'ACTIVE_ADMIN_REQUIRED') {
                return 'Du kan inte ta bort, inaktivera eller nedgradera den sista aktiva administratören. Se till att en annan administratör är aktiv först.'
            }
            return 'Åtgärden går inte att utföra just nu. Ladda om och försök igen.'
        case 413:
            return 'Bilden är för stor. Välj en bild på högst 10 MB.'
        case 415:
            return 'Filformatet stöds inte. Använd en bild i JPEG, PNG eller WebP.'
        case 429:
            return 'För många förfrågningar just nu. Vänta en stund och försök igen.'
        case 500:
            return 'Något gick fel på servern. Försök igen om en stund.'
        case 503:
            return 'Tjänsten är tillfälligt otillgänglig. Försök igen om en stund.'
        default:
            return 'Något gick fel. Försök igen.'
    }
}
