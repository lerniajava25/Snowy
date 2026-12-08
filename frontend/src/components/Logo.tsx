import './Logo.css'

type LogoProps = {
    // brand: snowflake and name in a row (login page). splash: large and stacked, white on blue.
    variant?: 'brand' | 'splash'
}

function Logo({ variant = 'brand' }: LogoProps) {
    return (
        <span className={`logo logo--${variant}`}>
            <span className="logo__icon" aria-hidden="true" />
            <span className="logo__text">Snowy</span>
        </span>
    )
}

export default Logo
