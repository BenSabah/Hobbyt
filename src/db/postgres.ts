import {Pool} from 'pg';

let pool: Pool | null = null;
let schemaReadyPromise: Promise<void> | null = null;

function shouldUseSsl(connectionString: string): boolean {
    if (connectionString.includes('sslmode=disable')) {
        return false;
    }
    return !connectionString.includes('localhost') && !connectionString.includes('127.0.0.1');
}

/**
 * Returns a shared PostgreSQL pool when DATABASE_URL is configured outside tests, or null otherwise.
 */
export function getPool(useDatabase: boolean = process.env.NODE_ENV !== 'test'): Pool | null {
    if (!useDatabase) {
        return null;
    }
    const connectionString = process.env.DATABASE_URL?.trim();
    if (!connectionString) {
        return null;
    }
    if (!pool) {
        pool = new Pool({
            connectionString,
            ssl: shouldUseSsl(connectionString) ? {rejectUnauthorized: false} : false,
        });
    }
    return pool;
}

/**
 * Ensures required PostgreSQL tables exist once per pool lifecycle.
 */
export async function ensureSchema(targetPool: Pool): Promise<void> {
    if (!schemaReadyPromise) {
        schemaReadyPromise = (async () => {
            await targetPool.query(`
                CREATE TABLE IF NOT EXISTS users (
                    uid TEXT PRIMARY KEY,
                    username TEXT UNIQUE NOT NULL,
                    password_hash TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS events (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    time BIGINT NOT NULL,
                    location TEXT NOT NULL,
                    activity TEXT NOT NULL,
                    img TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    token TEXT PRIMARY KEY,
                    username TEXT NOT NULL REFERENCES users(username) ON UPDATE CASCADE ON DELETE CASCADE,
                    expires_at BIGINT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS app_meta (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
            `);
        })().catch(err => {
            schemaReadyPromise = null;
            throw err;
        });
    }
    return schemaReadyPromise;
}

/**
 * Closes the shared PostgreSQL pool during graceful shutdown.
 */
export async function closePool(): Promise<void> {
    if (pool) {
        const activePool = pool;
        pool = null;
        schemaReadyPromise = null;
        await activePool.end();
    }
}
