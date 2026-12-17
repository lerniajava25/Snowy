import { Route, Routes } from 'react-router-dom'
import RequireAuth from './auth/RequireAuth'
import RequireRole from './auth/RequireRole'
import AppLayout from './components/layout/AppLayout'
import { lazyPage } from './components/lazyPage'
import SplashScreen from './components/SplashScreen'
import ChangePasswordPage from './pages/ChangePasswordPage'
import LoginPage from './pages/LoginPage'
import NotFoundPage from './pages/NotFoundPage'
import ProfilePage from './pages/ProfilePage'
import RegionReportsPage from './pages/RegionReportsPage'
import RequestsPage from './pages/RequestsPage'
import StartPage from './pages/StartPage'

// Fetched when first opened, which keeps the first load small: the pages with a map (Leaflet is large) and
// the pages only some roles use.
const MapPage = lazyPage(() => import('./pages/MapPage'))
const NewReportPage = lazyPage(() => import('./pages/NewReportPage'))
const ReportPage = lazyPage(() => import('./pages/ReportPage'))
const RequestPage = lazyPage(() => import('./pages/RequestPage'))
const CreateRequestPage = lazyPage(() => import('./pages/CreateRequestPage'))
const PerformRequestPage = lazyPage(() => import('./pages/PerformRequestPage'))
const AiChatPage = lazyPage(() => import('./pages/AiChatPage'))
const WeatherPage = lazyPage(() => import('./pages/WeatherPage'))
const AdminUsersPage = lazyPage(() => import('./pages/AdminUsersPage'))
const AddUserPage = lazyPage(() => import('./pages/AddUserPage'))
const UserDetailPage = lazyPage(() => import('./pages/UserDetailPage'))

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
                        <Route index element={<StartPage />} />
                        <Route path="karta" element={<MapPage />} />
                        <Route path="rapport/ny" element={<NewReportPage />} />
                        <Route path="rapporter" element={<RegionReportsPage />} />
                        <Route path="rapporter/:id" element={<ReportPage />} />
                        <Route path="forfragningar" element={<RequestsPage />} />
                        <Route path="forfragningar/:id" element={<RequestPage />} />
                        <Route path="forfragningar/:id/utfor" element={<PerformRequestPage />} />
                        <Route path="profil" element={<ProfilePage />} />
                        <Route path="profil/losenord" element={<ChangePasswordPage />} />
                        {/* AGENT and ADMIN (roles are hierarchical). Redirects USER to the start page. */}
                        <Route element={<RequireRole role="AGENT" />}>
                            <Route path="ai-chatt" element={<AiChatPage />} />
                            <Route path="vader" element={<WeatherPage />} />
                            <Route path="rapporter/:id/forfragan" element={<CreateRequestPage />} />
                            <Route path="forfragningar/ny" element={<CreateRequestPage />} />
                        </Route>
                        {/* ADMIN only. Redirects everyone else to the start page; the backend enforces it anyway. */}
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
