// Characters as the backend counts them (Unicode code points): an emoji is one here but two in .length.
export function codePointLength(text: string): number {
    return [...text].length
}
