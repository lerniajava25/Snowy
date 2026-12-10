import { Link } from 'react-router-dom'
import { hasRole, useCurrentUserRole } from '../auth/roles'
import { clearAccessToken } from '../auth/session'
import { ChevronRightIcon } from '../components/icons'
import Button from '../components/ui/Button'
import PageHeader from '../components/ui/PageHeader'
import './ProfilePage.css'

function ProfilePage() {
    // Only hides the menu item; the route guard and the backend enforce access.
    const isAdmin = hasRole(useCurrentUserRole(), 'ADMIN')

    return (
        <>
            <PageHeader title="Profil" />
            <div className="page profile-page">
                <div className="profile-page__identity">
                    {/* Placeholder until the profile image and user name come from the API. */}
                    <div className="profile-page__avatar" aria-hidden="true" />
                    <h2 className="profile-page__name">Användare</h2>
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

                {/* Clears the in-memory token; RequireAuth then shows the login page. */}
                <Button variant="danger" className="profile-page__logout" onClick={() => clearAccessToken()}>
                    Logga ut
                </Button>
            </div>
        </>
    )
}

export default ProfilePage
