import PageHeader from '../components/ui/PageHeader'
import EmptyState from '../components/ui/EmptyState'

function NotificationsPage() {
    return (
        <>
            <PageHeader title="Notiser" />
            <div className="page">
                <EmptyState title="Inga notiser" text="Du har inga notiser just nu. Nya meddelanden visas här." />
            </div>
        </>
    )
}

export default NotificationsPage
