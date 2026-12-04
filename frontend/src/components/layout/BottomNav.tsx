import type { ComponentType, SVGProps } from 'react'
import { NavLink } from 'react-router-dom'
import { hasRole, useCurrentUserRole } from '../../auth/roles'
import { AdminIcon, ClipboardIcon, MapIcon, ProfileIcon } from '../icons'
import './BottomNav.css'

type NavItem = {
    to: string
    label: string
    icon: ComponentType<SVGProps<SVGSVGElement>>
    end?: boolean
}

// Role-specific items: ADMIN sees "Admin" with a shield icon instead of "Profil". It opens the
// same profile page, which lists the admin options. Add AGENT changes here in the same way.
// Hiding items is never security: the backend enforces every permission.
function getNavItems(isAdmin: boolean): NavItem[] {
    return [
        { to: '/', label: 'Karta', icon: MapIcon, end: true },
        { to: '/rapporter', label: 'Rapporter', icon: ClipboardIcon },
        isAdmin
            ? { to: '/profil', label: 'Admin', icon: AdminIcon }
            : { to: '/profil', label: 'Profil', icon: ProfileIcon },
    ]
}

function BottomNav() {
    const navItems = getNavItems(hasRole(useCurrentUserRole(), 'ADMIN'))

    return (
        <nav className="bottom-nav" aria-label="Huvudmeny">
            <ul className="bottom-nav__list">
                {navItems.map(({ to, label, icon: Icon, end }) => (
                    <li key={to} className="bottom-nav__item">
                        <NavLink to={to} end={end} className="bottom-nav__link">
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
