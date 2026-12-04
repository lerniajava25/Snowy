import { useEffect, useState } from 'react'
import { checkBackendHealth } from '../../services/api'

type HealthStatus = 'checking' | 'up' | 'down'

const statusText: Record<HealthStatus, string> = {
    checking: 'Kontrollerar…',
    up: 'Ansluten',
    down: 'Ej ansluten',
}

// Development-only backend status. Rendered only when import.meta.env.DEV is true.
function DevHealthIndicator() {
    const [status, setStatus] = useState<HealthStatus>('checking')

    useEffect(() => {
        let active = true

        checkBackendHealth()
            .then((healthy) => {
                if (active) setStatus(healthy ? 'up' : 'down')
            })
            .catch(() => {
                if (active) setStatus('down')
            })

        return () => {
            active = false
        }
    }, [])

    return (
        <div className="dev-health" role="status">
            <span className={`dev-health__dot dev-health__dot--${status}`} aria-hidden="true" />
            <span>API: {statusText[status]}</span>
        </div>
    )
}

export default DevHealthIndicator
