import type { BoardStatus } from './requestInfo'

export type Scope = 'mina' | 'alla'
export type View = { scope: Scope; status: BoardStatus }

export const STATUSES: BoardStatus[] = ['vantar', 'pagar', 'klara']
export const SCOPES: { id: Scope; label: string }[] = [
    { id: 'mina', label: 'Mina' },
    { id: 'alla', label: 'Alla' },
]

// Both choices are kept in the URL, so going back from a card keeps them. Without them, a USER in the middle of a
// request starts with it, and everyone else with what is waiting.
export function viewFrom(params: URLSearchParams, hasOwnTask: boolean): View {
    const status = STATUSES.find((candidate) => candidate === params.get('status'))
    const scope = SCOPES.find(({ id }) => id === params.get('visa'))?.id
    if (!status && !scope) return hasOwnTask ? { scope: 'mina', status: 'pagar' } : { scope: 'alla', status: 'vantar' }
    // Klara starts with the user's own measurements, as "Rapporter" did.
    return { status: status ?? 'vantar', scope: scope ?? (status === 'klara' ? 'mina' : 'alla') }
}

export function hintFor({ scope, status }: View, isCoordinator: boolean): string | undefined {
    if (status === 'vantar') return scope === 'alla' ? 'Öppna uppdrag som vem som helst kan ta.' : undefined
    if (status === 'klara') {
        return isCoordinator && scope === 'alla'
            ? 'Alla skickade mätningar, med och utan uppdrag.'
            : 'Dina skickade mätningar, med och utan uppdrag.'
    }
    // "Mina" also holds requests an AGENT or ADMIN created and someone else took.
    return isCoordinator ? undefined : 'Uppdrag du har tagit och inte skickat än.'
}

export type EmptyTexts = { title: string; text: string }

export function emptyTextsFor({ scope, status }: View, isCoordinator: boolean): EmptyTexts {
    if (status === 'vantar') {
        if (isCoordinator) return { title: 'Inga uppdrag väntar', text: 'Välj Ny förfrågan för att be om en mätning.' }
        return {
            title: 'Inga uppdrag väntar',
            text: 'När arbetsledningen ber om en mätning dyker den upp här. Du kan alltid göra en mätning på egen hand.',
        }
    }
    if (status === 'pagar') {
        return {
            title: 'Inga pågående uppdrag',
            text:
                isCoordinator && scope === 'alla'
                    ? 'Uppdrag som någon tar visas här tills mätningen är skickad.'
                    : 'Uppdrag som du tar visas här tills mätningen är skickad.',
        }
    }
    return {
        title: 'Inga mätningar än',
        text:
            isCoordinator && scope === 'alla'
                ? 'Mätningar från alla i organisationen visas här när de skickas.'
                : 'När du skickar en mätning hamnar den här, så att du kan se och rätta den.',
    }
}
