import { SnowflakeIcon } from './icons'
import './Logo.css'

type LogoProps = {
    size?: 'md' | 'lg' | 'xl'
}

function Logo({ size = 'md' }: LogoProps) {
    return (
        <span className={`logo logo--${size}`}>
            <SnowflakeIcon className="logo__icon" />
            <span className="logo__text">Snowy</span>
        </span>
    )
}

export default Logo
