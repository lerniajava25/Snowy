import { useLocation } from 'react-router-dom'
import { ReportRowSkeleton } from './report/ReportDayList'
import ErrorBanner from './ui/ErrorBanner'
import PageHeader from './ui/PageHeader'

// Shown while the code for a page is being fetched (lazyPage.tsx).
export function PageSkeleton() {
    return (
        <>
            <div className="page-header" aria-hidden="true">
                <span className="page-header__title skeleton-line skeleton-line--title" style={{ width: 140, justifySelf: 'center' }} />
            </div>
            <div className="page">
                <p className="visually-hidden" role="status">
                    Laddar sidan…
                </p>
                <ReportRowSkeleton />
                <ReportRowSkeleton />
                <ReportRowSkeleton />
            </div>
        </>
    )
}

// Shown instead of the page when its code could not be fetched.
export function PageLoadFailed({ retried, onRetry }: { retried: boolean; onRetry: () => void }) {
    const { pathname } = useLocation()

    return (
        <>
            {/* The report flow has no navbar, so the arrow is the way out. */}
            <PageHeader title="Sidan kunde inte laddas" showBack={pathname !== '/karta'} />
            <div className="page">
                {/* Reloading signs the user out (the session is in memory only), so it is offered only when a
                    new try did not help, e.g. because the app has been updated since it was opened. */}
                {retried ? (
                    <ErrorBanner
                        message="Det gick inte den här gången heller. Kontrollera din uppkoppling och ladda sedan om sidan. Du behöver logga in igen."
                        onRetry={() => window.location.reload()}
                        retryLabel="Ladda om sidan"
                    />
                ) : (
                    <ErrorBanner message="Kontrollera din uppkoppling och försök igen." onRetry={onRetry} />
                )}
            </div>
        </>
    )
}
