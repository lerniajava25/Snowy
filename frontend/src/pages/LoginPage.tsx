import { Link } from 'react-router-dom'
import Logo from '../components/Logo'
import './LoginPage.css'

function LoginPage() {
    return (
        <div className="page login-page">
            <Logo size="lg" />
            <h1>Logga in</h1>
            <p className="page__text">Inloggningen läggs till i ett senare steg.</p>
            {/* Temporary until authentication exists and redirects after login. */}
            <Link to="/">Till kartan</Link>
        </div>
    )
}

export default LoginPage
