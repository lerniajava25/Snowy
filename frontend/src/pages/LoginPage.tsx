import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { useLocation, useNavigate, type Location } from 'react-router-dom'
import {
    clearAccessToken,
    getAccessToken,
    getSignOutNotice,
    setAccessToken,
    setCurrentUser,
    subscribeToSession,
    type SignOutNotice,
} from '../auth/session'
import Logo from '../components/Logo'
import Button from '../components/ui/Button'
import ErrorBanner from '../components/ui/ErrorBanner'
import TextField from '../components/ui/TextField'
import { ApiError, login } from '../services/api'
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

// Everything else uses the shared Swedish messages. Retrying helps only for network and server errors.
function toSubmitError(error: unknown): SubmitError {
    if (error instanceof ApiError && error.status === 401) return INVALID_CREDENTIALS_ERROR
    const canRetry = !(error instanceof ApiError) || error.status >= 500
    return { message: getErrorMessage(error) ?? 'Något gick fel. Försök igen.', canRetry }
}

function LoginPage() {
    const navigate = useNavigate()
    // Set by RequireAuth: the page the user tried to open before signing in.
    const location = useLocation()
    const returnTo = (location.state as { from?: Location } | null)?.from ?? '/'
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [showPassword, setShowPassword] = useState(false)
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
    const [submitError, setSubmitError] = useState<SubmitError | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const signOutNotice = useSyncExternalStore(subscribeToSession, getSignOutNotice)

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

    async function submit() {
        if (submitting) return

        const errors = validate(email, password)
        if (errors.email || errors.password) {
            setSubmitError(null)
            showFieldErrors(errors)
            return
        }

        setSubmitting(true)
        setSubmitError(null)
        setFieldErrors({})
        let token: string
        try {
            token = (await login(email, password)).accessToken
        } catch (error) {
            clearAccessToken()
            setSubmitting(false)
            // Everything the user entered is kept so they can correct it.
            const serverFieldErrors = error instanceof ApiError && error.status === 400 ? toFieldErrors(error) : {}
            if (serverFieldErrors.email || serverFieldErrors.password) {
                showFieldErrors(serverFieldErrors)
            } else {
                showSubmitError(toSubmitError(error))
            }
            return
        }

        // A newer login has replaced this one (a 401 that only cleared this token does not count).
        const replaced = () => getAccessToken() !== null && getAccessToken() !== token

        setAccessToken(token)
        try {
            // The role for role-specific UI comes from the server, never from the token.
            const user = await fetchCurrentUser()
            // The session ended (logout or 401) or a newer login replaced it while waiting: never
            // restore a profile into a session that no longer holds this token.
            if (getAccessToken() !== token) {
                setSubmitting(false)
                return
            }
            setCurrentUser(user)
            navigate(returnTo, { replace: true })
        } catch {
            if (replaced()) {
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

    return (
        <form className="login-page" onSubmit={handleSubmit} noValidate>
            <div className="login-page__content">
                <Logo variant="brand" />

                <h1 className="login-page__title">Logga in</h1>
                <p className="login-page__intro">Logga in med ditt kommunkonto.</p>

                <div className="login-page__fields">
                    {submitError ? (
                        <ErrorBanner
                            ref={bannerRef}
                            title={submitError.title}
                            message={submitError.message}
                            onRetry={submitError.canRetry ? () => void submit() : undefined}
                            retrying={submitting}
                        />
                    ) : (
                        signOutNotice && <ErrorBanner title="Du har loggats ut" message={SIGN_OUT_MESSAGES[signOutNotice]} />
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
                        readOnly={submitting}
                        onChange={(event) => {
                            setEmail(event.target.value)
                            setFieldErrors((current) => ({ ...current, email: undefined }))
                        }}
                        error={fieldErrors.email}
                    />

                    <TextField
                        ref={passwordRef}
                        id="login-password"
                        label="Lösenord"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="Ditt lösenord"
                        value={password}
                        readOnly={submitting}
                        onChange={(event) => {
                            setPassword(event.target.value)
                            setFieldErrors((current) => ({ ...current, password: undefined }))
                        }}
                        error={fieldErrors.password}
                        endAdornment={
                            <button
                                type="button"
                                className="icon-button password-toggle"
                                aria-label={showPassword ? 'Dölj lösenord' : 'Visa lösenord'}
                                aria-pressed={showPassword}
                                aria-controls="login-password"
                                disabled={submitting}
                                onClick={() => setShowPassword((current) => !current)}
                            >
                                <span
                                    className={
                                        showPassword ? 'password-toggle__icon password-toggle__icon--hide' : 'password-toggle__icon'
                                    }
                                    aria-hidden="true"
                                />
                            </button>
                        }
                    />
                </div>

                <p className="login-page__help">Glömt lösenordet? Kontakta administratören i din kommun.</p>
            </div>

            <div className="login-page__actions">
                <Button type="submit" className="login-page__submit" loading={submitting}>
                    {submitting ? 'Loggar in…' : 'Logga in'}
                </Button>
            </div>
        </form>
    )
}

export default LoginPage
