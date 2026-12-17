import type { ComponentType, SVGProps } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { hasRole, useCurrentUserRole } from '../../auth/roles'
import { useMeasurementRequests } from '../../hooks/useMeasurementRequests'
import { AdminIcon, AiChatIcon, ClipboardIcon, MapIcon, ProfileIcon } from '../icons'
import './BottomNav.css'

type NavItem = {
    to: string
    label: string
    icon: ComponentType<SVGProps<SVGSVGElement>>
    // Other paths (and their subpaths) where this item is also highlighted.
    alsoActiveOn?: string[]
    showsWaiting?: boolean
}

const MAP: NavItem = { to: '/karta', label: 'Karta', icon: MapIcon, alsoActiveOn: ['/vader'] }
const BOARD: NavItem = { to: '/forfragningar', label: 'Uppdrag', icon: ClipboardIcon, alsoActiveOn: ['/rapporter'] }

// Karta comes first for every role, then Uppdrag, then "AI-chatt" for AGENT and ADMIN. ADMIN sees "Admin" with a
// shield icon instead of "Profil": it opens user management, and the admin's own profile is reached from there,
// so "Admin" stays highlighted on /profil too.
// Hiding items is never security: the backend enforces every permission.
function getNavItems(isCoordinator: boolean, isAdmin: boolean): NavItem[] {
    const profile: NavItem = isAdmin
        ? { to: '/admin/anvandare', label: 'Admin', icon: AdminIcon, alsoActiveOn: ['/profil'] }
        : { to: '/profil', label: 'Profil', icon: ProfileIcon }
    if (!isCoordinator) return [MAP, { ...BOARD, showsWaiting: true }, profile]
    return [MAP, BOARD, { to: '/ai-chatt', label: 'AI-chatt', icon: AiChatIcon }, profile]
}

function isUnder(pathname: string, path: string): boolean {
    return pathname === path || pathname.startsWith(`${path}/`)
}

function BottomNav() {
    const role = useCurrentUserRole()
    const { pathname } = useLocation()
    const { requests } = useMeasurementRequests()
    const waiting = requests?.filter(({ status }) => status === 'PENDING').length ?? 0
    const navItems = getNavItems(hasRole(role, 'AGENT'), hasRole(role, 'ADMIN'))

    return (
        <nav className="bottom-nav" aria-label="Huvudmeny">
            <ul className="bottom-nav__list">
                {navItems.map(({ to, label, icon: Icon, alsoActiveOn = [], showsWaiting = false }) => (
                    <li key={to} className="bottom-nav__item">
                        <NavLink
                            to={to}
                            className={({ isActive }) =>
                                isActive || alsoActiveOn.some((path) => isUnder(pathname, path))
                                    ? 'bottom-nav__link active'
                                    : 'bottom-nav__link'
                            }
                        >
                            <span className="bottom-nav__icon">
                                <Icon />
                                {showsWaiting && waiting > 0 && (
                                    <span className="bottom-nav__badge" aria-hidden="true" />
                                )}
                            </span>
                            <span className="bottom-nav__label">{label}</span>
                            {showsWaiting && waiting > 0 && (
                                <span className="visually-hidden">, {waiting} väntande uppdrag</span>
                            )}
                        </NavLink>
                    </li>
                ))}
            </ul>
        </nav>
    )
}

export default BottomNav
