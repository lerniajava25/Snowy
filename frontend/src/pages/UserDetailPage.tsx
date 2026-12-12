import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { getCurrentUser, subscribeToSession } from '../auth/session'
import { DoorIcon, WarningIcon } from '../components/icons'
import Avatar from '../components/ui/Avatar'
import Button from '../components/ui/Button'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import ErrorBanner from '../components/ui/ErrorBanner'
import Notice from '../components/ui/Notice'
import PageHeader from '../components/ui/PageHeader'
import SelectField from '../components/ui/SelectField'
import Spinner from '../components/ui/Spinner'
import { useFocusTitle } from '../hooks/useFocusTitle'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { deleteUser, getUser, updateUser, userDeleteAvailable } from '../services/users'
import type { Id, Role, UpdateUserRequest, UserResponse } from '../types/api'
import { roleLabels } from '../types/labels'
import type { AdminUsersLocationState } from './AdminUsersPage'
import './admin.css'

// Set by AddUserPage after the server has created the account.
export type UserDetailLocationState = { notice?: 'created' } | null

const ROLES: Role[] = ['USER', 'AGENT', 'ADMIN']

type Loaded = { run: number; user: UserResponse | null; error: string | null; notFound: boolean }
type Confirm = { kind: 'disable' } | { kind: 'role'; role: Role } | { kind: 'delete' }
// The change being saved. The control shows it until the server answers, then the saved user (or the old value).
type Pending = { kind: 'enabled'; value: boolean } | { kind: 'role'; value: Role } | { kind: 'delete' }

function parseId(text: string | undefined): Id | null {
    if (!text || !/^\d+$/.test(text)) return null
    const id = Number(text)
    return Number.isSafeInteger(id) && id >= 1 ? id : null
}

