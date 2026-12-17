import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './styles/tokens.css'
import './index.css'
import App from './App.tsx'
import { startSession } from './auth/sessionRuntime'
import Spinner from './components/ui/Spinner'
import ErrorBanner from './components/ui/ErrorBanner'

const root = createRoot(document.getElementById('root')!)
const session = startSession(phase => {
    root.render(
        <StrictMode>
            {phase === 'ready' ? (
                <BrowserRouter>
                    <App />
                </BrowserRouter>
            ) : phase === 'loading' ? (
                <Spinner label="Återställer inloggningen…" />
            ) : (
                <ErrorBanner
                    message={phase === 'storage-error'
                        ? 'Tillåt webbplatsdata för att kunna logga in säkert.'
                        : 'Kontouppgifterna kunde inte hämtas. Försök igen.'}
                    onRetry={() => session.retry()}
                />
            )}
        </StrictMode>,
    )
})

if (import.meta.hot) import.meta.hot.dispose(() => session.dispose())
