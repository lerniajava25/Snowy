// Current password policy (docs/api-contract.md): at most 72 UTF-8 bytes, no other strength rules.
// Passwords are never trimmed, logged or put in URLs.
export const MAX_PASSWORD_BYTES = 72

const encoder = new TextEncoder()

export function isPasswordTooLong(password: string): boolean {
    return encoder.encode(password).length > MAX_PASSWORD_BYTES
}
