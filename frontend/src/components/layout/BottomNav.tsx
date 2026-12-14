import type { ComponentType, SVGProps } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { hasRole, useCurrentUserRole } from '../../auth/roles'
import { AdminIcon, AiChatIcon, ClipboardIcon, MapIcon, ProfileIcon } from '../icons'
import './BottomNav.css'

type NavItem = {
    to: string
    label: string
    icon: ComponentType<SVGProps<SVGSVGElement>>
    end?: boolean
    // Other paths (and their subpaths) where this item is also highlighted.
    alsoActiveOn?: string[]
}

// Role-specific items: AGENT and ADMIN also get "AI-chatt" (the AI chat). ADMIN sees "Admin" with a
// shield icon instead of "Profil": it opens user management, and the admin's own profile is reached
// from there, so "Admin" stays highlighted on /profil too.
// Hiding items is never security: the backend enforces every permission.
function getNavItems(isCoordinator: boolean, isAdmin: boolean): NavItem[] {
    return [
        { to: '/', label: 'Karta', icon: MapIcon, end: true },
        { to: '/rapporter', label: 'Rapporter', icon: ClipboardIcon, alsoActiveOn: ['/forfragningar'] },
        ...(isCoordinator ? [{ to: '/ai-chatt', label: 'AI-chatt', icon: AiChatIcon }] : []),
        isAdmin
            ? { to: '/admin/anvandare', label: 'Admin', icon: AdminIcon, alsoActiveOn: ['/profil'] }
            : { to: '/profil', label: 'Profil', icon: ProfileIcon },
    ]
}

function isUnder(pathname: string, path: string): boolean {
    return pathname === path || pathname.startsWith(`${path}/`)
}

function BottomNav() {
    const role = useCurrentUserRole()
    const { pathname } = useLocation()
    const navItems = getNavItems(hasRole(role, 'AGENT'), hasRole(role, 'ADMIN'))

    return (
        <nav className="bottom-nav" aria-label="Huvudmeny">
            <ul className="bottom-nav__list">
                {navItems.map(({ to, label, icon: Icon, end, alsoActiveOn = [] }) => (
                    <li key={to} className="bottom-nav__item">
                        <NavLink
                            to={to}
                            end={end}
                            className={({ isActive }) =>
                                isActive || alsoActiveOn.some((path) => isUnder(pathname, path))
                                    ? 'bottom-nav__link active'
                                    : 'bottom-nav__link'
                            }
                        >
                            <Icon />
                            <span className="bottom-nav__label">{label}</span>
                        </NavLink>
                    </li>
                ))}
            </ul>
        </nav>
    )
}

export default BottomNav
