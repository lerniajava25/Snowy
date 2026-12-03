import { Link } from 'react-router-dom'
import { hasRole, useCurrentUserRole } from '../auth/roles'
import { BackIcon, ChevronRightIcon } from '../components/icons'
import Button from '../components/ui/Button'
import { useGoBack } from '../hooks/useGoBack'
import './ProfilePage.css'

function ProfilePage() {
    const goBack = useGoBack()
    // Only hides the menu item; the route guard and the backend enforce access.
    const isAdmin = hasRole(useCurrentUserRole(), 'ADMIN')

    return (
        <div className="page profile-page">
            <button type="button" className="icon-button profile-page__back" onClick={goBack} aria-label="Tillbaka">
                <BackIcon />
            </button>

            <div className="profile-page__identity">
                {/* Placeholder until the profile image and user name come from the API. */}
                <div className="profile-page__avatar" aria-hidden="true" />
                <h1>Användare</h1>
            </div>

            <ul className="profile-menu" aria-label="Profilmeny">
                {isAdmin && (
                    <li>
                        <Link to="/admin/anvandare" className="profile-menu__item">
                            Användare
                            <ChevronRightIcon />
                        </Link>
                    </li>
                )}
                <li>
                    {/* Disabled until profile image upload is implemented. */}
                    <button type="button" className="profile-menu__item" disabled>
                        Ändra profilbild
                        <ChevronRightIcon />
                    </button>
                </li>
                <li>
                    <Link to="/notiser" className="profile-menu__item">
                        Notiser
                        <ChevronRightIcon />
                    </Link>
                </li>
            </ul>

            {/* Disabled until authentication exists. Signing out will clear the in-memory token. */}
            <Button variant="danger" className="profile-page__logout" disabled>
                Logga ut
            </Button>
        </div>
    )
}

export default ProfilePage
