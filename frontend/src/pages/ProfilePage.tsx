import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { hasRole } from '../auth/roles'
import { clearAccessToken, getCurrentUser, subscribeToSession } from '../auth/session'
import { ChevronRightIcon, LockIcon, LogoutIcon } from '../components/icons'
import Avatar from '../components/ui/Avatar'
import Button from '../components/ui/Button'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import Notice from '../components/ui/Notice'
import PageHeader from '../components/ui/PageHeader'
import { useFocusTitle } from '../hooks/useFocusTitle'
import './ProfilePage.css'

// Set by ChangePasswordPage after the server has confirmed the change.
export type ProfileLocationState = { passwordChanged?: boolean } | null

// /profil for every role. Name and email come from GET /users/me (kept in the session at login).
function ProfilePage() {
    const user = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const location = useLocation()
    const navigate = useNavigate()
    const titleRef = useFocusTitle()
    const [passwordChanged] = useState(() => (location.state as ProfileLocationState)?.passwordChanged === true)
    const [confirmingLogout, setConfirmingLogout] = useState(false)
    const logoutRef = useRef<HTMLButtonElement>(null)
    // ADMIN opens this page from the Admin page, so it gets a back button; for USER and AGENT it is a nav tab.
    const isAdmin = hasRole(user?.role ?? null, 'ADMIN')

    // The notice is shown once: going back to this page later must not show it again.
    useEffect(() => {
        if (passwordChanged) navigate(location.pathname, { replace: true, state: null })
    }, [passwordChanged, navigate, location.pathname])

    // Focus goes back to "Logga ut" after the dialog has closed. Closing a dialog restores focus to the element
    // focused before it opened, which is not always the button (e.g. Safari does not focus buttons on tap).
    function cancelLogout() {
        setConfirmingLogout(false)
        requestAnimationFrame(() => logoutRef.current?.focus())
    }

    return (
        <>
            <PageHeader title="Profil" showBack={isAdmin} titleRef={titleRef} />
            <div className="page profile-page">
                {passwordChanged && <Notice>Lösenordet är ändrat.</Notice>}

                {user && (
                    <div className="identity">
                        <Avatar firstName={user.firstName} lastName={user.lastName} />
                        <div className="identity__text">
                            <h2 className="identity__name">
                                {user.firstName} {user.lastName}
                            </h2>
                            <p className="identity__email">{user.email}</p>
                        </div>
                    </div>
                )}

                <ul className="card-list" aria-label="Profilmeny">
                    <li>
                        <Link to="/profil/losenord" className="card-list__item">
                            <LockIcon />
                            <span className="card-list__label">Ändra lösenord</span>
                            <ChevronRightIcon />
                        </Link>
                    </li>
                </ul>

                <Button
                    ref={logoutRef}
                    variant="danger-outline"
                    className="profile-page__logout"
                    onClick={() => setConfirmingLogout(true)}
                >
                    <LogoutIcon />
                    Logga ut
                </Button>
            </div>

            {/* Confirm clears the in-memory token; RequireAuth then shows the login page. */}
            <ConfirmDialog
                open={confirmingLogout}
                title="Vill du logga ut?"
                message="Du behöver logga in igen för att använda Snowy."
                confirmLabel="Logga ut"
                cancelLabel="Avbryt"
                confirmVariant="danger"
                onConfirm={() => clearAccessToken()}
                onCancel={cancelLogout}
            />
        </>
    )
}

export default ProfilePage
