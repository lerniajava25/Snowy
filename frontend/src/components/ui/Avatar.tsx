import './ui.css'

type AvatarProps = {
    firstName: string
    lastName: string
    size?: 'sm' | 'lg'
}

function initials(firstName: string, lastName: string): string {
    return `${firstName.trim().charAt(0)}${lastName.trim().charAt(0)}`.toLocaleUpperCase('sv')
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
