import { useEffect, useRef, useState } from 'react'

// Starts loading a little before the row scrolls into view.
const PRELOAD_MARGIN = '200px 0px'

// Attach ref to an element; visible becomes true once it is near the screen, and then stays true.
export function useNearScreen<T extends Element>() {
    const ref = useRef<T>(null)
    const [visible, setVisible] = useState(false)

    useEffect(() => {
        const element = ref.current
        if (visible || !element) return

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    setVisible(true)
                    observer.disconnect()
                }
            },
            { rootMargin: PRELOAD_MARGIN },
        )
        observer.observe(element)
        return () => observer.disconnect()
    }, [visible])

    return { ref, visible }
}
