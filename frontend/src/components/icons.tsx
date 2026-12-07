import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

// Decorative inline icons. Give the surrounding button or link an accessible name.
function Icon({ children, ...props }: IconProps) {
    return (
        <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
            {...props}
        >
            {children}
        </svg>
    )
}

export function MapIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z" />
            <path d="M9 4v14M15 6v14" />
        </Icon>
    )
}

export function ClipboardIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <rect x="5" y="4" width="14" height="17" rx="2" />
            <path d="M9 2.5h6v3H9z" />
            <path d="M11 10.5h4M11 14h4M11 17.5h4M8.5 10.5h.01M8.5 14h.01M8.5 17.5h.01" />
        </Icon>
    )
}

export function PlusCircleIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v8M8 12h8" />
        </Icon>
    )
}

export function CameraIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
            <circle cx="12" cy="13.5" r="3.5" />
        </Icon>
    )
}

export function ProfileIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21a8 8 0 0 1 16 0" />
        </Icon>
    )
}

export function AdminIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" />
            <circle cx="12" cy="10" r="2.25" />
            <path d="M8.5 16.25a4 4 0 0 1 7 0" />
        </Icon>
    )
}

export function BackIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M16 4 8 12l8 8" />
        </Icon>
    )
}

export function ChevronRightIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="m9 5 7 7-7 7" />
        </Icon>
    )
}

export function CloseIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M6 6l12 12M18 6 6 18" />
        </Icon>
    )
}

export function LocateIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <circle cx="12" cy="12" r="7" />
            <circle cx="12" cy="12" r="2.5" />
            <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
        </Icon>
    )
}

export function CheckIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="m5 12.5 4.5 4.5L19 7.5" />
        </Icon>
    )
}

export function MinusIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M5 12h14" />
        </Icon>
    )
}

export function PlusIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M12 5v14M5 12h14" />
        </Icon>
    )
}

export function AlertIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7.5v5.5M12 16.5h.01" />
        </Icon>
    )
}

export function SnowflakeIcon(props: IconProps) {
    const arm = (
        <>
            <path d="M12 12V2" />
            <path d="M8.5 3.5 12 7l3.5-3.5" />
        </>
    )

    return (
        <Icon strokeWidth="2.25" {...props}>
            {[0, 60, 120, 180, 240, 300].map((angle) => (
                <g key={angle} transform={`rotate(${angle} 12 12)`}>
                    {arm}
                </g>
            ))}
        </Icon>
    )
}
