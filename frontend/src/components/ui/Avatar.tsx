import { useState } from 'react'
import './ui.css'

type AvatarProps = {
    firstName: string
    lastName: string
    size?: 'xs' | 'sm' | 'lg'
    // The person's picture. Without one, or if it cannot be shown, the initials are used.
    src?: string | null
}

function initials(firstName: string, lastName: string): string {
    // By code point, so a character outside the BMP is never cut in half.
    const first = (name: string) => Array.from(name.trim())[0] ?? ''
    return `${first(firstName)}${first(lastName)}`.toLocaleUpperCase('sv')
}

// Round avatar with the person's picture or initials. Decorative: the name is always shown next to it.
function Avatar({ firstName, lastName, size = 'lg', src }: AvatarProps) {
    const [brokenSrc, setBrokenSrc] = useState<string | null>(null)

    return (
        <span className={`avatar avatar--${size}`} aria-hidden="true">
            {src && src !== brokenSrc ? (
                <img src={src} alt="" className="avatar__image" onError={() => setBrokenSrc(src)} />
            ) : (
                initials(firstName, lastName)
            )}
        </span>
    )
}

export default Avatar
