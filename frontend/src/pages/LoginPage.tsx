import { useState, type FormEvent } from 'react'
import { useLocation, useNavigate, type Location } from 'react-router-dom'
import { clearAccessToken, getAccessToken, setAccessToken, setCurrentUser } from '../auth/session'
import Logo from '../components/Logo'
import Button from '../components/ui/Button'
import ErrorBanner from '../components/ui/ErrorBanner'
import TextField from '../components/ui/TextField'
import { ApiError, login } from '../services/api'
import { fetchCurrentUser } from '../services/users'
import './LoginPage.css'

type FieldErrors = {
    email?: string
    password?: string
}

type SubmitError = {
    message: string
    canRetry: boolean
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function validate(email: string, password: string): FieldErrors {
    const errors: FieldErrors = {}
    const trimmedEmail = email.trim()

    if (!trimmedEmail) {
        errors.email = 'Ange din e-postadress.'
    } else if (!emailPattern.test(trimmedEmail)) {
        errors.email = 'Ange en giltig e-postadress.'
    }
    if (!password) {
        errors.password = 'Ange ditt lösenord.'
    }

    return errors
}

// Maps failures to Swedish messages. Raw server or network errors are never shown.
function toSubmitError(error: unknown): SubmitError {
    if (error instanceof ApiError) {
        if (error.status === 401) {
            return { message: 'Felaktigt lösenord eller e-postadress', canRetry: false }
        }
        if (error.status === 429) {
            return { message: 'För många inloggningsförsök. Vänta en stund och försök igen.', canRetry: false }
        }
        return { message: 'Inloggningen fungerar inte just nu. Försök igen om en stund.', canRetry: true }
    }
    return { message: 'Det gick inte att ansluta. Kontrollera din internetanslutning.', canRetry: true }
}

function LoginPage() {
    const navigate = useNavigate()
    // Set by RequireAuth: the page the user tried to open before signing in.
    const location = useLocation()
    const returnTo = (location.state as { from?: Location } | null)?.from ?? '/'
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
    const [submitError, setSubmitError] = useState<SubmitError | null>(null)
    const [submitting, setSubmitting] = useState(false)

    async function submit() {
        if (submitting) return

        const errors = validate(email, password)
        setFieldErrors(errors)
        if (errors.email || errors.password) return

        setSubmitting(true)
        setSubmitError(null)
        let token: string
        try {
            token = (await login(email, password)).accessToken
        } catch (error) {
            clearAccessToken()
            // Keep what the user entered so they can correct it.
            setSubmitError(toSubmitError(error))
            setSubmitting(false)
            return
        }

        setAccessToken(token)
        try {
            // The role for role-specific UI comes from the server, not from the token.
            const user = await fetchCurrentUser()
            // Ignore the result if a newer session has replaced this one meanwhile.
            if (getAccessToken() !== token) return setSubmitting(false)
            setCurrentUser(user)
            navigate(returnTo, { replace: true })
        } catch {
            if (getAccessToken() !== token) return setSubmitting(false)
            // Do not leave a half-started session. The credentials were correct, so say so.
            clearAccessToken()
            setSubmitError({
                message: 'Dina kontouppgifter kunde inte hämtas, så inloggningen slutfördes inte. Försök igen.',
                canRetry: true,
            })
            setSubmitting(false)
        }
    }

    function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        void submit()
    }

    return (
        <div className="page login-page">
            <div className="login-page__brand">
                <Logo size="xl" />
            </div>

            <h1 className="login-page__title">Logga in</h1>

            <form className="login-form" onSubmit={handleSubmit} noValidate>
                {submitError && (
                    <ErrorBanner
                        message={submitError.message}
                        onRetry={submitError.canRetry ? () => void submit() : undefined}
                        retrying={submitting}
                    />
                )}

                <TextField
                    id="login-email"
                    label="E-post"
                    type="email"
                    inputMode="email"
                    autoComplete="username"
                    placeholder="exempel@epost.com"
                    value={email}
                    onChange={(event) => {
                        setEmail(event.target.value)
                        setFieldErrors((current) => ({ ...current, email: undefined }))
                    }}
                    error={fieldErrors.email}
                    disabled={submitting}
                />

                <TextField
                    id="login-password"
                    label="Lösenord"
                    type="password"
                    autoComplete="current-password"
                    placeholder="••••••••••••"
                    value={password}
                    onChange={(event) => {
                        setPassword(event.target.value)
                        setFieldErrors((current) => ({ ...current, password: undefined }))
                    }}
                    error={fieldErrors.password}
                    disabled={submitting}
                />

                <Button type="submit" className="login-form__submit" loading={submitting}>
                    Logga in
                </Button>
            </form>
        </div>
    )
}

export default LoginPage
