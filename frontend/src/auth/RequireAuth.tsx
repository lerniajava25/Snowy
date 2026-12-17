import { useSyncExternalStore } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { getSessionId, subscribeToSession } from './session'

// Sends signed-out users to the login page, also when the session ends later (logout or a 401 from the API).
// The original location is passed along so the login page can return there.
function RequireAuth() {
    const sessionId = useSyncExternalStore(subscribeToSession, getSessionId)
    const location = useLocation()

    if (!sessionId) {
        return <Navigate to="/logga-in" replace state={{ from: location }} />
    }

    return <Outlet />
}

export default RequireAuth
