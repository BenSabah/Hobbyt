import {randomBytes, scryptSync, timingSafeEqual} from 'crypto';
import {Pool} from 'pg';
import {ensureSchema, getPool, tableName} from '../db/postgres';
import {User} from '../models/User';
import {generateGuid} from '../utils/idGenerator';
import {normalizeNonEmptyString} from '../utils/validation';

export type RegisterResult = 'created' | 'duplicate' | 'invalid';

const SESSION_TTL_MS = 3.6e+6;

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
 * Manages regular user accounts in PostgreSQL (or in-memory fallback) while
 * keeping the single admin account purely in memory from environment variables.
 */
export class AuthService {
    private readonly pool: Pool | null;
    private readonly adminUser: User | null;
    private users: User[] = [];
    private sessions: Map<string, {uid: string; expiresAt: number}> = new Map();
    private tokenByUid: Map<string, string> = new Map();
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
     * Authenticates admin (in memory) or a regular user and returns a session token.
     */
    async login(username: unknown, password: unknown): Promise<string | null> {
        const cleanUsername = normalizeNonEmptyString(username);
        if (!cleanUsername || typeof password !== 'string' || password.length === 0) {
            return null;
        }

        let matchedUid: string | null = null;
        if (
            this.adminUser &&
            cleanUsername === this.adminUser.username &&
            verifyPassword(password, this.adminUser.passwordHash)
        ) {
            matchedUid = this.adminUser.uid;
        } else if (this.pool) {
            const db = await this.ensureDbReady();
            const result = await db.query<{uid: string; password_hash: string}>(
                `SELECT uid, password_hash FROM ${tableName('users')} WHERE username = $1`,
                [cleanUsername],
            );
            const row = result.rows[0];
            if (row && verifyPassword(password, row.password_hash)) {
                matchedUid = row.uid;
            }
        } else {
            const user = this.users.find(u => u.username === cleanUsername);
            if (user && verifyPassword(password, user.passwordHash)) {
                matchedUid = user.uid;
            }
        }

        if (!matchedUid) {
            return null;
        }

        const sessionToken = generateGuid();
        const expiresAt = Date.now() + SESSION_TTL_MS;

        if (this.pool) {
            const db = await this.ensureDbReady();
            await db.query(
                `INSERT INTO ${tableName('sessions')} (uid, token, expires_at)
                 VALUES ($1, $2, $3)
                 ON CONFLICT (uid) DO UPDATE
                 SET token = EXCLUDED.token,
                     expires_at = EXCLUDED.expires_at`,
                [matchedUid, sessionToken, expiresAt],
            );
            return sessionToken;
        }

        const previousToken = this.tokenByUid.get(matchedUid);
        if (previousToken) {
            this.sessions.delete(previousToken);
        }
        this.tokenByUid.set(matchedUid, sessionToken);
        this.sessions.set(sessionToken, {uid: matchedUid, expiresAt});
        return sessionToken;
    }

    /**
     * Invalidates an active session token.
     */
    async logout(sessionToken: unknown): Promise<void> {
        if (typeof sessionToken !== 'string' || !sessionToken) {
            return;
        }
        if (this.pool) {
            const db = await this.ensureDbReady();
            await db.query(`DELETE FROM ${tableName('sessions')} WHERE token = $1`, [sessionToken]);
            return;
        }
        const existing = this.sessions.get(sessionToken);
        if (existing && this.tokenByUid.get(existing.uid) === sessionToken) {
            this.tokenByUid.delete(existing.uid);
        }
        this.sessions.delete(sessionToken);
    }

    /**
     * Returns the authenticated user for a session token, or undefined.
     */
    async isAuthenticated(sessionToken: unknown): Promise<User | undefined> {
        if (typeof sessionToken !== 'string' || !sessionToken) {
            return undefined;
        }

        if (this.pool) {
            const db = await this.ensureDbReady();
            const sessionRes = await db.query<{uid: string; expires_at: string}>(
                `SELECT uid, expires_at FROM ${tableName('sessions')} WHERE token = $1`,
                [sessionToken],
            );
            const sessionRow = sessionRes.rows[0];
            if (!sessionRow) {
                return undefined;
            }
            if (Number(sessionRow.expires_at) < Date.now()) {
                await db.query(`DELETE FROM ${tableName('sessions')} WHERE token = $1`, [sessionToken]);
                return undefined;
            }
            if (sessionRow.uid === '0') {
                return this.adminUser ?? undefined;
            }
            const userRes = await db.query<{uid: string; username: string; password_hash: string}>(
                `SELECT uid, username, password_hash FROM ${tableName('users')} WHERE uid = $1`,
                [sessionRow.uid],
            );
            const userRow = userRes.rows[0];
            if (!userRow) {
                return undefined;
            }
            return {
                uid: userRow.uid,
                username: userRow.username,
                passwordHash: userRow.password_hash,
                role: 'user',
            };
        }

        const session = this.sessions.get(sessionToken);
        if (!session) {
            return undefined;
        }
        if (session.expiresAt < Date.now()) {
            if (this.tokenByUid.get(session.uid) === sessionToken) {
                this.tokenByUid.delete(session.uid);
            }
            this.sessions.delete(sessionToken);
            return undefined;
        }
        if (session.uid === '0') {
            return this.adminUser ?? undefined;
        }
        return this.users.find(u => u.uid === session.uid);
    }
}

export const authService = new AuthService();
