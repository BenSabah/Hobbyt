/**
 * Returns a trimmed non-empty string, or null when the value is invalid or blank.
 */
export function normalizeNonEmptyString(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

/**
 * Validates that a URL string uses the http or https protocol.
 */
export function normalizeHttpUrl(value: unknown): string | null {
    const trimmed = normalizeNonEmptyString(value);
    if (!trimmed) {
        return null;
    }
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            return parsed.toString();
        }
        return null;
    } catch {
        return null;
    }
}
