import { useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { getCurrentUser, subscribeToSession } from '../auth/session'
import AvatarDialog from '../components/AvatarDialog'
import { CameraIcon, ChevronRightIcon, LockIcon, LogoutIcon } from '../components/icons'
import Avatar from '../components/ui/Avatar'
import Button from '../components/ui/Button'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import ErrorBanner from '../components/ui/ErrorBanner'
import Notice from '../components/ui/Notice'
import PageHeader from '../components/ui/PageHeader'
import Spinner from '../components/ui/Spinner'
import { useFocusTitle } from '../hooks/useFocusTitle'
import { useOwnAvatar } from '../hooks/useOwnAvatar'
import { ApiError, logout } from '../services/api'
import { getErrorMessage } from '../services/errorMessages'
import { isAvatarSupported, uploadOwnAvatar } from '../services/users'
import { ACCEPTED_IMAGE_TYPES, toSquareJpeg } from '../utils/image'
import './ProfilePage.css'

// Set by ChangePasswordPage after the server has confirmed the change.
export type ProfileLocationState = { passwordChanged?: boolean } | null

// /profil for every role. Name and email come from GET /users/me (kept in the session at login).
function ProfilePage() {
    const user = useSyncExternalStore(subscribeToSession, getCurrentUser)
    const location = useLocation()
    const navigate = useNavigate()
    const titleRef = useFocusTitle()
    const [passwordChanged, setPasswordChanged] = useState(false)
    // Usually there on arrival, but it can come later if the user went back here while the password was being saved.
    if (!passwordChanged && (location.state as ProfileLocationState)?.passwordChanged) setPasswordChanged(true)
    const [confirmingLogout, setConfirmingLogout] = useState(false)
    const [loggingOut, setLoggingOut] = useState(false)
    const [logoutError, setLogoutError] = useState(false)
    const logoutRef = useRef<HTMLButtonElement>(null)

    const {
        url: avatarUrl,
        failed: avatarFailed,
        retrying: avatarRetrying,
        retry: retryAvatar,
    } = useOwnAvatar(user)
    const canChangeAvatar = user !== null && isAvatarSupported(user)
    // The cropped picture waiting for "Spara". url is a local preview, revoked when the dialog closes.
    const [chosen, setChosen] = useState<{ file: File; url: string } | null>(null)
    const [avatarBusy, setAvatarBusy] = useState<'reading' | 'saving' | null>(null)
    const [uploadError, setUploadError] = useState<string | null>(null)
    const [avatarError, setAvatarError] = useState<string | null>(null)
    const [avatarSaved, setAvatarSaved] = useState(false)
    const fileInputRef = useRef<HTMLInputElement>(null)
    const avatarErrorRef = useRef<HTMLDivElement>(null)
    // The badge or the row, whichever opened the file picker: focus goes back there.
    const openedFromRef = useRef<HTMLButtonElement | null>(null)

    const mountedRef = useRef(false)
    useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
        }
    }, [])

    useEffect(() => {
        if (avatarError) avatarErrorRef.current?.focus()
    }, [avatarError])

    useEffect(() => {
        if (!chosen) return
        return () => URL.revokeObjectURL(chosen.url)
    }, [chosen])

    // The notice is shown once: going back to this page later must not show it again.
    useEffect(() => {
        if (passwordChanged) navigate(location.pathname, { replace: true, state: null })
    }, [passwordChanged, navigate, location.pathname])

    function chooseAvatar(opener: HTMLButtonElement) {
        openedFromRef.current = opener
        fileInputRef.current?.click()
    }

    async function handleFile(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0]
        // Reset so choosing the same file again still triggers a change.
        event.target.value = ''
        if (!file) return
        setAvatarError(null)
        setAvatarSaved(false)

        // Some devices leave the type empty; decoding decides for those.
        if (file.type && !ACCEPTED_IMAGE_TYPES.includes(file.type)) {
            setAvatarError('Bildformatet stöds inte. Använd en bild i JPEG, PNG eller WebP.')
            return
        }
        setAvatarBusy('reading')
        try {
            const square = await toSquareJpeg(file)
            // The user left the page: nothing would revoke the preview URL.
            if (!mountedRef.current) return
            setUploadError(null)
            setChosen({ file: square, url: URL.createObjectURL(square) })
        } catch {
            setAvatarError('Bilden kunde inte läsas. Välj en annan bild.')
        } finally {
            setAvatarBusy(null)
        }
    }

    function closeAvatarDialog() {
        setChosen(null)
        setUploadError(null)
        requestAnimationFrame(() => openedFromRef.current?.focus())
    }

    // The new picture is shown on the page only after the server has answered.
    async function saveAvatar() {
        if (!chosen || avatarBusy) return
        setAvatarBusy('saving')
        setUploadError(null)
        try {
            await uploadOwnAvatar(chosen.file)
            setAvatarSaved(true)
            closeAvatarDialog()
        } catch (error) {
            // 401: the session has ended and RequireAuth shows the login page.
            if (!(error instanceof ApiError && error.status === 401)) {
                // 404: the server has no profile pictures. The general 404 text would not explain that.
                const unavailable = error instanceof ApiError && error.status === 404
                setUploadError(
                    unavailable
                        ? 'Profilbilder är inte tillgängliga just nu.'
                        : (getErrorMessage(error) ?? 'Något gick fel. Försök igen.'),
                )
            }
        } finally {
            setAvatarBusy(null)
        }
    }

    // Focus goes back to "Logga ut" after the dialog has closed. Closing a dialog restores focus to the element
    // focused before it opened, which is not always the button (e.g. Safari does not focus buttons on tap).
    async function confirmLogout() {
        if (loggingOut) return
        setConfirmingLogout(false)
        setLoggingOut(true)
        setLogoutError(false)
        try {
            await logout()
        } catch {
            setLogoutError(true)
        } finally {
            setLoggingOut(false)
        }
    }

    function cancelLogout() {
        setConfirmingLogout(false)
        requestAnimationFrame(() => logoutRef.current?.focus())
    }

    return (
        <>
            <PageHeader title="Profil" showBack={false} titleRef={titleRef} />
            <div className="page profile-page">
                {passwordChanged && <Notice>Lösenordet är ändrat.</Notice>}

                {avatarSaved && <Notice>Profilbilden är ändrad.</Notice>}
                {avatarError && (
                    <ErrorBanner ref={avatarErrorRef} title="Bilden kan inte användas" message={avatarError} />
                )}

                {user && (
                    <div className="identity">
                        <div className="profile-avatar">
                            <Avatar firstName={user.firstName} lastName={user.lastName} src={avatarUrl} />
                            {canChangeAvatar && (
                                <button
                                    type="button"
                                    className="profile-avatar__badge"
                                    aria-label="Ändra profilbild"
                                    disabled={avatarBusy !== null}
                                    onClick={(event) => chooseAvatar(event.currentTarget)}
                                >
                                    <CameraIcon />
                                </button>
                            )}
                        </div>
                        <div className="identity__text">
                            <h2 className="identity__name">
                                {user.firstName} {user.lastName}
                            </h2>
                            <p className="identity__email">{user.email}</p>
                            {avatarFailed && (
                                <p className="profile-avatar__failed" role="status">
                                    Profilbilden kunde inte hämtas.{' '}
                                    <button type="button" disabled={avatarRetrying} onClick={retryAvatar}>
                                        {avatarRetrying ? 'Hämtar…' : 'Försök igen'}
                                    </button>
                                </p>
                            )}
                        </div>
                    </div>
                )}

                {canChangeAvatar && (
                    // Opened by the badge and the row. No capture attribute, so phones offer the photo library too.
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept={ACCEPTED_IMAGE_TYPES.join(',')}
                        aria-label="Välj profilbild"
                        hidden
                        onChange={(event) => void handleFile(event)}
                    />
                )}

                <ul className="card-list" aria-label="Profilmeny">
                    {user && !canChangeAvatar && (
                        <li>
                            <div className="card-list__item card-list__item--static">
                                <CameraIcon />
                                <span className="card-list__label">Profilbild går inte att byta ännu</span>
                            </div>
                        </li>
                    )}
                    {canChangeAvatar && (
                        <li>
                            <button
                                type="button"
                                className="card-list__item"
                                disabled={avatarBusy !== null}
                                onClick={(event) => chooseAvatar(event.currentTarget)}
                            >
                                <CameraIcon />
                                <span className="card-list__label">Ändra profilbild</span>
                                {avatarBusy === 'reading' ? <Spinner label="Läser in bilden…" /> : <ChevronRightIcon />}
                            </button>
                        </li>
                    )}
                    <li>
                        <Link to="/profil/losenord" className="card-list__item">
                            <LockIcon />
                            <span className="card-list__label">Byt lösenord</span>
                            <ChevronRightIcon />
                        </Link>
                    </li>
                </ul>

                {logoutError && (
                    <ErrorBanner message="Utloggningen kunde inte bekräftas. Försök igen."
                        onRetry={() => void confirmLogout()} />
                )}
                <Button
                    loading={loggingOut}
                    ref={logoutRef}
                    variant="danger-outline"
                    className="profile-page__logout"
                    onClick={() => setConfirmingLogout(true)}
                >
                    <LogoutIcon />
                    Logga ut
                </Button>
            </div>

            {chosen && (
                <AvatarDialog
                    previewUrl={chosen.url}
                    saving={avatarBusy === 'saving'}
                    error={uploadError}
                    onSave={() => void saveAvatar()}
                    onCancel={closeAvatarDialog}
                />
            )}

            <ConfirmDialog
                open={confirmingLogout}
                title="Vill du logga ut?"
                message="Du behöver logga in igen för att använda Snowy."
                confirmLabel="Logga ut"
                cancelLabel="Avbryt"
                confirmVariant="danger"
                onConfirm={() => void confirmLogout()}
                onCancel={cancelLogout}
            />
        </>
    )
}

export default ProfilePage
