import { Navigate, Outlet } from 'react-router-dom'
import { hasRole, useCurrentUserRole, type UserRole } from './roles'

type RequireRoleProps = {
    role: UserRole
}

// Route guard for role-specific pages. Users without the role are sent to their start page.
// This only hides pages in the UI; the backend still enforces every permission.
function RequireRole({ role }: RequireRoleProps) {
    const currentRole = useCurrentUserRole()

    if (!hasRole(currentRole, role)) {
        return <Navigate to="/" replace />
    }

    return <Outlet />
}

export default RequireRole
