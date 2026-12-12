import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { WarningIcon } from '../components/icons'
import Button from '../components/ui/Button'
import ErrorBanner from '../components/ui/ErrorBanner'
import PageHeader from '../components/ui/PageHeader'
import PasswordField from '../components/ui/PasswordField'
import SelectField from '../components/ui/SelectField'
import TextField from '../components/ui/TextField'
import { useFocusTitle } from '../hooks/useFocusTitle'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { createUser } from '../services/users'
import type { Role } from '../types/api'
import { roleLabels } from '../types/labels'
import { isPasswordTooLong } from '../utils/password'
import type { UserDetailLocationState } from './UserDetailPage'
import './admin.css'

type Field = 'firstName' | 'lastName' | 'email' | 'role' | 'password' | 'repeat'
type FieldErrors = Partial<Record<Field, string>>
type Values = Record<Exclude<Field, 'role'>, string> & { role: Role }

const FIELD_ORDER: Field[] = ['firstName', 'lastName', 'email', 'role', 'password', 'repeat']
const ROLES: Role[] = ['USER', 'AGENT', 'ADMIN']
const MAX_NAME_LENGTH = 100
const MAX_EMAIL_LENGTH = 255
// A light check only; the backend validates the address.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Checked on submit only. Names and email are trimmed like the backend does; passwords never are.
function validate(values: Values): FieldErrors {
    const errors: FieldErrors = {}
    const firstName = values.firstName.trim()
    const lastName = values.lastName.trim()
    const email = values.email.trim()

    if (!firstName) errors.firstName = 'Ange förnamn.'
    else if (firstName.length > MAX_NAME_LENGTH) errors.firstName = 'Förnamnet får vara högst 100 tecken.'
    if (!lastName) errors.lastName = 'Ange efternamn.'
    else if (lastName.length > MAX_NAME_LENGTH) errors.lastName = 'Efternamnet får vara högst 100 tecken.'
    if (!email) errors.email = 'Ange en e-postadress.'
    else if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
        errors.email = 'Ange en giltig e-postadress, till exempel namn@kommun.se.'
    }
    if (!values.password) errors.password = 'Ange ett lösenord.'
    else if (isPasswordTooLong(values.password)) errors.password = 'Lösenordet är för långt.'
    if (!values.repeat) errors.repeat = 'Upprepa lösenordet.'
    else if (values.password && values.repeat !== values.password) errors.repeat = 'Lösenorden matchar inte.'
    return errors
}

// 400 VALIDATION_FAILED field errors from the server, shown next to the fields (never the raw server text).
const SERVER_FIELD_MESSAGES: Record<string, [Field, string]> = {
    firstName: ['firstName', 'Kontrollera förnamnet.'],
    lastName: ['lastName', 'Kontrollera efternamnet.'],
    email: ['email', 'Ange en giltig e-postadress.'],
    role: ['role', 'Välj en roll.'],
    password: ['password', 'Kontrollera lösenordet.'],
}

function toFieldErrors(error: ApiError): FieldErrors {
    const errors: FieldErrors = {}
    for (const fieldError of error.fieldErrors) {
        const mapped = SERVER_FIELD_MESSAGES[fieldError.field]
        if (mapped) errors[mapped[0]] = mapped[1]
    }
    return errors
}

// The message in the red alert: what went wrong, matched to the cause.
function toSubmitMessage(error: unknown): string {
    // No response: POST /users has no idempotency, so the account may exist already (docs/api-contract.md).
    if (!(error instanceof ApiError)) {
        return 'Vi fick inget svar från servern. Kontot kan ha skapats. Kontrollera listan innan du försöker igen.'
    }
    if (error.code === 'EMAIL_UNAVAILABLE') return `${getErrorMessage(error)} Prova en annan.`
    return getErrorMessage(error) ?? 'Något gick fel. Försök igen.'
}

