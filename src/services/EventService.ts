import {Pool} from 'pg';
import {ensureSchema, getPool, tableName} from '../db/postgres';
import {Event} from '../models/Event';
import {User} from '../models/User';
import {normalizeEventTime, normalizeHttpUrl, normalizeNonEmptyString} from '../utils/validation';

const DEFAULT_EVENTS: Event[] = [
    {
        name: 'Basketball game, need 3 more players',
        time: '2017-06-21T19:00:00.000Z',
        location: 'Chicago, park',
        activity: 'basketball',
        img: 'https://s-media-cache-ak0.pinimg.com/originals/32/77/9d/32779d944a90b66478da7e58a359d4a8.jpg',
        id: '0',
        ownerUid: '0',
        ownerUsername: 'admin',
    },
    {
        name: 'Ninja turtles meeting, need 2 more turtles',
        time: '2017-07-01T20:10:00.000Z',
        location: 'TA, Top st 23',
        activity: 'kicking bad guys',
        img: 'https://www.syfy.com/sites/syfy/files/styles/hero_image__large__computer__alt/public/batman_vs._tmnt_group.jpeg',
        id: '1',
        ownerUid: '0',
        ownerUsername: 'admin',
    },
];

interface EventRow {
    id: number | string;
    name: string;
    time: Date | string | number;
    location: string;
    activity: string;
    img: string;
    owner_uid: string;
    owner_username: string | null;
}

function getAdminDisplayName(): string {
    return process.env.ADMIN_USERNAME?.trim() || 'admin';
}

function isNumericId(id: string): boolean {
    return /^\d+$/.test(id);
}

function mapEventRow(row: EventRow): Event {
    return {
        id: String(row.id),
        name: row.name,
        time: new Date(row.time).toISOString(),
        location: row.location,
        activity: row.activity,
        img: row.img,
        ownerUid: row.owner_uid,
        ownerUsername: row.owner_uid === '0' ? getAdminDisplayName() : (row.owner_username ?? 'unknown'),
    };
}

/**
 * Returns true when the user is an admin or owns the event.
 */
export function canModifyEvent(event: Event, user: User): boolean {
    return user.role === 'admin' || event.ownerUid === user.uid;
}

/**
 * Manages hobby events using PostgreSQL (when DATABASE_URL is set)
 * or in-memory storage otherwise.
 */
export class EventService {
    private readonly pool: Pool | null;
    private events: Event[];
    private nextId: number;
    private dbInitPromise: Promise<void> | null = null;

    constructor(persist: boolean = true) {
        this.pool = getPool(persist);
        this.events = this.pool ? [] : DEFAULT_EVENTS.map(ev => ({...ev}));
        this.nextId = this.events.length;
    }

    private async ensureDbReady(): Promise<Pool> {
        const activePool = this.pool!;
        if (!this.dbInitPromise) {
            this.dbInitPromise = (async () => {
                await ensureSchema(activePool);
                const eventsTable = tableName('events');
                for (const ev of DEFAULT_EVENTS) {
                    await activePool.query(
                        `INSERT INTO ${eventsTable} (id, name, time, location, activity, img, owner_uid)
                         VALUES ($1, $2, $3, $4, $5, $6, $7)
                         ON CONFLICT (id) DO NOTHING`,
                        [Number(ev.id), ev.name, ev.time, ev.location, ev.activity, ev.img, ev.ownerUid],
                    );
                }
                // Ensure identity sequence continues after the highest existing event id
                await activePool.query(
                    `SELECT setval(
                        pg_get_serial_sequence('${eventsTable}', 'id'),
                        COALESCE((SELECT MAX(id) FROM ${eventsTable}), -1) + 1,
                        false
                    )`,
                );
            })().catch(err => {
                this.dbInitPromise = null;
                throw err;
            });
        }
        await this.dbInitPromise;
        return activePool;
    }

    async getAll(): Promise<Event[]> {
        if (this.pool) {
            const db = await this.ensureDbReady();
            const result = await db.query<EventRow>(
                `SELECT e.id, e.name, e.time, e.location, e.activity, e.img, e.owner_uid,
                        u.username AS owner_username
                 FROM ${tableName('events')} e
                 LEFT JOIN ${tableName('users')} u ON u.uid = e.owner_uid
                 ORDER BY e.time DESC`,
            );
            return result.rows.map(mapEventRow);
        }
        return this.events;
    }

