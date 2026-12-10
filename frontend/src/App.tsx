import { Route, Routes } from 'react-router-dom'
import RequireAuth from './auth/RequireAuth'
import RequireRole from './auth/RequireRole'
import AppLayout from './components/layout/AppLayout'
import SplashScreen from './components/SplashScreen'
import AddUserPage from './pages/AddUserPage'
import AdminUsersPage from './pages/AdminUsersPage'
import AiChatPage from './pages/AiChatPage'
import ChangePasswordPage from './pages/ChangePasswordPage'
import LoginPage from './pages/LoginPage'
import MapPage from './pages/MapPage'
import MyReportsPage from './pages/MyReportsPage'
import NewReportPage from './pages/NewReportPage'
import NotFoundPage from './pages/NotFoundPage'
import NotificationsPage from './pages/NotificationsPage'
import ProfilePage from './pages/ProfilePage'
import ReportPage from './pages/ReportPage'
import RequestsPage from './pages/RequestsPage'
import UserDetailPage from './pages/UserDetailPage'

function App() {
    return (
        <>
            {/* On top of the routes at start, while they decide where to go. */}
            <SplashScreen />
            <Routes>
                <Route element={<AppLayout />}>
                    <Route path="logga-in" element={<LoginPage />} />
                    {/* Signed-in users only. Everyone else is sent to the login page. */}
                    <Route element={<RequireAuth />}>
                        <Route index element={<MapPage />} />
                        <Route path="rapport/ny" element={<NewReportPage />} />
                        <Route path="rapporter" element={<MyReportsPage />} />
                        <Route path="rapporter/:id" element={<ReportPage />} />
                        <Route path="forfragningar" element={<RequestsPage />} />
                        <Route path="notiser" element={<NotificationsPage />} />
                        <Route path="profil" element={<ProfilePage />} />
                        <Route path="profil/losenord" element={<ChangePasswordPage />} />
                        {/* AGENT and ADMIN (roles are hierarchical). Redirects USER to the map. */}
                        <Route element={<RequireRole role="AGENT" />}>
                            <Route path="ai-chatt" element={<AiChatPage />} />
                        </Route>
                        {/* ADMIN only. Redirects everyone else to the map; the backend enforces it anyway. */}
                        <Route element={<RequireRole role="ADMIN" />}>
                            <Route path="admin/anvandare" element={<AdminUsersPage />} />
                            <Route path="admin/anvandare/ny" element={<AddUserPage />} />
                            <Route path="admin/anvandare/:id" element={<UserDetailPage />} />
                        </Route>
                    </Route>
                    <Route path="*" element={<NotFoundPage />} />
                </Route>
            </Routes>
        </>
    )
}

export default App
