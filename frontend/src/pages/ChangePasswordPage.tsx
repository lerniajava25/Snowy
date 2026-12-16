import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import Button from '../components/ui/Button'
import ErrorBanner from '../components/ui/ErrorBanner'
import PageHeader from '../components/ui/PageHeader'
import PasswordField from '../components/ui/PasswordField'
import { useFocusTitle } from '../hooks/useFocusTitle'
import { useGoBack } from '../hooks/useGoBack'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { changeOwnPassword } from '../services/users'
import { isPasswordTooLong, isPasswordTooShort } from '../utils/password'
import type { ProfileLocationState } from './ProfilePage'
import './ChangePasswordPage.css'

type Field = 'current' | 'next' | 'repeat'
type FieldErrors = Partial<Record<Field, string>>
type SubmitError = { message: string; canRetry: boolean }

// Existing passwords can be shorter than the minimum for new passwords.
function validate(current: string, next: string, repeat: string): FieldErrors {
    const errors: FieldErrors = {}
    if (!current) errors.current = 'Ange ditt nuvarande lösenord.'
    if (!next) errors.next = 'Ange ett nytt lösenord.'
    else if (isPasswordTooShort(next)) errors.next = 'Lösenordet måste innehålla minst 8 tecken.'
    else if (isPasswordTooLong(next)) errors.next = 'Lösenordet är för långt.'
    if (!repeat) errors.repeat = 'Upprepa det nya lösenordet.'
    else if (next && repeat !== next) errors.repeat = 'Lösenorden matchar inte.'
    return errors
}

const FIELD_ORDER: Field[] = ['current', 'next', 'repeat']

// /profil/losenord. PUT /users/me/password changes the signed-in user's own password (every role).
// The design only shows the two new-password fields; the endpoint also requires the current password.
function ChangePasswordPage() {
    const navigate = useNavigate()
    const goBack = useGoBack('/profil')
    const titleRef = useFocusTitle()
    const [values, setValues] = useState<Record<Field, string>>({ current: '', next: '', repeat: '' })
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
    const [submitError, setSubmitError] = useState<SubmitError | null>(null)
    const [submitting, setSubmitting] = useState(false)
    // Guards against a second submit before React has re-rendered with submitting = true.
    const inFlight = useRef(false)
    // Someone who has left for another page is not pulled back to the profile when the save finishes.
    const mounted = useRef(true)
    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
        }
    }, [])

    const [focusRequest, setFocusRequest] = useState<{ target: Field | 'banner' } | null>(null)
    const bannerRef = useRef<HTMLDivElement>(null)
    const currentRef = useRef<HTMLInputElement>(null)
    const nextRef = useRef<HTMLInputElement>(null)
    const repeatRef = useRef<HTMLInputElement>(null)
    useEffect(() => {
        if (!focusRequest) return
        const targets = { banner: bannerRef, current: currentRef, next: nextRef, repeat: repeatRef }
        targets[focusRequest.target].current?.focus()
    }, [focusRequest])

    function showFieldErrors(errors: FieldErrors) {
        setFieldErrors(errors)
        const first = FIELD_ORDER.find((field) => errors[field])
        if (first) setFocusRequest({ target: first })
    }

    async function submit() {
        if (inFlight.current) return

        const errors = validate(values.current, values.next, values.repeat)
        if (Object.keys(errors).length > 0) {
            setSubmitError(null)
            showFieldErrors(errors)
            return
        }

        inFlight.current = true
        setSubmitting(true)
        setSubmitError(null)
        setFieldErrors({})
        try {
            await changeOwnPassword({ currentPassword: values.current, newPassword: values.next })
            // Already back on the profile: still show the confirmation there.
            if (!mounted.current && window.location.pathname !== '/profil') return
            const state: ProfileLocationState = { passwordChanged: true }
            navigate('/profil', { replace: true, state })
        } catch (error) {
            // Everything the user typed stays, so they can correct it.
            inFlight.current = false
            setSubmitting(false)
            // 401: the session has ended and RequireAuth shows the login page.
            if (error instanceof ApiError && error.status === 401) return
            if (error instanceof ApiError && error.code === 'CURRENT_PASSWORD_INVALID') {
                showFieldErrors({ current: getErrorMessage(error) ?? undefined })
                return
            }
            if (error instanceof ApiError && error.fieldErrors.some((fieldError) => fieldError.field === 'newPassword')) {
                showFieldErrors({ next: 'Det nya lösenordet kan inte användas. Kontrollera det och försök igen.' })
                return
            }
            const canRetry = !(error instanceof ApiError) || error.status >= 500 || error.status === 429
            setSubmitError({ message: getErrorMessage(error) ?? 'Något gick fel. Försök igen.', canRetry })
            setFocusRequest({ target: 'banner' })
        }
    }

    function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        void submit()
    }

    function update(field: Field, value: string) {
        setValues((current) => ({ ...current, [field]: value }))
        setFieldErrors((current) => ({ ...current, [field]: undefined }))
    }

    return (
        <>
            {/* The arrow and "Tillbaka" under the form do the same thing. */}
            <PageHeader title="Byt lösenord" onBack={goBack} titleRef={titleRef} />
            <form className="page change-password" onSubmit={handleSubmit} noValidate>
                {submitError && (
                    <ErrorBanner
                        ref={bannerRef}
                        title="Lösenordet kunde inte ändras"
                        message={submitError.message}
                        onRetry={submitError.canRetry ? () => void submit() : undefined}
                        retrying={submitting}
                    />
                )}

                <PasswordField
                    ref={currentRef}
                    id="current-password"
                    label="Nuvarande lösenord"
                    autoComplete="current-password"
                    placeholder="Ditt nuvarande lösenord"
                    value={values.current}
                    readOnly={submitting}
                    onChange={(event) => update('current', event.target.value)}
                    error={fieldErrors.current}
                />
                <PasswordField
                    ref={nextRef}
                    id="new-password"
                    label="Nytt lösenord"
                    autoComplete="new-password"
                    placeholder="Ditt nya lösenord"
                    value={values.next}
                    readOnly={submitting}
                    onChange={(event) => update('next', event.target.value)}
                    error={fieldErrors.next}
                />
                <PasswordField
                    ref={repeatRef}
                    id="repeat-password"
                    label="Upprepa nytt lösenord"
                    autoComplete="new-password"
                    placeholder="Ditt nya lösenord"
                    value={values.repeat}
                    readOnly={submitting}
                    onChange={(event) => update('repeat', event.target.value)}
                    error={fieldErrors.repeat}
                />

                <div className="change-password__actions">
                    <Button type="submit" loading={submitting}>
                        {submitting ? 'Sparar…' : 'Fortsätt'}
                    </Button>
                    <Button variant="secondary" onClick={goBack} disabled={submitting}>
                        Tillbaka
                    </Button>
                </div>
            </form>
        </>
    )
}

export default ChangePasswordPage
