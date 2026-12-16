import { useNavigate } from 'react-router-dom'

// Goes back in history, or to the fallback (the role's start page unless given) when the page was opened directly.
export function useGoBack(fallback = '/') {
    const navigate = useNavigate()

    return () => {
        // React Router stores the history index in history.state.
        const historyIndex = (window.history.state as { idx?: number } | null)?.idx ?? 0
        if (historyIndex > 0) {
            navigate(-1)
        } else {
            navigate(fallback, { replace: true })
        }
    }
}
