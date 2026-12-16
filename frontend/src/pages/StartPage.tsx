import { Navigate } from 'react-router-dom'
import { hasRole, useCurrentUserRole } from '../auth/roles'

// "/" and after login: USER starts with what to measure, AGENT and ADMIN with the map.
function StartPage() {
    const isCoordinator = hasRole(useCurrentUserRole(), 'AGENT')
    return <Navigate to={isCoordinator ? '/karta' : '/forfragningar'} replace />
}

export default StartPage
