import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CameraIcon } from './icons'
import './NewMeasurementButton.css'

// Full-width "Ny rapport" fixed above the navbar, like the button in the map's bottom sheets.
// A strip in the page background sits behind it, so list rows scrolling underneath are hidden.
// children: more buttons under it.
function NewMeasurementButton({ children }: { children?: ReactNode }) {
    return (
        <div className="new-measurement-bar">
            <Link to="/rapport/ny" className="button button--primary new-measurement-bar__button">
                <CameraIcon />
                Ny rapport
            </Link>
            {children}
        </div>
    )
}

export default NewMeasurementButton
