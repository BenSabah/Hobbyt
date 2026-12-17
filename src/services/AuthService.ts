import {randomBytes, scryptSync, timingSafeEqual} from 'crypto';
import {Pool} from 'pg';
import {ensureSchema, getPool, tableName} from '../db/postgres';
import {User, UserRole} from '../models/User';
import {generateGuid} from '../utils/idGenerator';
import {JsonStore} from '../utils/jsonStore';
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

function normalizeRole(role: unknown, uid: string): UserRole {
    if (uid === '0' || role === 'admin') {
        return 'admin';
    }
    return 'user';
}

/**
 * Manages user accounts and sessions using PostgreSQL (when DATABASE_URL is set)
 * or local JSON/in-memory storage otherwise.
 */
export class AuthService {
    private readonly pool: Pool | null;
    private readonly store: JsonStore<User[]>;
    private readonly adminUsername: string;
    private readonly adminPassword: string;
    private users: User[];
    private sessions: Map<string, {username: string; expiresAt: number}> = new Map();
    private dbInitPromise: Promise<void> | null = null;

    constructor(
        adminUsername: string = process.env.ADMIN_USERNAME || 'admin',
        adminPassword: string = process.env.ADMIN_PASSWORD || '1234',
        persist: boolean = process.env.NODE_ENV !== 'test',
    ) {
        this.adminUsername = adminUsername;
        this.adminPassword = adminPassword;
        this.pool = getPool(persist);
        this.store = new JsonStore<User[]>('users.json', persist && !this.pool);

        const defaultAdmin: User = {
            uid: '0',
            username: adminUsername,
            passwordHash: hashPassword(adminPassword),
            role: 'admin',
        };

        if (this.pool) {
            this.users = [];
            return;
        }

        const loaded = this.store.load([defaultAdmin]).map(user => ({
            ...user,
            role: normalizeRole(user.role, user.uid),
        }));
        const adminIndex = loaded.findIndex(u => u.uid === '0');
        if (adminIndex === -1) {
            loaded.unshift(defaultAdmin);
        } else {
            loaded[adminIndex] = defaultAdmin;
        }
        this.users = loaded;
        this.store.save(this.users);
    }

    private async ensureDbReady(): Promise<Pool> {
        const activePool = this.pool!;
        if (!this.dbInitPromise) {
            this.dbInitPromise = (async () => {
                await ensureSchema(activePool);
                const adminHash = hashPassword(this.adminPassword);
                await activePool.query(
                    `INSERT INTO ${tableName('users')} (uid, username, password_hash, role)
                     VALUES ('0', $1, $2, 'admin')
                     ON CONFLICT (uid) DO UPDATE
                     SET username = EXCLUDED.username,
                         password_hash = EXCLUDED.password_hash,
                         role = 'admin'`,
                    [this.adminUsername, adminHash],
                );
            })().catch(err => {
                this.dbInitPromise = null;
                throw err;
            });
        }
        await this.dbInitPromise;
        return activePool;
    }

    /**
     * Registers a new standard user after validating credentials and uniqueness.
     */
    async register(username: unknown, password: unknown): Promise<RegisterResult> {
        const cleanUsername = normalizeNonEmptyString(username);
        const rawPassword = typeof password === 'string' && password.length > 0 ? password : null;
        if (!cleanUsername || !rawPassword) {
            return 'invalid';
        }

        const passwordHash = hashPassword(rawPassword);

        if (this.pool) {
            const db = await this.ensureDbReady();
            const result = await db.query(
                `INSERT INTO ${tableName('users')} (uid, username, password_hash, role)
                 VALUES ($1, $2, $3, 'user')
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
        this.store.save(this.users);
        return 'created';
    }

    /**
     * Authenticates credentials and returns a new session token, or null on failure.
     */
    async login(username: unknown, password: unknown): Promise<string | null> {
        const cleanUsername = normalizeNonEmptyString(username);
        if (!cleanUsername || typeof password !== 'string' || password.length === 0) {
            return null;
        }

        const sessionToken = generateGuid();
        const expiresAt = Date.now() + SESSION_TTL_MS;

        if (this.pool) {
            const db = await this.ensureDbReady();
            const result = await db.query<{username: string; password_hash: string}>(
                `SELECT username, password_hash FROM ${tableName('users')} WHERE username = $1`,
                [cleanUsername],
            );
            const row = result.rows[0];
            if (!row || !verifyPassword(password, row.password_hash)) {
                return null;
            }
            await db.query(
                `INSERT INTO ${tableName('sessions')} (token, username, expires_at) VALUES ($1, $2, $3)`,
                [sessionToken, row.username, expiresAt],
            );
            return sessionToken;
        }

        const user = this.users.find(u => u.username === cleanUsername);
        if (!user || !verifyPassword(password, user.passwordHash)) {
            return null;
        }
        this.sessions.set(sessionToken, {username: user.username, expiresAt});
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
            const result = await db.query<{
                uid: string;
                username: string;
                password_hash: string;
                role: string;
                expires_at: string;
            }>(
                `SELECT u.uid, u.username, u.password_hash, u.role, s.expires_at
                 FROM ${tableName('sessions')} s
                 JOIN ${tableName('users')} u ON u.username = s.username
                 WHERE s.token = $1`,
                [sessionToken],
            );
            const row = result.rows[0];
            if (!row) {
                return undefined;
            }
            if (Number(row.expires_at) < Date.now()) {
                await db.query(`DELETE FROM ${tableName('sessions')} WHERE token = $1`, [sessionToken]);
                return undefined;
            }
            return {
                uid: row.uid,
                username: row.username,
                passwordHash: row.password_hash,
                role: normalizeRole(row.role, row.uid),
            };
        }

        const session = this.sessions.get(sessionToken);
        if (!session) {
            return undefined;
        }
        if (session.expiresAt < Date.now()) {
            this.sessions.delete(sessionToken);
            return undefined;
        }
        return this.users.find(u => u.username === session.username);
    }
}

export const authService = new AuthService();
