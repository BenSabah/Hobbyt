import {Pool} from 'pg';

const VALID_SCHEMA_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/;

let pool: Pool | null = null;
let schemaReadyPromise: Promise<void> | null = null;

function shouldUseSsl(connectionString: string): boolean {
    if (connectionString.includes('sslmode=disable')) {
        return false;
    }
    return !connectionString.includes('localhost') && !connectionString.includes('127.0.0.1');
}

/**
 * Returns the validated PostgreSQL schema name from DB_SCHEMA (defaults to "hobbyt").
 */
export function getSchemaName(): string {
    const raw = process.env.DB_SCHEMA?.trim() || 'hobbyt';
    if (!VALID_SCHEMA_RE.test(raw)) {
        throw new Error(`Invalid DB_SCHEMA name: "${raw}"`);
    }
    return raw;
}

/**
 * Returns a safely quoted schema-qualified table identifier.
 */
export function tableName(table: 'users' | 'events' | 'sessions' | 'app_meta'): string {
    const schema = getSchemaName();
    return `"${schema}"."${table}"`;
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
 * Ensures the configured PostgreSQL schema and required tables exist once per pool lifecycle.
 */
export async function ensureSchema(targetPool: Pool): Promise<void> {
    if (!schemaReadyPromise) {
        schemaReadyPromise = (async () => {
            const schema = getSchemaName();
            const usersTable = tableName('users');
            const eventsTable = tableName('events');
            const sessionsTable = tableName('sessions');
            const metaTable = tableName('app_meta');

            await targetPool.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
            await targetPool.query(`
                CREATE TABLE IF NOT EXISTS ${usersTable} (
                    uid TEXT PRIMARY KEY,
                    username TEXT UNIQUE NOT NULL,
                    password_hash TEXT NOT NULL,
                    role TEXT NOT NULL DEFAULT 'user'
                );
                CREATE TABLE IF NOT EXISTS ${eventsTable} (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    time BIGINT NOT NULL,
                    location TEXT NOT NULL,
                    activity TEXT NOT NULL,
                    img TEXT NOT NULL,
                    owner_uid TEXT NOT NULL DEFAULT '0'
                );
                CREATE TABLE IF NOT EXISTS ${sessionsTable} (
                    token TEXT PRIMARY KEY,
                    username TEXT NOT NULL REFERENCES ${usersTable}(username) ON UPDATE CASCADE ON DELETE CASCADE,
                    expires_at BIGINT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS ${metaTable} (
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
