import { useState, useSyncExternalStore } from 'react'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import ErrorBanner from '../components/ui/ErrorBanner'
import Notice from '../components/ui/Notice'
import { getLockNotice, recoverAbandonedClaim, subscribeToLockNotice } from './sessionCoordination'

const messages = {
    busy: 'Ett lokalt lås hindrar inloggning och utloggning. Vänta tills andra Snowy-flikar är klara. Om låset finns kvar kan du försöka återställa det.',
    release: 'Det gick inte att bekräfta att det lokala låset frigjordes. Det kan hindra nästa inloggning eller utloggning.',
    blocked: 'En annan anslutning blockerar återställningen. Låt pågående åtgärder bli klara och stäng övriga Snowy-flikar innan du försöker igen.',
    unsafe: 'Låset kan inte återställas säkert. Ett tidigare anrop kan fortfarande pågå eller låsets ägare kan inte verifieras. Vänta och kontakta administratören om problemet kvarstår.',
    unavailable: 'Webbläsaren kan inte hantera inloggningslåset. Kontrollera att webbplatsdata tillåts. Radera inte webbplatsdata.',
}

export default function LockRecovery() {
    const notice = useSyncExternalStore(subscribeToLockNotice, getLockNotice)
    if (!notice) return null
    if (notice === 'recovered' || notice === 'missing') {
        return (
            <Notice variant="info">
                {notice === 'recovered' ? 'Det lokala låset har återställts.' : 'Det finns inget lokalt lås kvar.'}
                {' '}Detta bekräftar ingen utloggning. Försök själv logga in eller slutföra utloggningen igen.
            </Notice>
        )
    }

    if (notice === 'unsafe' || notice === 'unavailable') return <ErrorBanner message={messages[notice]} />
    return <RecoveryAction key={notice} message={messages[notice]} />
}

function RecoveryAction({ message }: { message: string }) {
    const [confirming, setConfirming] = useState(false)
    const [pending, setPending] = useState(false)

    async function recover() {
        setConfirming(false)
        if (pending) return
        setPending(true)
        try {
            await recoverAbandonedClaim()
        } catch {
            // The coordinator publishes the reason without exposing browser errors.
        } finally {
            setPending(false)
        }
    }

    return (
        <>
            <ErrorBanner
                message={message}
                retryLabel="Återställ lokalt lås"
                onRetry={() => setConfirming(true)}
                retrying={pending}
            />
            <ConfirmDialog
                open={confirming}
                title="Återställ det lokala låset?"
                message="Snowy tar bara bort låset om det kan göras säkert. Du loggas varken in eller ut. En obekräftad utloggning behöver du själv försöka slutföra."
                confirmLabel="Återställ låset"
                cancelLabel="Avbryt"
                onConfirm={() => void recover()}
                onCancel={() => setConfirming(false)}
            />
        </>
    )
}
