import { useEffect, useState } from 'react'
import Logo from './Logo'
import './SplashScreen.css'

// The splash waits only for the fonts, so the logo and the next screen never visibly change font,
// and never longer than this.
const MAX_WAIT_MS = 800
// Must match the fade in SplashScreen.css.
const FADE_MS = 200

type Phase = 'visible' | 'leaving' | 'gone'

// Shown on top of the app at start while the router decides where to go (normally /logga-in, since
// the session lives in memory only). It adds no delay of its own and is hidden from screen readers.
function SplashScreen() {
    const [phase, setPhase] = useState<Phase>('visible')

    useEffect(() => {
        let cancelled = false
        let fadeTimer: number | undefined
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        const fontsReady = document.fonts.ready
        const maxWait = new Promise((resolve) => window.setTimeout(resolve, MAX_WAIT_MS))

        void Promise.race([fontsReady, maxWait]).then(() => {
            if (cancelled) return
            if (reduceMotion) {
                setPhase('gone')
                return
            }
            setPhase('leaving')
            fadeTimer = window.setTimeout(() => setPhase('gone'), FADE_MS)
        })

        return () => {
            cancelled = true
            window.clearTimeout(fadeTimer)
        }
    }, [])

    if (phase === 'gone') return null

    return (
        <div className={phase === 'leaving' ? 'splash splash--leaving' : 'splash'} aria-hidden="true">
            <Logo variant="splash" />
        </div>
    )
}

export default SplashScreen
