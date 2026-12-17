import {randomBytes, scryptSync, timingSafeEqual} from 'crypto';
import {User} from '../models/User';
import {generateGuid} from '../utils/idGenerator';
import {JsonStore} from '../utils/jsonStore';
import {normalizeNonEmptyString} from '../utils/validation';

export type RegisterResult = 'created' | 'duplicate' | 'invalid';

function hashPassword(password: string): string {
    const salt = randomBytes(16).toString('hex');
    const derived = scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
    const [salt, keyHex] = storedHash.split(':');
    if (!salt || !keyHex) {
        return false;
    }
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) {
        return false;
    }
    return timingSafeEqual(keyBuf, derivedBuf);
}

/**
 * Manages user accounts with scrypt password hashing and active session tokens.
 */
export class AuthService {
    private readonly store: JsonStore<User[]>;
    private users: User[];
    private sessions: Map<string, string> = new Map();

    constructor(
        adminUsername: string = process.env.ADMIN_USERNAME || 'admin',
        adminPassword: string = process.env.ADMIN_PASSWORD || '1234',
        persist: boolean = process.env.NODE_ENV !== 'test',
    ) {
        this.store = new JsonStore<User[]>('users.json', persist);
        const defaultAdmin: User = {
            uid: '0',
            username: adminUsername,
            passwordHash: hashPassword(adminPassword),
        };
        const loaded = this.store.load([defaultAdmin]);
        // Keep seeded admin in sync with env configuration if present
        const adminIndex = loaded.findIndex(u => u.uid === '0');
        if (adminIndex === -1) {
            loaded.unshift(defaultAdmin);
        } else {
            loaded[adminIndex] = defaultAdmin;
        }
        this.users = loaded;
        this.store.save(this.users);
    }

    /**
     * Registers a new user after validating credentials and uniqueness.
     */
    register(username: unknown, password: unknown): RegisterResult {
        const cleanUsername = normalizeNonEmptyString(username);
        const rawPassword = typeof password === 'string' && password.length > 0 ? password : null;
        if (!cleanUsername || !rawPassword) {
            return 'invalid';
        }
        if (this.users.some(u => u.username === cleanUsername)) {
            return 'duplicate';
        }
        this.users.push({
            uid: generateGuid(),
            username: cleanUsername,
            passwordHash: hashPassword(rawPassword),
        });
        this.store.save(this.users);
        return 'created';
    }

    /**
     * Authenticates credentials and returns a new session token, or null on failure.
     */
    login(username: unknown, password: unknown): string | null {
        const cleanUsername = normalizeNonEmptyString(username);
        if (!cleanUsername || typeof password !== 'string' || password.length === 0) {
            return null;
        }
        const user = this.users.find(u => u.username === cleanUsername);
        if (!user || !verifyPassword(password, user.passwordHash)) {
            return null;
        }
        const sessionToken = generateGuid();
        this.sessions.set(sessionToken, user.username);
        return sessionToken;
    }

    /**
     * Invalidates an active session token.
     */
    logout(sessionToken: unknown): void {
        if (typeof sessionToken === 'string') {
            this.sessions.delete(sessionToken);
        }
    }

    /**
     * Returns the authenticated user for a session token, or undefined.
     */
    isAuthenticated(sessionToken: unknown): User | undefined {
        if (typeof sessionToken !== 'string' || !sessionToken) {
            return undefined;
        }
        const username = this.sessions.get(sessionToken);
        if (!username) {
            return undefined;
        }
        return this.users.find(u => u.username === username);
    }
}

export const authService = new AuthService();
