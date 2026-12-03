import { Link } from 'react-router-dom'
import PageHeader from '../components/ui/PageHeader'
import EmptyState from '../components/ui/EmptyState'

function NotFoundPage() {
    return (
        <>
            <PageHeader title="Sidan hittades inte" />
            <div className="page">
                <EmptyState
                    title="Sidan finns inte"
                    text="Länken kan vara fel eller så har sidan flyttats."
                    action={
                        <Link to="/" className="button button--primary">
                            Till kartan
                        </Link>
                    }
                />
            </div>
        </>
    )
}

export default NotFoundPage
