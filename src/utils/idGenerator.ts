import {randomUUID} from 'crypto';

/**
 * Generates a cryptographically strong UUID v4 identifier.
 */
export function generateGuid(): string {
    return randomUUID();
}
