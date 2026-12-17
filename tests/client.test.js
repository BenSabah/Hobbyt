const {
    parseDateValue,
    formatIsoToLocal,
    formatIsoToDatetimeLocal,
    toUtcIsoString,
    isValidHttpUrl,
} = require('../public/js/script');

describe('Client Date & URL Helpers (public/js/script.js)', () => {
    it('should parse ISO strings and numeric epochs safely', () => {
        expect(parseDateValue('2026-12-20T17:30:00.000Z').toISOString()).toBe('2026-12-20T17:30:00.000Z');
        expect(parseDateValue('1798000000000').getTime()).toBe(1798000000000);
        expect(parseDateValue('')).toBeNull();
        expect(parseDateValue('not-a-date')).toBeNull();
    });

    it('should format valid ISO timestamps to locale string and handle invalid input', () => {
        const formatted = formatIsoToLocal('2026-12-20T17:30:00.000Z');
        expect(formatted).not.toBe('Invalid Date');
        expect(formatted.length).toBeGreaterThan(0);
        expect(formatIsoToLocal('invalid')).toBe('Invalid Date');
    });

    it('should snap datetime-local values to 5-minute increments in local time', () => {
        const localDate = new Date(2026, 11, 20, 14, 17, 0, 0); // 14:17 local -> snaps to 14:15
        expect(formatIsoToDatetimeLocal(localDate.toISOString())).toBe('2026-12-20T14:15');

        const roundUpDate = new Date(2026, 11, 20, 14, 18, 0, 0); // 14:18 local -> snaps to 14:20
        expect(formatIsoToDatetimeLocal(roundUpDate.toISOString())).toBe('2026-12-20T14:20');

        expect(formatIsoToDatetimeLocal('bad')).toBe('');
    });

    it('should convert local datetime-local input into UTC ISO 8601 Z string', () => {
        const localStr = '2026-12-20T14:15';
        const expected = new Date(localStr).toISOString();
        expect(toUtcIsoString(localStr)).toBe(expected);
        expect(toUtcIsoString(localStr).endsWith('Z')).toBe(true);
        expect(toUtcIsoString('')).toBeNull();
        expect(toUtcIsoString('invalid')).toBeNull();
    });

    it('should validate http and https URLs only', () => {
        expect(isValidHttpUrl('https://example.com/a.png')).toBe(true);
        expect(isValidHttpUrl('http://example.com/a.png')).toBe(true);
        expect(isValidHttpUrl('javascript:alert(1)')).toBe(false);
        expect(isValidHttpUrl('not-a-url')).toBe(false);
    });
});
