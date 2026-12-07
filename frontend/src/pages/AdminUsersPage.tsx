import PageHeader from '../components/ui/PageHeader'
import EmptyState from '../components/ui/EmptyState'

// ADMIN only (guarded by RequireRole in App.tsx). User management is added later.
function AdminUsersPage() {
    return (
        <>
            <PageHeader title="Användare" />
            <div className="page">
                <EmptyState
                    title="Inga användare att visa"
                    text="Här hanterar du användarna i din kommun: lägg till, ändra roll och inaktivera konton."
                />
            </div>
        </>
    )
}

export default AdminUsersPage
