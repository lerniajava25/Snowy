import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate, type Location } from 'react-router-dom'
import { CoordinationError, getLockNotice } from '../auth/sessionCoordination'
import {
    clearAccessToken,
    getSessionId,
    getCurrentUser,
    getSignOutNotice,
    getUnconfirmedLogoutId,
    setCurrentUser,
    subscribeToSession,
    type SignOutNotice,
} from '../auth/session'
import Logo from '../components/Logo'
import Button from '../components/ui/Button'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import ErrorBanner from '../components/ui/ErrorBanner'
import PasswordField from '../components/ui/PasswordField'
import TextField from '../components/ui/TextField'
import { ApiError, login, logout } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { fetchCurrentUser } from '../services/users'
import './LoginPage.css'

type FieldErrors = {
    email?: string
    password?: string
}

type SubmitError = {
    title?: string
    message: string
    canRetry: boolean
}

type FocusTarget = 'banner' | 'email' | 'password'

// Wrong credentials and disabled accounts get the same answer (401 INVALID_CREDENTIALS), and no field
// is singled out, so the page never reveals whether an account exists.
const INVALID_CREDENTIALS_ERROR: SubmitError = {
    title: 'Inloggningen misslyckades',
    message: 'E-post eller lösenord stämmer inte. Kontrollera och försök igen.',
    canRetry: false,
}

// Why the user was signed out, when the session ended on its own (never after a normal logout).
const SIGN_OUT_MESSAGES: Record<SignOutNotice, string> = {
    'renewal-uncertain': 'Inloggningen kunde inte förnyas säkert. Kontrollera anslutningen och logga in igen.',
    'logout-unconfirmed': 'Utloggningen kunde inte bekräftas. Försök logga ut igen innan du loggar in.',
    'logout-rejected': 'Utloggningen kunde inte bekräftas. Den tidigare sessionen kan fortfarande vara aktiv. Försök logga ut igen eller välj en ny inloggning.',
    'session-expired': 'Din inloggning har gått ut. Logga in igen.',
    'report-not-sent': 'Mätningen skickades inte. Logga in och gör om mätningen.',
}

// Only empty fields are checked here; the server validates the email format.
function validate(email: string, password: string): FieldErrors {
    const errors: FieldErrors = {}
    if (!email.trim()) errors.email = 'Ange din e-postadress.'
    if (!password) errors.password = 'Ange ditt lösenord.'
    return errors
}

// 400 field errors from the server, shown next to the fields.
function toFieldErrors(error: ApiError): FieldErrors {
    const fields = error.fieldErrors.map((fieldError) => fieldError.field)
    return {
        email: fields.includes('email') ? 'Ange en giltig e-postadress.' : undefined,
        password: fields.includes('password') ? 'Kontrollera lösenordet' : undefined,
    }
}

// Keep login-specific messages local. Retrying helps only for network and server errors.
function toSubmitError(error: unknown): SubmitError {
    if (error instanceof ApiError && error.status === 401) return INVALID_CREDENTIALS_ERROR
    if (error instanceof ApiError && error.status === 429) {
        return { message: 'För många inloggningsförsök. Försök igen senare.', canRetry: false }
    }
    const canRetry = !(error instanceof ApiError) || error.status >= 500
    return { message: getErrorMessage(error) ?? 'Något gick fel. Försök igen.', canRetry }
}

