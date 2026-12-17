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
 * Parses an event timestamp (epoch ms number, numeric string, or ISO date string).
 */
export function normalizeEventTime(value: unknown): number | null {
    if (typeof value === 'number') {
        return Number.isFinite(value) && value > 0 ? Math.trunc(value) : null;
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
        return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : null;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}
