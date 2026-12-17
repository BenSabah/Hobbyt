import {Pool} from 'pg';
import {ensureSchema, getPool, tableName} from '../db/postgres';
import {Event} from '../models/Event';
import {User} from '../models/User';
import {generateGuid} from '../utils/idGenerator';
import {JsonStore} from '../utils/jsonStore';
import {generateTimeStamp} from '../utils/timeUtils';
import {normalizeHttpUrl, normalizeNonEmptyString} from '../utils/validation';

const DEFAULT_EVENTS: Event[] = [
    {
        name: 'Basketball game, need 3 more players',
        time: 1498071600000,
        location: 'Chicago, park',
        activity: 'basketball',
        img: 'https://s-media-cache-ak0.pinimg.com/originals/32/77/9d/32779d944a90b66478da7e58a359d4a8.jpg',
        id: '0',
        ownerUid: '0',
        ownerUsername: 'admin',
    },
    {
        name: 'Ninja turtles meeting, need 2 more turtles',
        time: 1498941000000,
        location: 'TA, Top st 23',
        activity: 'kicking bad guys',
        img: 'https://www.syfy.com/sites/syfy/files/styles/hero_image__large__computer__alt/public/batman_vs._tmnt_group.jpeg',
        id: '1',
        ownerUid: '0',
        ownerUsername: 'admin',
    },
];

interface EventRow {
    id: string;
    name: string;
    time: string | number;
    location: string;
    activity: string;
    img: string;
    owner_uid: string;
    owner_username: string | null;
}

function mapEventRow(row: EventRow): Event {
    return {
        id: row.id,
        name: row.name,
        time: Number(row.time),
        location: row.location,
        activity: row.activity,
        img: row.img,
        ownerUid: row.owner_uid,
        ownerUsername: row.owner_username ?? 'admin',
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
 * or local JSON/in-memory storage otherwise.
 */
export class EventService {
    private readonly pool: Pool | null;
    private readonly store: JsonStore<Event[]>;
    private events: Event[];
    private dbInitPromise: Promise<void> | null = null;

    constructor(persist: boolean = process.env.NODE_ENV !== 'test') {
        this.pool = getPool(persist);
        this.store = new JsonStore<Event[]>('events.json', persist && !this.pool);
        this.events = this.pool
            ? []
            : this.store.load([...DEFAULT_EVENTS]).map(ev => ({
                  ...ev,
                  ownerUid: ev.ownerUid ?? '0',
                  ownerUsername: ev.ownerUsername ?? 'admin',
              }));
    }

    private async ensureDbReady(): Promise<Pool> {
        const activePool = this.pool!;
        if (!this.dbInitPromise) {
            this.dbInitPromise = (async () => {
                await ensureSchema(activePool);
                const meta = await activePool.query(
                    `SELECT value FROM ${tableName('app_meta')} WHERE key = 'events_seeded'`,
                );
                if ((meta.rowCount ?? 0) === 0) {
                    for (const ev of DEFAULT_EVENTS) {
                        await activePool.query(
                            `INSERT INTO ${tableName('events')} (id, name, time, location, activity, img, owner_uid)
                             VALUES ($1, $2, $3, $4, $5, $6, $7)
                             ON CONFLICT (id) DO NOTHING`,
                            [ev.id, ev.name, ev.time, ev.location, ev.activity, ev.img, ev.ownerUid],
                        );
                    }
                    await activePool.query(
                        `INSERT INTO ${tableName('app_meta')} (key, value) VALUES ('events_seeded', '1') ON CONFLICT (key) DO NOTHING`,
                    );
                }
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
        if (this.pool) {
            const db = await this.ensureDbReady();
            const result = await db.query<EventRow>(
                `SELECT e.id, e.name, e.time, e.location, e.activity, e.img, e.owner_uid,
                        u.username AS owner_username
                 FROM ${tableName('events')} e
                 LEFT JOIN ${tableName('users')} u ON u.uid = e.owner_uid
                 WHERE e.id = $1`,
                [id],
            );
            const row = result.rows[0];
            return row ? mapEventRow(row) : undefined;
        }
        return this.events.find(e => e.id === id);
    }

    /**
     * Validates and creates a new event owned by the given user.
     */
    async create(eventData: Record<string, unknown>, owner: User): Promise<Event | null> {
        const name = normalizeNonEmptyString(eventData.name);
        const location = normalizeNonEmptyString(eventData.location);
        const activity = normalizeNonEmptyString(eventData.activity);
        const img = normalizeHttpUrl(eventData.img);

        if (!name || !location || !activity || !img) {
            return null;
        }

        const newEvent: Event = {
            id: generateGuid(),
            name,
            location,
            activity,
            img,
            time: generateTimeStamp(),
            ownerUid: owner.uid,
            ownerUsername: owner.username,
        };

        if (this.pool) {
            const db = await this.ensureDbReady();
            await db.query(
                `INSERT INTO ${tableName('events')} (id, name, time, location, activity, img, owner_uid)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [
                    newEvent.id,
                    newEvent.name,
                    newEvent.time,
                    newEvent.location,
                    newEvent.activity,
                    newEvent.img,
                    newEvent.ownerUid,
                ],
            );
            return newEvent;
        }

        this.events.unshift(newEvent);
        this.store.save(this.events);
        return newEvent;
    }

    /**
     * Validates provided fields and updates an existing event when authorized.
     */
    async update(
        id: string,
        eventData: Record<string, unknown>,
        actor: User,
    ): Promise<Event | 'not_found' | 'forbidden' | 'invalid'> {
        const event = await this.getById(id);
        if (!event) {
            return 'not_found';
        }
        if (!canModifyEvent(event, actor)) {
            return 'forbidden';
        }

        const nextName = eventData.name !== undefined ? normalizeNonEmptyString(eventData.name) : event.name;
        const nextLocation = eventData.location !== undefined ? normalizeNonEmptyString(eventData.location) : event.location;
        const nextActivity = eventData.activity !== undefined ? normalizeNonEmptyString(eventData.activity) : event.activity;
        const nextImg = eventData.img !== undefined ? normalizeHttpUrl(eventData.img) : event.img;

        if (!nextName || !nextLocation || !nextActivity || !nextImg) {
            return 'invalid';
        }

        const updatedTime = generateTimeStamp();

        if (this.pool) {
            const db = await this.ensureDbReady();
            await db.query(
                `UPDATE ${tableName('events')}
                 SET name = $2, location = $3, activity = $4, img = $5, time = $6
                 WHERE id = $1`,
                [id, nextName, nextLocation, nextActivity, nextImg, updatedTime],
            );
            return {
                ...event,
                name: nextName,
                location: nextLocation,
                activity: nextActivity,
                img: nextImg,
                time: updatedTime,
            };
        }

        event.name = nextName;
        event.location = nextLocation;
        event.activity = nextActivity;
        event.img = nextImg;
        event.time = updatedTime;
        this.store.save(this.events);
        return event;
    }

    async delete(id: string, actor: User): Promise<'deleted' | 'not_found' | 'forbidden'> {
        const event = await this.getById(id);
        if (!event) {
            return 'not_found';
        }
        if (!canModifyEvent(event, actor)) {
            return 'forbidden';
        }

        if (this.pool) {
            const db = await this.ensureDbReady();
            await db.query(`DELETE FROM ${tableName('events')} WHERE id = $1`, [id]);
            return 'deleted';
        }

        const index = this.events.findIndex(e => e.id === id);
        if (index !== -1) {
            this.events.splice(index, 1);
            this.store.save(this.events);
        }
        return 'deleted';
    }
}

export const eventService = new EventService();
