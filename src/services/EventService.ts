import {Event} from '../models/Event';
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
    },
    {
        name: 'Ninja turtles meeting, need 2 more turtles',
        time: 1498941000000,
        location: 'TA, Top st 23',
        activity: 'kicking bad guys',
        img: 'https://www.syfy.com/sites/syfy/files/styles/hero_image__large__computer__alt/public/batman_vs._tmnt_group.jpeg',
        id: '1',
    },
];

/**
 * Manages hobby events with validation and optional JSON file persistence.
 */
export class EventService {
    private readonly store: JsonStore<Event[]>;
    private events: Event[];

    constructor(persist: boolean = process.env.NODE_ENV !== 'test') {
        this.store = new JsonStore<Event[]>('events.json', persist);
        this.events = this.store.load([...DEFAULT_EVENTS]);
    }

    getAll(): Event[] {
        return this.events;
    }

    getById(id: string): Event | undefined {
        return this.events.find(e => e.id === id);
    }

    /**
     * Validates and creates a new event, returning null if any required field is invalid.
     */
    create(eventData: Record<string, unknown>): Event | null {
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
        };
        this.events.unshift(newEvent);
        this.store.save(this.events);
        return newEvent;
    }

    /**
     * Validates provided fields and updates an existing event.
     * Returns `'not_found'` when the id does not exist, or `'invalid'` on bad field values.
     */
    update(id: string, eventData: Record<string, unknown>): Event | 'not_found' | 'invalid' {
        const event = this.getById(id);
        if (!event) {
            return 'not_found';
        }

        const nextName = eventData.name !== undefined ? normalizeNonEmptyString(eventData.name) : event.name;
        const nextLocation = eventData.location !== undefined ? normalizeNonEmptyString(eventData.location) : event.location;
        const nextActivity = eventData.activity !== undefined ? normalizeNonEmptyString(eventData.activity) : event.activity;
        const nextImg = eventData.img !== undefined ? normalizeHttpUrl(eventData.img) : event.img;

        if (!nextName || !nextLocation || !nextActivity || !nextImg) {
            return 'invalid';
        }

        event.name = nextName;
        event.location = nextLocation;
        event.activity = nextActivity;
        event.img = nextImg;
        event.time = generateTimeStamp();
        this.store.save(this.events);
        return event;
    }

    delete(id: string): boolean {
        const index = this.events.findIndex(e => e.id === id);
        if (index !== -1) {
            this.events.splice(index, 1);
            this.store.save(this.events);
            return true;
        }
        return false;
    }
}

export const eventService = new EventService();
