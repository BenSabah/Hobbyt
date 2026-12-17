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

/**
 * Parses an event timestamp (ISO 8601 string or epoch ms) and returns a UTC ISO 8601 (`Z`) string.
 */
export function normalizeEventTime(value: unknown): string | null {
    if (typeof value === 'number') {
        if (!Number.isFinite(value) || value <= 0) {
            return null;
        }
        const date = new Date(value);
        return isNaN(date.getTime()) ? null : date.toISOString();
    }
    if (typeof value !== 'string') {
        return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
        return null;
    }
    if (/^\d+$/.test(trimmed)) {
        const numeric = Number(trimmed);
        if (!Number.isSafeInteger(numeric) || numeric <= 0) {
            return null;
        }
        const date = new Date(numeric);
        return isNaN(date.getTime()) ? null : date.toISOString();
    }
    const parsedMs = Date.parse(trimmed);
    if (!Number.isFinite(parsedMs) || parsedMs <= 0) {
        return null;
    }
    return new Date(parsedMs).toISOString();
}
