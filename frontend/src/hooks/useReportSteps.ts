import { useEffect, useRef, useState } from 'react'
import type { Step } from '../components/report/reportSteps'

// Which step of the measurement flow is shown, and where focus goes when it changes.
export function useReportSteps() {
    const [step, setStep] = useState<Step>('photo')

    // After a step change, focus moves to the new step's heading, so keyboard and screen reader users hear
    // where they are (the tapped button is gone). Not on the first render. Error handling that moves focus
    // itself always stays on the same step, so it is never overridden.
    const stepTitleRef = useRef<HTMLHeadingElement>(null)
    const sentHeadingRef = useRef<HTMLHeadingElement>(null)
    const shownStepRef = useRef(step)
    useEffect(() => {
        if (step === shownStepRef.current) return
        shownStepRef.current = step
        const frame = requestAnimationFrame(() => (step === 'sent' ? sentHeadingRef : stepTitleRef).current?.focus())
        return () => cancelAnimationFrame(frame)
    }, [step])

    function goTo(next: Step) {
        setStep(next)
        window.scrollTo({ top: 0 })
    }

    return { step, goTo, stepTitleRef, sentHeadingRef }
}
