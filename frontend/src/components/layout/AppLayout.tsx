import { Outlet, useLocation } from 'react-router-dom'
import LockRecovery from '../../auth/LockRecovery'
import { useMeasurementRequestsLoader } from '../../hooks/useMeasurementRequests'
import BottomNav from './BottomNav'
import DevHealthIndicator from './DevHealthIndicator'
import './AppLayout.css'

// Full-screen flows without the bottom navbar.
const routesWithoutNav = ['/rapport/ny', '/logga-in']
const PERFORM_REQUEST_ROUTE = /^\/forfragningar\/[^/]+\/utfor$/

function AppLayout() {
    useMeasurementRequestsLoader()
    const { pathname } = useLocation()
    const path = pathname.replace(/\/$/, '') || '/'
    const showNav = !routesWithoutNav.includes(path) && !PERFORM_REQUEST_ROUTE.test(path)

    return (
        <div className="app-layout">
            <main
                className={`app-main${showNav ? ' app-main--with-nav' : ''}${path === '/forfragningar' ? ' app-main--board' : ''}`}
            >
                <LockRecovery />
                <Outlet />
            </main>
            {showNav && <BottomNav />}
            {import.meta.env.DEV && <DevHealthIndicator />}
        </div>
    )
}

export default AppLayout
