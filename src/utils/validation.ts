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

const ISO_UTC_Z_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?Z$/;

/**
 * Validates that an event timestamp is an ISO 8601 string in UTC (`Z`) timezone
 * and returns its canonical `.toISOString()` representation, or null if invalid.
 */
export function normalizeEventTime(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null;
    }
    const trimmed = value.trim();
    const match = ISO_UTC_Z_RE.exec(trimmed);
    if (!match) {
        return null;
    }

    const [, yearStr, monthStr, dayStr, hourStr, minuteStr, secondStr] = match;
    const date = new Date(trimmed);
    if (isNaN(date.getTime()) || date.getTime() <= 0) {
        return null;
    }

    // Reject impossible calendar dates that Date.parse would silently roll over
    if (
        date.getUTCFullYear() !== Number(yearStr) ||
        date.getUTCMonth() + 1 !== Number(monthStr) ||
        date.getUTCDate() !== Number(dayStr) ||
        date.getUTCHours() !== Number(hourStr) ||
        date.getUTCMinutes() !== Number(minuteStr) ||
        (secondStr !== undefined && date.getUTCSeconds() !== Number(secondStr))
    ) {
        return null;
    }

    return date.toISOString();
}
