import { MapPinIcon } from '../icons'

// Blue pin tile, shared by the area list rows and the measuring place sheet header. Decorative.
// Styles are in sheets.css.
function PlaceIcon() {
    return (
        <span className="place-icon" aria-hidden="true">
            <MapPinIcon />
        </span>
    )
}

export default PlaceIcon