    async getById(id: string): Promise<Event | undefined> {
        if (!isNumericId(id)) {
            return undefined;
        }
        if (this.pool) {
            const db = await this.ensureDbReady();
            const result = await db.query<EventRow>(
                `SELECT e.id, e.name, e.time, e.location, e.activity, e.img, e.owner_uid,
                        u.username AS owner_username
                 FROM ${tableName('events')} e
                 LEFT JOIN ${tableName('users')} u ON u.uid = e.owner_uid
                 WHERE e.id = $1`,
                [Number(id)],
            );
            const row = result.rows[0];
            return row ? mapEventRow(row) : undefined;
        }
        return this.events.find(e => e.id === id);
    }

    /**
     * Validates and creates a new event owned by the given user with an auto-incrementing id.
     */
    async create(eventData: Record<string, unknown>, owner: User): Promise<Event | null> {
        const name = normalizeNonEmptyString(eventData.name);
        const location = normalizeNonEmptyString(eventData.location);
        const activity = normalizeNonEmptyString(eventData.activity);
        const img = normalizeHttpUrl(eventData.img);
        const time = normalizeEventTime(eventData.time);

        if (!name || !location || !activity || !img || !time) {
            return null;
        }

        if (this.pool) {
            const db = await this.ensureDbReady();
            const result = await db.query<{id: number}>(
                `INSERT INTO ${tableName('events')} (name, time, location, activity, img, owner_uid)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 RETURNING id`,
                [name, time, location, activity, img, owner.uid],
            );
            return {
                id: String(result.rows[0]!.id),
                name,
                location,
                activity,
                img,
                time,
                ownerUid: owner.uid,
                ownerUsername: owner.username,
            };
        }

        const newEvent: Event = {
            id: String(this.nextId++),
            name,
            location,
            activity,
            img,
            time,
            ownerUid: owner.uid,
            ownerUsername: owner.username,
        };
        this.events.unshift(newEvent);
        return newEvent;
    }

    /**
     * Fetches an event by id and verifies that the actor owns it (or is admin).
     */
    async authorizeModify(id: string, actor: User): Promise<Event | 'not_found' | 'forbidden'> {
        const event = await this.getById(id);
        if (!event) {
            return 'not_found';
        }
        if (!canModifyEvent(event, actor)) {
            return 'forbidden';
        }
        return event;
    }

    /**
     * Validates provided fields and updates an existing event when authorized.
     */
    async update(
        id: string,
        eventData: Record<string, unknown>,
        actor: User,
    ): Promise<Event | 'not_found' | 'forbidden' | 'invalid'> {
        const authorized = await this.authorizeModify(id, actor);
        if (authorized === 'not_found' || authorized === 'forbidden') {
            return authorized;
        }
        const event = authorized;

        const nextName = eventData.name !== undefined ? normalizeNonEmptyString(eventData.name) : event.name;
        const nextLocation = eventData.location !== undefined ? normalizeNonEmptyString(eventData.location) : event.location;
        const nextActivity = eventData.activity !== undefined ? normalizeNonEmptyString(eventData.activity) : event.activity;
        const nextImg = eventData.img !== undefined ? normalizeHttpUrl(eventData.img) : event.img;
        const nextTime = eventData.time !== undefined ? normalizeEventTime(eventData.time) : event.time;

        if (!nextName || !nextLocation || !nextActivity || !nextImg || !nextTime) {
            return 'invalid';
        }

        if (this.pool) {
            const db = await this.ensureDbReady();
            await db.query(
                `UPDATE ${tableName('events')}
                 SET name = $2, location = $3, activity = $4, img = $5, time = $6
                 WHERE id = $1`,
                [Number(id), nextName, nextLocation, nextActivity, nextImg, nextTime],
            );
            return {
                ...event,
                name: nextName,
                location: nextLocation,
                activity: nextActivity,
                img: nextImg,
                time: nextTime,
            };
        }

        event.name = nextName;
        event.location = nextLocation;
        event.activity = nextActivity;
        event.img = nextImg;
        event.time = nextTime;
        return event;
    }

    async delete(id: string, actor: User): Promise<'deleted' | 'not_found' | 'forbidden'> {
        const authorized = await this.authorizeModify(id, actor);
        if (authorized === 'not_found' || authorized === 'forbidden') {
            return authorized;
        }

        if (this.pool) {
            const db = await this.ensureDbReady();
            await db.query(`DELETE FROM ${tableName('events')} WHERE id = $1`, [Number(id)]);
            return 'deleted';
        }

        const index = this.events.findIndex(e => e.id === id);
        if (index !== -1) {
            this.events.splice(index, 1);
        }
        return 'deleted';
    }
}

export const eventService = new EventService();
