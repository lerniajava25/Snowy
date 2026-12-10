import { Link } from 'react-router-dom'
import { CameraIcon } from '../icons'

// "Ny rapport" in the map's bottom sheets. Always available: areas are not enforced by the backend.
function NewReportLink() {
    return (
        <Link to="/rapport/ny" className="button button--primary sheet__action">
            <CameraIcon />
            Ny rapport
        </Link>
    )
}

export default NewReportLink
