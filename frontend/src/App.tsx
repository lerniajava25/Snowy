import { Route, Routes } from 'react-router-dom'
import RequireRole from './auth/RequireRole'
import AppLayout from './components/layout/AppLayout'
import AdminUsersPage from './pages/AdminUsersPage'
import LoginPage from './pages/LoginPage'
import MapPage from './pages/MapPage'
import MyReportsPage from './pages/MyReportsPage'
import NewReportPage from './pages/NewReportPage'
import NotFoundPage from './pages/NotFoundPage'
import NotificationsPage from './pages/NotificationsPage'
import ProfilePage from './pages/ProfilePage'
import ReportPage from './pages/ReportPage'
import RequestsPage from './pages/RequestsPage'

function App() {
    return (
        <Routes>
            <Route element={<AppLayout />}>
                <Route index element={<MapPage />} />
                <Route path="rapport/ny" element={<NewReportPage />} />
                <Route path="rapporter" element={<MyReportsPage />} />
                <Route path="rapporter/:id" element={<ReportPage />} />
                <Route path="forfragningar" element={<RequestsPage />} />
                <Route path="notiser" element={<NotificationsPage />} />
                <Route path="profil" element={<ProfilePage />} />
                <Route path="logga-in" element={<LoginPage />} />
                {/* ADMIN only. Redirects everyone else to the map. */}
                <Route element={<RequireRole role="ADMIN" />}>
                    <Route path="admin/anvandare" element={<AdminUsersPage />} />
                </Route>
                <Route path="*" element={<NotFoundPage />} />
            </Route>
        </Routes>
    )
}

export default App
