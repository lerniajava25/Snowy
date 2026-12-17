import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { getCurrentUser, subscribeToSession } from '../auth/session'
import { ChevronRightIcon, PencilIcon, PlusCircleIcon } from '../components/icons'
import Avatar from '../components/ui/Avatar'
import AvatarLoadError from '../components/ui/AvatarLoadError'
import EmptyState from '../components/ui/EmptyState'
import ErrorBanner from '../components/ui/ErrorBanner'
import Notice from '../components/ui/Notice'
import PageHeader from '../components/ui/PageHeader'
import { useFocusTitle } from '../hooks/useFocusTitle'
import { useNearScreen } from '../hooks/useNearScreen'
import { useOwnAvatar } from '../hooks/useOwnAvatar'
import { useUserAvatar } from '../hooks/useUserAvatar'
import { ApiError } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { listAllUsers } from '../services/users'
import type { Id, UserResponse } from '../types/api'
import { roleLabels } from '../types/labels'
import './admin.css'

// Set by the user pages when they return here with something to confirm.
export type AdminUsersLocationState = { notice?: 'deleted' } | null

const collator = new Intl.Collator('sv')

function fullName(user: UserResponse): string {
    return `${user.firstName} ${user.lastName}`
}

// Users sorted by "Förnamn Efternamn" in Swedish order (Å, Ä, Ö last), grouped by first letter.
// Keyed by letter, because the collator can sort another letter in between (É among the E names).
function groupByLetter(users: UserResponse[]): { letter: string; users: UserResponse[] }[] {
    const groups = new Map<string, UserResponse[]>()
    for (const user of [...users].sort((a, b) => collator.compare(fullName(a), fullName(b)) || a.id - b.id)) {
        const first = (Array.from(fullName(user).trim())[0] ?? '').toLocaleUpperCase('sv')
        const letter = /\p{L}/u.test(first) ? first : '#'
        const group = groups.get(letter)
        if (group) group.push(user)
        else groups.set(letter, [user])
    }
    return [...groups].map(([letter, members]) => ({ letter, users: members }))
}

type Loaded = { run: number; error: string | null }

// A row whose picture could not be fetched.
type FailedPicture = { retrying: boolean; retry: () => void }

