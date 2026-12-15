import { Link } from 'react-router-dom'
import ghostImage from '../assets/illustrations/ghost.svg'
import { useGoBack } from '../hooks/useGoBack'
import './NotFoundPage.css'

// "404 – sidan finns inte". Shown inside AppLayout, so the navbar is visible as in the design.
function NotFoundPage() {
    const goBack = useGoBack()

    return (
        <div className="not-found">
            <div className="not-found__content">
                <img src={ghostImage} alt="" className="not-found__illustration" width={222} height={221} />
                <h1 className="not-found__title">404: Sidan finns inte</h1>
                <p className="not-found__text">Länken kan vara felaktig eller så har sidan flyttats.</p>
            </div>
            <div className="not-found__actions">
                <Link to="/" className="button button--primary not-found__button">
                    Till startsidan
                </Link>
                <button type="button" className="button not-found__button not-found__button--outline" onClick={goBack}>
                    Gå tillbaka
                </button>
            </div>
        </div>
    )
}

export default NotFoundPage