// /admin/anvandare/:id, ADMIN only (RequireRole in App.tsx; the backend enforces every change as well).
function UserDetailPage() {
    const id = parseId(useParams().id)
    const me = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const location = useLocation()
    const navigate = useNavigate()
    const titleRef = useFocusTitle()
    const [created] = useState(() => (location.state as UserDetailLocationState)?.notice === 'created')
    const [run, setRun] = useState(0)
    const [loaded, setLoaded] = useState<Loaded | null>(null)
    // The latest saved version of the user; replaces the loaded one after each successful change.
    const [saved, setSaved] = useState<UserResponse | null>(null)
    const [confirm, setConfirm] = useState<Confirm | null>(null)
    const [pending, setPending] = useState<Pending | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [showDeleteInfo, setShowDeleteInfo] = useState(false)

    const bannerRef = useRef<HTMLDivElement>(null)
    const switchRef = useRef<HTMLButtonElement>(null)
    const roleRef = useRef<HTMLSelectElement>(null)
    const deleteRef = useRef<HTMLButtonElement>(null)

    // The notice is shown once: going back to this page later must not show it again.
    useEffect(() => {
        if (created) navigate(location.pathname, { replace: true, state: null })
    }, [created, navigate, location.pathname])

    useEffect(() => {
        if (id === null) return
        const controller = new AbortController()
        getUser(id, controller.signal)
            .then((user) => {
                if (!controller.signal.aborted) setLoaded({ run, user, error: null, notFound: false })
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return
                // 401: the session has ended and RequireAuth shows the login page.
                if (error instanceof ApiError && error.status === 401) return
                const notFound = error instanceof ApiError && error.status === 404
                setLoaded({ run, user: null, error: notFound ? null : getErrorMessage(error), notFound })
            })
        return () => controller.abort()
    }, [id, run])

    useEffect(() => {
        if (actionError) bannerRef.current?.focus()
    }, [actionError])

    const loading = id !== null && loaded?.run !== run
    const user = saved?.id === id ? saved : (loaded?.user ?? null)
    const notFound = id === null || (loaded?.notFound ?? false)
    // Hiding these controls is not security: the backend decides what an admin may change.
    const isSelf = user !== null && me?.id === user.id

    const shownEnabled = pending?.kind === 'enabled' ? pending.value : (user?.enabled ?? false)
    const shownRole = pending?.kind === 'role' ? pending.value : confirm?.kind === 'role' ? confirm.role : user?.role

    // Focus goes back to the control after the dialog has closed (closing restores the previous focus first).
    function closeDialog(returnFocusTo: { current: HTMLElement | null }) {
        setConfirm(null)
        requestAnimationFrame(() => returnFocusTo.current?.focus())
    }

    async function save(change: Pending & { kind: 'enabled' | 'role' }, request: UpdateUserRequest) {
        if (!user || pending) return
        setPending(change)
        setActionError(null)
        try {
            setSaved(await updateUser(user.id, request))
        } catch (error) {
            // 401: the session has ended and RequireAuth shows the login page.
            if (!(error instanceof ApiError && error.status === 401)) {
                // The control goes back to the saved value; ACTIVE_ADMIN_REQUIRED has its own message.
                setActionError(getErrorMessage(error) ?? 'Ändringen kunde inte sparas. Försök igen.')
            }
        } finally {
            setPending(null)
        }
    }

    async function remove() {
        if (!user || pending) return
        setPending({ kind: 'delete' })
        setActionError(null)
        try {
            await deleteUser(user.id)
            const state: AdminUsersLocationState = { notice: 'deleted' }
            navigate('/admin/anvandare', { replace: true, state })
        } catch (error) {
            setPending(null)
            if (!(error instanceof ApiError && error.status === 401)) {
                setActionError(getErrorMessage(error) ?? 'Användaren kunde inte tas bort. Försök igen.')
            }
        }
    }

    function toggleEnabled() {
        if (!user || pending) return
        // Turning an account off locks the person out, so it is confirmed first; turning it on is not.
        if (user.enabled) setConfirm({ kind: 'disable' })
        else void save({ kind: 'enabled', value: true }, { enabled: true })
    }

    function requestDelete() {
        // PROPOSED endpoint: never sent to the real backend.
        if (!userDeleteAvailable) {
            setShowDeleteInfo(true)
            return
        }
        setConfirm({ kind: 'delete' })
    }

    return (
        <>
            <PageHeader title="Användare" titleRef={titleRef} />
            <div className="page admin-page">
                {created && <Notice>Kontot är skapat.</Notice>}

                {loading && !user && (
                    <div className="user-detail-skeleton" role="status">
                        <span className="visually-hidden">Hämtar användaren…</span>
                        <div className="identity" aria-hidden="true">
                            <span className="user-detail-skeleton__avatar" />
                            <span className="identity__text user-detail-skeleton__text">
                                <span className="user-row__line" />
                                <span className="user-row__line user-row__line--short" />
                            </span>
                        </div>
                        <span className="user-detail-skeleton__block" aria-hidden="true" />
                        <span className="user-detail-skeleton__block" aria-hidden="true" />
                    </div>
                )}

                {loaded?.error && !user && (
                    <ErrorBanner
                        title="Användaren kunde inte hämtas"
                        message={loaded.error}
                        onRetry={() => setRun((current) => current + 1)}
                        retrying={loading}
                    />
                )}

                {notFound && !loading && (
                    <div className="admin-page__not-found">
                        <p>Användaren hittades inte.</p>
                        <Link to="/admin/anvandare" replace>
                            Till listan med användare
                        </Link>
                    </div>
                )}

                {user && (
                    <>
                        <div className="identity">
                            <Avatar firstName={user.firstName} lastName={user.lastName} />
                            <div className="identity__text">
                                <h2 className="identity__name">
                                    {user.firstName} {user.lastName}
                                </h2>
                                <p className="identity__email">{user.email}</p>
                            </div>
                        </div>

                        {actionError && (
                            <ErrorBanner ref={bannerRef} title="Ändringen sparades inte" message={actionError} />
                        )}

                        {isSelf ? (
                            <Notice variant="info">Du kan inte ändra ditt eget konto här.</Notice>
                        ) : (
                            <>
                                <div className="toggle-row">
                                    <DoorIcon />
                                    <span id="user-enabled-label" className="toggle-row__label">
                                        Aktivt konto
                                    </span>
                                    {pending?.kind === 'enabled' && <Spinner decorative />}
                                    {/* The state also as text, so it never relies on the switch colour. */}
                                    <span className="toggle-row__state" aria-hidden="true">
                                        {shownEnabled ? 'Aktiv' : 'Inaktiv'}
                                    </span>
                                    <button
                                        ref={switchRef}
                                        type="button"
                                        role="switch"
                                        className="switch"
                                        aria-checked={shownEnabled}
                                        aria-labelledby="user-enabled-label"
                                        aria-busy={pending?.kind === 'enabled' || undefined}
                                        // aria-disabled instead of disabled while saving, so focus stays on the switch.
                                        aria-disabled={pending !== null || undefined}
                                        onClick={toggleEnabled}
                                    >
                                        <span className="switch__thumb" aria-hidden="true" />
                                    </button>
                                </div>

                                <div className="admin-page__role">
                                    <SelectField
                                        ref={roleRef}
                                        id="user-role"
                                        label="Ändra behörighet"
                                        value={shownRole}
                                        // aria-disabled instead of disabled while saving, so focus stays on the select.
                                        aria-disabled={pending !== null || undefined}
                                        aria-busy={pending?.kind === 'role' || undefined}
                                        onChange={(event) => {
                                            if (pending) return
                                            setConfirm({ kind: 'role', role: event.target.value as Role })
                                        }}
                                    >
                                        {ROLES.map((role) => (
                                            <option key={role} value={role}>
                                                {roleLabels[role]}
                                            </option>
                                        ))}
                                    </SelectField>
                                    {pending?.kind === 'role' && <Spinner label="Sparar behörigheten…" />}
                                </div>

                                <Button
                                    ref={deleteRef}
                                    variant="danger-outline"
                                    className="admin-page__delete"
                                    loading={pending?.kind === 'delete'}
                                    disabled={pending !== null}
                                    onClick={requestDelete}
                                >
                                    <WarningIcon />
                                    Ta bort användare
                                </Button>
                                {showDeleteInfo && (
                                    <Notice variant="info">Funktionen är inte klar än. Inaktivera kontot i stället.</Notice>
                                )}
                            </>
                        )}
                    </>
                )}
            </div>

            <ConfirmDialog
                open={confirm?.kind === 'disable'}
                title="Inaktivera kontot?"
                message="Personen kan inte logga in förrän kontot aktiveras igen."
                confirmLabel="Inaktivera"
                cancelLabel="Avbryt"
                confirmVariant="danger"
                onConfirm={() => {
                    closeDialog(switchRef)
                    void save({ kind: 'enabled', value: false }, { enabled: false })
                }}
                onCancel={() => closeDialog(switchRef)}
            />
            <ConfirmDialog
                open={confirm?.kind === 'role'}
                title={confirm?.kind === 'role' ? `Ändra behörighet till ${roleLabels[confirm.role]}?` : ''}
                confirmLabel="Ändra"
                cancelLabel="Avbryt"
                onConfirm={() => {
                    if (confirm?.kind !== 'role') return
                    closeDialog(roleRef)
                    void save({ kind: 'role', value: confirm.role }, { role: confirm.role })
                }}
                onCancel={() => closeDialog(roleRef)}
            />
            <ConfirmDialog
                open={confirm?.kind === 'delete'}
                title="Ta bort användaren?"
                message="Det går inte att ångra."
                confirmLabel="Ta bort"
                cancelLabel="Avbryt"
                confirmVariant="danger"
                onConfirm={() => {
                    setConfirm(null)
                    void remove()
                }}
                onCancel={() => closeDialog(deleteRef)}
            />
        </>
    )
}

export default UserDetailPage
