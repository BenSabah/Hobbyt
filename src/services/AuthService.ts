import {randomBytes, scryptSync, timingSafeEqual} from 'crypto';
import {Pool} from 'pg';
import {ensureSchema, getPool, tableName} from '../db/postgres';
import {User} from '../models/User';
import {generateGuid} from '../utils/idGenerator';
import {normalizeNonEmptyString} from '../utils/validation';

export type RegisterResult = 'created' | 'duplicate' | 'invalid';

const SESSION_TTL_MS = 3.6e+6;

interface InMemoryUserRecord extends User {
    sessionToken?: string | null;
    sessionExpiresAt?: number | null;
}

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
 * Manages regular user accounts (and their latest session token) in PostgreSQL
 * or in-memory fallback, while keeping the admin user and session purely in memory.
 */
export class AuthService {
    private readonly pool: Pool | null;
    private readonly adminUser: User | null;
    private adminSession: {token: string; expiresAt: number} | null = null;
    private users: InMemoryUserRecord[] = [];
    private dbInitPromise: Promise<void> | null = null;

    constructor(
        adminUsername: string | undefined = process.env.ADMIN_USERNAME,
        adminPassword: string | undefined = process.env.ADMIN_PASSWORD,
        persist: boolean = true,
    ) {
        const cleanAdminUser = normalizeNonEmptyString(adminUsername);
        const rawAdminPass = typeof adminPassword === 'string' && adminPassword.length > 0 ? adminPassword : null;
        this.adminUser =
            cleanAdminUser && rawAdminPass
                ? {
                      uid: '0',
                      username: cleanAdminUser,
                      passwordHash: hashPassword(rawAdminPass),
                      role: 'admin',
                  }
                : null;
        this.pool = getPool(persist);
    }

    private async ensureDbReady(): Promise<Pool> {
        const activePool = this.pool!;
        if (!this.dbInitPromise) {
            this.dbInitPromise = ensureSchema(activePool).catch(err => {
                this.dbInitPromise = null;
                throw err;
            });
        }
        await this.dbInitPromise;
        return activePool;
    }

    /**
     * Registers a new regular user after validating credentials and uniqueness.
     */
    async register(username: unknown, password: unknown): Promise<RegisterResult> {
        const cleanUsername = normalizeNonEmptyString(username);
        const rawPassword = typeof password === 'string' && password.length > 0 ? password : null;
        if (!cleanUsername || !rawPassword) {
            return 'invalid';
        }
        if (this.adminUser && cleanUsername === this.adminUser.username) {
            return 'duplicate';
        }

        const passwordHash = hashPassword(rawPassword);

        if (this.pool) {
            const db = await this.ensureDbReady();
            const result = await db.query(
                `INSERT INTO ${tableName('users')} (uid, username, password_hash)
                 VALUES ($1, $2, $3)
                 ON CONFLICT (username) DO NOTHING
                 RETURNING uid`,
                [generateGuid(), cleanUsername, passwordHash],
            );
            return (result.rowCount ?? 0) > 0 ? 'created' : 'duplicate';
        }

        if (this.users.some(u => u.username === cleanUsername)) {
            return 'duplicate';
        }
        this.users.push({
            uid: generateGuid(),
            username: cleanUsername,
            passwordHash,
            role: 'user',
        });
        return 'created';
    }

    /**
     * Authenticates admin (in memory) or a regular user and keeps only their latest session.
     */
    async login(username: unknown, password: unknown): Promise<string | null> {
        const cleanUsername = normalizeNonEmptyString(username);
        if (!cleanUsername || typeof password !== 'string' || password.length === 0) {
            return null;
        }

        const sessionToken = generateGuid();
        const expiresAt = Date.now() + SESSION_TTL_MS;

        if (
            this.adminUser &&
            cleanUsername === this.adminUser.username &&
            verifyPassword(password, this.adminUser.passwordHash)
        ) {
            this.adminSession = {token: sessionToken, expiresAt};
            return sessionToken;
        }

        if (this.pool) {
            const db = await this.ensureDbReady();
            const result = await db.query<{uid: string; password_hash: string}>(
                `SELECT uid, password_hash FROM ${tableName('users')} WHERE username = $1`,
                [cleanUsername],
            );
            const row = result.rows[0];
            if (!row || !verifyPassword(password, row.password_hash)) {
                return null;
            }
            await db.query(
                `UPDATE ${tableName('users')}
                 SET session_token = $2, session_expires_at = $3
                 WHERE uid = $1`,
                [row.uid, sessionToken, expiresAt],
            );
            return sessionToken;
        }

        const user = this.users.find(u => u.username === cleanUsername);
        if (!user || !verifyPassword(password, user.passwordHash)) {
            return null;
        }
        user.sessionToken = sessionToken;
        user.sessionExpiresAt = expiresAt;
        return sessionToken;
    }

    /**
     * Invalidates an active session token.
     */
    async logout(sessionToken: unknown): Promise<void> {
        if (typeof sessionToken !== 'string' || !sessionToken) {
            return;
        }
        if (this.adminSession?.token === sessionToken) {
            this.adminSession = null;
            return;
        }
        if (this.pool) {
            const db = await this.ensureDbReady();
            await db.query(
                `UPDATE ${tableName('users')}
                 SET session_token = NULL, session_expires_at = NULL
                 WHERE session_token = $1`,
                [sessionToken],
            );
            return;
        }
        const user = this.users.find(u => u.sessionToken === sessionToken);
        if (user) {
            user.sessionToken = null;
            user.sessionExpiresAt = null;
        }
    }

    /**
     * Returns the authenticated user for a session token, or undefined.
     */
    async isAuthenticated(sessionToken: unknown): Promise<User | undefined> {
        if (typeof sessionToken !== 'string' || !sessionToken) {
            return undefined;
        }

        if (this.adminSession?.token === sessionToken) {
            if (this.adminSession.expiresAt < Date.now()) {
                this.adminSession = null;
                return undefined;
            }
            return this.adminUser ?? undefined;
        }

        if (this.pool) {
            const db = await this.ensureDbReady();
            const result = await db.query<{
                uid: string;
                username: string;
                password_hash: string;
                session_expires_at: string | null;
            }>(
                `SELECT uid, username, password_hash, session_expires_at
                 FROM ${tableName('users')}
                 WHERE session_token = $1`,
                [sessionToken],
            );
            const row = result.rows[0];
            if (!row) {
                return undefined;
            }
            if (!row.session_expires_at || Number(row.session_expires_at) < Date.now()) {
                await db.query(
                    `UPDATE ${tableName('users')}
                     SET session_token = NULL, session_expires_at = NULL
                     WHERE uid = $1`,
                    [row.uid],
                );
                return undefined;
            }
            return {
                uid: row.uid,
                username: row.username,
                passwordHash: row.password_hash,
                role: 'user',
            };
        }

        const user = this.users.find(u => u.sessionToken === sessionToken);
        if (!user) {
            return undefined;
        }
        if (!user.sessionExpiresAt || user.sessionExpiresAt < Date.now()) {
            user.sessionToken = null;
            user.sessionExpiresAt = null;
            return undefined;
        }
        return {
            uid: user.uid,
            username: user.username,
            passwordHash: user.passwordHash,
            role: user.role,
        };
    }
}

export const authService = new AuthService();
