import { useState, useSyncExternalStore } from 'react'
import Button from './ui/Button'
import './AppInstallButton.css'

type InstallPrompt = Event & {
    prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let pendingPrompt: InstallPrompt | null = null
let installed = false

// Chrome can offer installation before the login or profile page mounts.
window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    pendingPrompt = event as InstallPrompt
})

window.addEventListener('appinstalled', () => {
    pendingPrompt = null
    installed = true
})

function subscribeToInstallation(onChange: () => void) {
    window.addEventListener('appinstalled', onChange)
    return () => window.removeEventListener('appinstalled', onChange)
}

function AppInstallButton() {
    const [status, setStatus] = useState<'idle' | 'opening' | 'confirmed' | 'instructions' | 'prompt-failed'>('idle')
    const appInstalled = useSyncExternalStore(subscribeToInstallation, () => installed)
    const safariStandalone = (navigator as Navigator & { standalone?: boolean }).standalone

    if (appInstalled || status === 'confirmed' || safariStandalone || window.matchMedia('(display-mode: standalone)').matches) {
        return null
    }

    const showHelp = status === 'instructions' || status === 'prompt-failed'

    async function install() {
        if (status === 'opening') return

        const prompt = pendingPrompt
        if (!prompt) {
            setStatus(showHelp ? 'idle' : 'instructions')
            return
        }

        // The browser's prompt can only be used once.
        pendingPrompt = null
        setStatus('opening')
        try {
            const result = await prompt.prompt()
            setStatus(result.outcome === 'accepted' ? 'confirmed' : 'idle')
        } catch {
            setStatus('prompt-failed')
        }
    }

    return (
        <div className="app-install">
            <Button variant="secondary" loading={status === 'opening'} onClick={() => void install()}>
                Installera Snowy
            </Button>
            {showHelp && (
                <div className="app-install__help" role="status">
                    {status === 'prompt-failed' && <p>Installationsfönstret gick inte att öppna.</p>}
                    {window.isSecureContext ? (
                        <>
                            <p>
                                <strong>iPhone och iPad:</strong> Öppna Snowy i Safari, tryck på Dela och välj Lägg till på
                                hemskärmen. Aktivera Öppna som webbapp om valet visas.
                            </p>
                            <p>
                                <strong>Chrome och Edge:</strong> Öppna webbläsarens meny och välj alternativet för att
                                installera appen eller lägga till den på startskärmen.
                            </p>
                        </>
                    ) : (
                        <p>Öppna Snowy via en HTTPS-adress för att installera appen.</p>
                    )}
                </div>
            )}
        </div>
    )
}

export default AppInstallButton