// /admin/anvandare, ADMIN only (RequireRole in App.tsx; the backend enforces it as well).
// Every user in the admin's organization: the backend scopes the list, the client never filters by organization.
function AdminUsersPage() {
    const me = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const ownAvatar = useOwnAvatar(me)
    const location = useLocation()
    const navigate = useNavigate()
    const titleRef = useFocusTitle()
    const [deleted] = useState(() => (location.state as AdminUsersLocationState)?.notice === 'deleted')
    const [run, setRun] = useState(0)
    const [users, setUsers] = useState<UserResponse[] | null>(null)
    const [loaded, setLoaded] = useState<Loaded | null>(null)

    // One message for all rows: a button inside each row would sit inside its link.
    const [failedPictures, setFailedPictures] = useState<ReadonlyMap<Id, FailedPicture>>(new Map())
    const reportPicture = useCallback((id: Id, failed: FailedPicture | null) => {
        setFailedPictures((current) => {
            const next = new Map(current)
            if (failed) next.set(id, failed)
            else next.delete(id)
            return next
        })
    }, [])

    // The notice is shown once: going back to this page later must not show it again.
    useEffect(() => {
        if (deleted) navigate(location.pathname, { replace: true, state: null })
    }, [deleted, navigate, location.pathname])

    useEffect(() => {
        const controller = new AbortController()
        listAllUsers(controller.signal)
            .then((result) => {
                if (controller.signal.aborted) return
                setUsers(result)
                setLoaded({ run, error: null })
            })
            .catch((error: unknown) => {
                if (controller.signal.aborted) return
                // 401: the session has ended and RequireAuth shows the login page.
                if (error instanceof ApiError && error.status === 401) return
                setLoaded({ run, error: getErrorMessage(error) ?? 'Användarna kunde inte hämtas.' })
            })
        return () => controller.abort()
    }, [run])

    const loading = loaded?.run !== run
    const error = loaded?.error ?? null
    // The signed-in admin is shown at the top, not in the list.
    const others = users?.filter((user) => user.id !== me?.id) ?? null

    return (
        <>
            <PageHeader title="Admin" showBack={false} titleRef={titleRef} />
            <div className="page admin-page admin-page--with-bar">
                {deleted && <Notice>Användaren är borttagen.</Notice>}

                {me && (
                    <div className="identity">
                        <Avatar firstName={me.firstName} lastName={me.lastName} src={ownAvatar.url} />
                        <div className="identity__text">
                            <h2 className="identity__name">
                                {me.firstName} {me.lastName}
                            </h2>
                            <p className="identity__email">{me.email}</p>
                            {ownAvatar.failed && (
                                <AvatarLoadError retrying={ownAvatar.retrying} onRetry={ownAvatar.retry} />
                            )}
                        </div>
                        {/* Password change and logout live on the profile page. */}
                        <Link to="/profil" className="admin-page__profile-link" aria-label="Min profil">
                            <PencilIcon />
                        </Link>
                    </div>
                )}

                {error && <ErrorBanner title="Användarna kunde inte hämtas" message={error} onRetry={() => setRun((current) => current + 1)} retrying={loading} />}

                {users === null && !error && (
                    <div className="user-groups" role="status">
                        <span className="visually-hidden">Hämtar användare…</span>
                        <div className="user-card" aria-hidden="true">
                            <UserRowSkeleton />
                            <UserRowSkeleton />
                            <UserRowSkeleton />
                        </div>
                    </div>
                )}

                {others?.length === 0 && (
                    <EmptyState title="Inga användare än" text="Lägg till användarna i din kommun så att de kan logga in och göra mätningar." />
                )}

                {failedPictures.size > 0 && (
                    <AvatarLoadError
                        message="En eller flera profilbilder kunde inte hämtas."
                        retrying={[...failedPictures.values()].some(({ retrying }) => retrying)}
                        onRetry={() => failedPictures.forEach(({ retry }) => retry())}
                    />
                )}

                {others && others.length > 0 && (
                    <div className="user-groups">
                        {groupByLetter(others).map((group) => (
                            <section key={group.letter} className="user-group" aria-labelledby={`users-${group.letter}`}>
                                <h2 id={`users-${group.letter}`} className="user-group__letter">
                                    {group.letter}
                                </h2>
                                <ul className="user-card">
                                    {group.users.map((user) => (
                                        <li key={user.id}>
                                            <UserRow user={user} onPicture={reportPicture} />
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        ))}
                    </div>
                )}

                <div className="admin-page__add-bar">
                    <Link to="/admin/anvandare/ny" className="button button--primary admin-page__add">
                        <PlusCircleIcon />
                        Lägg till användare
                    </Link>
                </div>
            </div>
        </>
    )
}

type UserRowProps = {
    user: UserResponse
    // Called with the failure when the picture cannot be fetched, and with null when that no longer applies.
    onPicture: (id: Id, failed: FailedPicture | null) => void
}

// One component per row, so each row fetches its own picture (once it is near the screen) and cleans up after itself.
function UserRow({ user, onPicture }: UserRowProps) {
    const { ref, visible } = useNearScreen<HTMLAnchorElement>()
    const { url, failed, retrying, retry } = useUserAvatar(user, visible)

    useEffect(() => {
        if (!failed) return
        onPicture(user.id, { retrying, retry })
        return () => onPicture(user.id, null)
    }, [failed, retrying, retry, user.id, onPicture])

    return (
        <Link to={`/admin/anvandare/${user.id}`} className="user-row" ref={ref}>
            <Avatar firstName={user.firstName} lastName={user.lastName} size="sm" src={url} />
            <span className="user-row__text">
                <span className="user-row__name">{fullName(user)}</span>
                <span className="user-row__role">
                    {roleLabels[user.role]}
                    {!user.enabled && <span className="status-badge">Inaktiv</span>}
                </span>
            </span>
            <ChevronRightIcon className="user-row__chevron" />
        </Link>
    )
}

function UserRowSkeleton() {
    return (
        <div className="user-row user-row--skeleton">
            <span className="user-row__avatar-placeholder" />
            <span className="user-row__text">
                <span className="user-row__line" />
                <span className="user-row__line user-row__line--short" />
            </span>
        </div>
    )
}

export default AdminUsersPage
