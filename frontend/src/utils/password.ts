// Only new passwords have a minimum length. All passwords use the BCrypt byte limit.
export const MIN_PASSWORD_LENGTH = 8
export const MAX_PASSWORD_BYTES = 72

const encoder = new TextEncoder()

export function isPasswordTooShort(password: string): boolean {
    return Array.from(password).length < MIN_PASSWORD_LENGTH
}

export function isPasswordTooLong(password: string): boolean {
    return encoder.encode(password).length > MAX_PASSWORD_BYTES
}