function LoginPage() {
    const navigate = useNavigate()
    // Set by RequireAuth: the page the user tried to open before signing in.
    const location = useLocation()
    // Not /profil: that is where people log out, and the next login starts on the role's start page.
    const from = (location.state as { from?: Location } | null)?.from
    const returnTo = from && from.pathname !== '/profil' ? from : '/'
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
    const [submitError, setSubmitError] = useState<SubmitError | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const current = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const signOutNotice = useSyncExternalStore(subscribeToSession, getSignOutNotice)
    const pendingId = useSyncExternalStore(subscribeToSession, getUnconfirmedLogoutId)
    const [confirmingId, setConfirmingId] = useState<string | null>(null)
    const blocked = signOutNotice === 'logout-unconfirmed'
    const recovering = signOutNotice === 'logout-rejected'

    // Focus moves to the first problem after it has rendered, so screen readers read it out.
    const [focusRequest, setFocusRequest] = useState<{ target: FocusTarget } | null>(null)
    const bannerRef = useRef<HTMLDivElement>(null)
    const emailRef = useRef<HTMLInputElement>(null)
    const passwordRef = useRef<HTMLInputElement>(null)
    useEffect(() => {
        if (!focusRequest) return
        const targets = { banner: bannerRef, email: emailRef, password: passwordRef }
        targets[focusRequest.target].current?.focus()
    }, [focusRequest])

    function showFieldErrors(errors: FieldErrors) {
        setFieldErrors(errors)
        setFocusRequest({ target: errors.email ? 'email' : 'password' })
    }

    function showSubmitError(error: SubmitError) {
        setSubmitError(error)
        setFocusRequest({ target: 'banner' })
    }

    async function submit(confirmedId?: string) {
        if (submitting || blocked) return

        const errors = validate(email, password)
        if (errors.email || errors.password) {
            setSubmitError(null)
            showFieldErrors(errors)
            return
        }

        if (recovering && !confirmedId) {
            setConfirmingId(pendingId)
            return
        }

        setSubmitting(true)
        setSubmitError(null)
        setFieldErrors({})
        const before = getSessionId()
        try {
            if (confirmedId) await login(email, password, confirmedId)
            else await login(email, password)
        } catch (error) {
            setSubmitting(false)
            if (getSessionId() !== before) return
            // The shared lock banner offers local recovery, not another login request.
            if (error instanceof CoordinationError && getLockNotice()) return
            // Everything the user entered is kept so they can correct it.
            const serverFieldErrors = error instanceof ApiError && error.status === 400 ? toFieldErrors(error) : {}
            if (serverFieldErrors.email || serverFieldErrors.password) {
                showFieldErrors(serverFieldErrors)
            } else {
                showSubmitError(toSubmitError(error))
            }
            return
        }

        const id = getSessionId()
        if (!id) {
            setSubmitting(false)
            return
        }
        try {
            // The role for role-specific UI comes from the server, never from the token.
            const user = await fetchCurrentUser()
            // The session ended (logout or 401) or a newer login replaced it while waiting: never
            // restore a profile into a session that no longer has this identity.
            if (getSessionId() !== id) {
                setSubmitting(false)
                return
            }
            setCurrentUser(user)
            navigate(returnTo, { replace: true })
        } catch {
            if (getSessionId() !== id) {
                setSubmitting(false)
                return
            }
            // Never enter the app half signed in.
            clearAccessToken()
            setSubmitting(false)
            showSubmitError({
                title: 'Inloggningen kunde inte slutföras',
                message: 'Dina kontouppgifter kunde inte hämtas. Försök igen.',
                canRetry: true,
            })
        }
    }

    function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        void submit()
    }

    if (current && !submitting) return <Navigate to={returnTo} replace />

    async function retryLogout() {
        if (submitting) return
        setSubmitError(null)
        setSubmitting(true)
        try {
            await logout()
        } catch {
            // Keep the unconfirmed notice and its explicit retry available.
            setSubmitError(null)
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <form className="login-page" onSubmit={handleSubmit} noValidate>
            <div className="login-page__content">
                <Logo variant="brand" />

                <h1 className="login-page__title">Logga in</h1>
                <p className="login-page__intro">Logga in med ditt kommunkonto.</p>

                <div className="login-page__fields">
                    {(blocked || recovering) && (
                        <ErrorBanner
                            message={SIGN_OUT_MESSAGES[recovering ? 'logout-rejected' : 'logout-unconfirmed']}
                            onRetry={() => void retryLogout()}
                            retryLabel="Försök logga ut igen"
                            retrying={submitting}
                        />
                    )}
                    {submitError && !blocked ? (
                        <ErrorBanner
                            ref={bannerRef}
                            title={submitError.title}
                            message={submitError.message}
                            onRetry={submitError.canRetry ? () => void submit() : undefined}
                            retrying={submitting}
                        />
                    ) : (
                        signOutNotice && !blocked && !recovering && (
                            <ErrorBanner
                                title="Du behöver logga in"
                                message={SIGN_OUT_MESSAGES[signOutNotice]}
                            />
                        )
                    )}

                    <TextField
                        ref={emailRef}
                        id="login-email"
                        label="E-post"
                        type="email"
                        inputMode="email"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="namn@kommun.se"
                        value={email}
                        // Read-only rather than disabled while sending, so focus is not lost.
                        readOnly={submitting || blocked}
                        onChange={(event) => {
                            setEmail(event.target.value)
                            setFieldErrors((current) => ({ ...current, email: undefined }))
                        }}
                        error={fieldErrors.email}
                    />

                    <PasswordField
                        ref={passwordRef}
                        id="login-password"
                        label="Lösenord"
                        autoComplete="current-password"
                        placeholder="Ditt lösenord"
                        value={password}
                        readOnly={submitting || blocked}
                        onChange={(event) => {
                            setPassword(event.target.value)
                            setFieldErrors((current) => ({ ...current, password: undefined }))
                        }}
                        error={fieldErrors.password}
                    />
                </div>

                <p className="login-page__help">Glömt lösenordet? Kontakta administratören i din kommun.</p>
            </div>

            <div className="login-page__actions">
                <Button type="submit" className="login-page__submit" disabled={blocked} loading={submitting && !blocked}>
                    {submitting && !blocked ? 'Loggar in…' : 'Logga in'}
                </Button>
            </div>
            <ConfirmDialog
                open={recovering && !!confirmingId && confirmingId === pendingId}
                title="Vill du logga in ändå?"
                message="Den tidigare sessionen kan fortfarande vara aktiv. Om du loggar in nu kan du inte längre försöka avsluta den härifrån."
                confirmLabel="Logga in ändå"
                cancelLabel="Avbryt"
                onCancel={() => setConfirmingId(null)}
                onConfirm={() => {
                    setConfirmingId(null)
                    if (confirmingId && recovering && confirmingId === pendingId) void submit(confirmingId)
                }}
            />
        </form>
    )
}

export default LoginPage
