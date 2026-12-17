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

// Two people (everyone in the organization).
export function UsersIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <circle cx="9" cy="8" r="3.5" />
            <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
            <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" />
            <path d="M18.5 14.2a6.5 6.5 0 0 1 3 5.8" />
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

// Padlock with two dots (Figma: "Byt lösenord").
export function LockIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <rect x="4.5" y="10" width="15" height="11" rx="2.5" />
            <path d="M8 10V7a4 4 0 0 1 8 0v3" />
            <path d="M10 15.5h.01M14 15.5h.01" strokeWidth="2.6" />
        </Icon>
    )
}

// Door bracket with an arrow pointing out (Figma: "Logga ut").
export function LogoutIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M9.5 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3.5" />
            <path d="M10 12h10M16.5 8.5 20 12l-3.5 3.5" />
        </Icon>
    )
}

// Open door (account active/inactive).
export function DoorIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M3 21h18" />
            <path d="M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17" />
            <path d="M14.5 12h.01" strokeWidth="2.6" />
        </Icon>
    )
}

// Warning triangle (Figma: error alert on "Lägg till användare", "Ta bort användare").
export function WarningIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M10.3 4.2 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z" />
            <path d="M12 9.5v4M12 17h.01" />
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

export function InfoIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 11v5.5M12 7.5h.01" />
        </Icon>
    )
}

export function SearchIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
        </Icon>
    )
}

export function MapPinIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0Z" />
            <circle cx="12" cy="10" r="3" />
        </Icon>
    )
}

export function PencilIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M15.5 4.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4 10.5-10.5Z" />
            <path d="m13.5 6.5 3 3" />
        </Icon>
    )
}

// A road seen in perspective (road surface).
export function RoadIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M9 3 4 21M15 3l5 18" />
            <path d="M12 4v2.5M12 10.5v3M12 17.5V20" />
        </Icon>
    )
}

// Measuring stick (snow depth).
export function RulerIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <rect x="8" y="2.5" width="8" height="19" rx="1.5" />
            <path d="M8 7h3M8 11h4M8 15h3M8 19h4" />
        </Icon>
    )
}

// A picture (choose an existing image).
export function ImageIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="9" cy="9.5" r="1.75" />
            <path d="m21 16-5-5-9 9" />
        </Icon>
    )
}

export function MapOffIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M8.4 3.6 9 4l6 2 6-2v13.5M15 6v4.5M21 20l-6 2-6-2-6 2V6l3-1M9 4v1M9 9v11" />
            <path d="m2 2 20 20" />
        </Icon>
    )
}

export function RefreshIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
            <path d="M21 3v5h-5" />
            <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
            <path d="M8 16H3v5" />
        </Icon>
    )
}

// Snowflake: six arms with a V at each tip.
export function SnowflakeIcon(props: IconProps) {
    const arm = (
        <>
            <path d="M12 12V2" />
            <path d="M8.5 3.5 12 7l3.5-3.5" />
        </>
    )

    return (
        <Icon {...props}>
            {[0, 60, 120, 180, 240, 300].map((angle) => (
                <g key={angle} transform={`rotate(${angle} 12 12)`}>
                    {arm}
                </g>
            ))}
        </Icon>
    )
}

// Cloud: an hour without precipitation.
export function CloudIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9Z" />
        </Icon>
    )
}

export function WindIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M12.8 19.6A2 2 0 1 0 14 16H2" />
            <path d="M17.5 8a2.5 2.5 0 1 1 2 4H2" />
            <path d="M9.8 4.4A2 2 0 1 1 11 8H2" />
        </Icon>
    )
}

// Drop: the amount of precipitation.
export function DropIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M12 2.5c3.5 4 6.5 7.6 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10.1 8.5 6.5 12 2.5Z" />
        </Icon>
    )
}

// Four-pointed sparkle (AI).
export function SparkleIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M12 3c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7Z" />
            <path d="M19 15.5c.25 1.6.9 2.25 2.5 2.5-1.6.25-2.25.9-2.5 2.5-.25-1.6-.9-2.25-2.5-2.5 1.6-.25 2.25-.9 2.5-2.5Z" />
        </Icon>
    )
}

// Paper plane pointing right (send).
export function SendIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M4 12 3 4l18 8-18 8 1-8Z" />
            <path d="M4 12h8" />
        </Icon>
    )
}

// Chat bubble with a small sparkle in the top right corner (the AI chat).
export function AiChatIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M13 4.5H8a5 5 0 0 0-5 5v3a5 5 0 0 0 5 5h.5V21l4-3.5H13a5 5 0 0 0 5-5V12" />
            <path d="M19 1.75c.3 1.9 1.35 2.95 3.25 3.25-1.9.3-2.95 1.35-3.25 3.25-.3-1.9-1.35-2.95-3.25-3.25 1.9-.3 2.95-1.35 3.25-3.25Z" />
        </Icon>
    )
}

// Plain chat bubble (a report's comment).
export function CommentIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <path d="M20 4H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h3v4l5-4h8a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1Z" />
        </Icon>
    )
}

// Time, in front of when a request was created.
export function ClockIcon(props: IconProps) {
    return (
        <Icon {...props}>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
        </Icon>
    )
}

// "More actions" menu.
export function MoreIcon(props: IconProps) {
    return (
        <Icon strokeWidth={3} {...props}>
            <path d="M5 12h.01M12 12h.01M19 12h.01" />
        </Icon>
    )
}
