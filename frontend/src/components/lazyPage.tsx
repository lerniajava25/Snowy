import { Component, lazy, Suspense, useState, type ComponentType, type ReactNode } from 'react'
import { PageLoadFailed, PageSkeleton } from './PageLoading'

type LoadPage = () => Promise<{ default: ComponentType }>

// The page's files could not be fetched: no connection, or a new version has replaced them.
class PageLoadError extends Error {}

type LoadErrorBoundaryProps = { fallback: ReactNode; children: ReactNode }

// Error boundaries have to be classes. Only load errors are handled here; errors in the page itself pass through.
class LoadErrorBoundary extends Component<LoadErrorBoundaryProps, { error: unknown }> {
    state = { error: null }

    static getDerivedStateFromError(error: unknown) {
        return { error }
    }

    render() {
        const { error } = this.state
        if (error === null) return this.props.children
        if ((error as unknown) instanceof PageLoadError) return this.props.fallback
        throw error
    }
}

// A route page whose code is fetched the first time it is opened, with a skeleton while it loads and a
// message with a retry if it cannot be fetched.
export function lazyPage(load: LoadPage): ComponentType {
    // React.lazy remembers a failure forever, so a failed load is replaced by a new one for the next try.
    function create() {
        return lazy(() =>
            load().catch((error: unknown) => {
                current = create()
                throw new PageLoadError('Page could not be loaded', { cause: error })
            }),
        )
    }
    let current = create()

    return function LazyPage() {
        const [attempt, setAttempt] = useState(() => ({ Page: current, count: 0 }))
        const { Page, count } = attempt

        return (
            <LoadErrorBoundary
                key={count}
                fallback={
                    <PageLoadFailed
                        retried={count > 0}
                        onRetry={() => setAttempt({ Page: current, count: count + 1 })}
                    />
                }
            >
                <Suspense fallback={<PageSkeleton />}>
                    <Page />
                </Suspense>
            </LoadErrorBoundary>
        )
    }
}
