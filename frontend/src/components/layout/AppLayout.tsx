import { Outlet, useLocation } from 'react-router-dom'
import BottomNav from './BottomNav'
import DevHealthIndicator from './DevHealthIndicator'
import './AppLayout.css'

// Full-screen flows without the bottom navbar.
const routesWithoutNav = ['/rapport/ny', '/logga-in']
const PERFORM_REQUEST_ROUTE = /^\/forfragningar\/[^/]+\/utfor$/

function AppLayout() {
    const { pathname } = useLocation()
    const path = pathname.replace(/\/$/, '') || '/'
    const showNav = !routesWithoutNav.includes(path) && !PERFORM_REQUEST_ROUTE.test(path)

    return (
        <div className="app-layout">
            <main className={showNav ? 'app-main app-main--with-nav' : 'app-main'}>
                <Outlet />
            </main>
            {showNav && <BottomNav />}
            {import.meta.env.DEV && <DevHealthIndicator />}
        </div>
    )
}

export default AppLayout
