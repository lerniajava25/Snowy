import './ui.css'

type AvatarProps = {
    firstName: string
    lastName: string
    size?: 'sm' | 'lg'
}

function initials(firstName: string, lastName: string): string {
    // By code point, so a character outside the BMP is never cut in half.
    const first = (name: string) => Array.from(name.trim())[0] ?? ''
    return `${first(firstName)}${first(lastName)}`.toLocaleUpperCase('sv')
}

// Round avatar with the person's initials. Decorative: the name is always shown next to it.
function Avatar({ firstName, lastName, size = 'lg' }: AvatarProps) {
    return (
        <span className={`avatar avatar--${size}`} aria-hidden="true">
            {initials(firstName, lastName)}
        </span>
    )
}

export default Avatar
