import { useEffect, useRef } from 'react'

// Moves focus to the page title after a page change, like the report flow does, so screen readers
// announce the new page. Pass the ref to PageHeader's titleRef.
export function useFocusTitle() {
    const titleRef = useRef<HTMLHeadingElement>(null)

    useEffect(() => {
        const frame = requestAnimationFrame(() => titleRef.current?.focus())
        return () => cancelAnimationFrame(frame)
    }, [])

    return titleRef
}