// /admin/anvandare/ny, ADMIN only. POST /users: the backend assigns the admin's organization.
// The design has only email and passwords; the contract also requires first name, last name and role.
function AddUserPage() {
    const navigate = useNavigate()
    const titleRef = useFocusTitle()
    const [values, setValues] = useState<Values>({
        firstName: '',
        lastName: '',
        email: '',
        role: 'USER',
        password: '',
        repeat: '',
    })
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
    const [submitError, setSubmitError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)
    // One POST per tap: guards before React has re-rendered with submitting = true.
    const inFlight = useRef(false)
    // An admin who has left the form is not pulled back to the new user when the POST finishes.
    const mounted = useRef(true)
    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
        }
    }, [])

    // Focus moves to the first problem after it has rendered, so screen readers read it out.
    const [focusRequest, setFocusRequest] = useState<{ target: Field | 'banner' } | null>(null)
    const bannerRef = useRef<HTMLDivElement>(null)
    const firstNameRef = useRef<HTMLInputElement>(null)
    const lastNameRef = useRef<HTMLInputElement>(null)
    const emailRef = useRef<HTMLInputElement>(null)
    const roleRef = useRef<HTMLSelectElement>(null)
    const passwordRef = useRef<HTMLInputElement>(null)
    const repeatRef = useRef<HTMLInputElement>(null)
    useEffect(() => {
        if (!focusRequest) return
        const targets = {
            banner: bannerRef,
            firstName: firstNameRef,
            lastName: lastNameRef,
            email: emailRef,
            role: roleRef,
            password: passwordRef,
            repeat: repeatRef,
        }
        targets[focusRequest.target].current?.focus()
    }, [focusRequest])

    async function submit() {
        if (inFlight.current) return

        const errors = validate(values)
        if (Object.keys(errors).length > 0) {
            setSubmitError(null)
            setFieldErrors(errors)
            setFocusRequest({ target: FIELD_ORDER.find((field) => errors[field]) ?? 'banner' })
            return
        }

        inFlight.current = true
        setSubmitting(true)
        setSubmitError(null)
        setFieldErrors({})
        try {
            const created = await createUser({
                firstName: values.firstName.trim(),
                lastName: values.lastName.trim(),
                email: values.email.trim(),
                role: values.role,
                password: values.password,
                enabled: true,
            })
            if (!mounted.current) return
            const state: UserDetailLocationState = { notice: 'created' }
            // Replace: going back from the new user's page leads to the list, not to an empty form.
            navigate(`/admin/anvandare/${created.id}`, { replace: true, state })
        } catch (error) {
            // Everything the user entered stays, so they can correct it.
            inFlight.current = false
            setSubmitting(false)
            if (error instanceof DOMException && error.name === 'AbortError') return
            // 401: the session has ended and RequireAuth shows the login page.
            if (error instanceof ApiError && error.status === 401) return
            if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') setFieldErrors(toFieldErrors(error))
            setSubmitError(toSubmitMessage(error))
            setFocusRequest({ target: 'banner' })
        }
    }

    function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        void submit()
    }

    function update<K extends keyof Values>(field: K, value: Values[K]) {
        setValues((current) => ({ ...current, [field]: value }))
        setFieldErrors((current) => ({ ...current, [field]: undefined }))
    }

    // Back to the list: through history when we came from there, otherwise straight to it.
    function goBack() {
        const historyIndex = (window.history.state as { idx?: number } | null)?.idx ?? 0
        if (historyIndex > 0) navigate(-1)
        else navigate('/admin/anvandare', { replace: true })
    }

    return (
        <>
            {/* No header back button: "Tillbaka" under the form replaces it, like on "Byt lösenord". */}
            <PageHeader title="Lägg till användare" showBack={false} titleRef={titleRef} />
            <form className="page admin-form" onSubmit={handleSubmit} noValidate>
                {submitError && (
                    <ErrorBanner
                        ref={bannerRef}
                        icon={WarningIcon}
                        title="Användaren kunde inte läggas till"
                        message={submitError}
                    />
                )}

                <h2 className="form-section-title">Fyll i uppgifter</h2>

                <TextField
                    ref={firstNameRef}
                    id="user-first-name"
                    label="Förnamn"
                    required
                    autoComplete="off"
                    value={values.firstName}
                    readOnly={submitting}
                    onChange={(event) => update('firstName', event.target.value)}
                    error={fieldErrors.firstName}
                />
                <TextField
                    ref={lastNameRef}
                    id="user-last-name"
                    label="Efternamn"
                    required
                    autoComplete="off"
                    value={values.lastName}
                    readOnly={submitting}
                    onChange={(event) => update('lastName', event.target.value)}
                    error={fieldErrors.lastName}
                />
                <TextField
                    ref={emailRef}
                    id="user-email"
                    label="E-post"
                    type="email"
                    required
                    inputMode="email"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="namn@kommun.se"
                    value={values.email}
                    readOnly={submitting}
                    onChange={(event) => update('email', event.target.value)}
                    error={fieldErrors.email}
                />
                <SelectField
                    ref={roleRef}
                    id="user-role"
                    label="Roll"
                    value={values.role}
                    disabled={submitting}
                    onChange={(event) => update('role', event.target.value as Role)}
                    error={fieldErrors.role}
                >
                    {ROLES.map((role) => (
                        <option key={role} value={role}>
                            {roleLabels[role]}
                        </option>
                    ))}
                </SelectField>
                <PasswordField
                    ref={passwordRef}
                    id="user-password"
                    label="Lösenord"
                    required
                    autoComplete="new-password"
                    placeholder="Lösenord"
                    value={values.password}
                    readOnly={submitting}
                    onChange={(event) => update('password', event.target.value)}
                    error={fieldErrors.password}
                />
                <PasswordField
                    ref={repeatRef}
                    id="user-password-repeat"
                    label="Upprepa lösenord"
                    required
                    autoComplete="new-password"
                    placeholder="Lösenord"
                    value={values.repeat}
                    readOnly={submitting}
                    onChange={(event) => update('repeat', event.target.value)}
                    error={fieldErrors.repeat}
                    aria-describedby="user-password-help"
                />
                <p id="user-password-help" className="admin-form__help">
                    Ge lösenordet till användaren på ett säkert sätt. De kan byta det under Profil.
                </p>

                <div className="admin-form__actions">
                    <Button type="submit" loading={submitting}>
                        {submitting ? 'Skapar konto…' : 'Skapa konto'}
                    </Button>
                    <Button variant="secondary" onClick={goBack}>
                        Tillbaka
                    </Button>
                </div>
            </form>
        </>
    )
}

export default AddUserPage
