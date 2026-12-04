import { Link } from 'react-router-dom'
import { PlusCircleIcon } from './icons'
import './NewMeasurementButton.css'

// Floating button above the navbar that starts the measurement flow (shown without the navbar).
function NewMeasurementButton() {
    return (
        <Link to="/rapport/ny" className="button button--primary new-measurement-button">
            <PlusCircleIcon />
            Ny mätning
        </Link>
    )
}

export default NewMeasurementButton
