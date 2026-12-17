import {NextFunction, Request, Response} from 'express';
import {User} from '../models/User';
import {eventService} from '../services/EventService';
import {normalizeNonEmptyString} from '../utils/validation';

function getCurrentUser(res: Response): User {
    return res.locals.user as User;
}

function handleOwnershipFailure(
    result: 'not_found' | 'forbidden',
    res: Response,
    next: NextFunction,
    forbiddenMessage: string,
): void {
    if (result === 'not_found') {
        next();
    } else {
        res.status(403).json({error: forbiddenMessage});
    }
}

export class EventController {
    async getEventsPage(_req: Request, res: Response) {
        const events = await eventService.getAll();
        const currentUser = getCurrentUser(res);
        res.render('events', {events, currentUser});
    }

    async getItems(_req: Request, res: Response) {
        res.send(await eventService.getAll());
    }

    async createItem(req: Request, res: Response) {
        const currentUser = getCurrentUser(res);
        const created = await eventService.create(req.body ?? {}, currentUser);
        if (!created) {
            res.status(400).json({error: 'Valid activity, name, location, date/time, and http(s) img URL are required'});
            return;
        }
        res.redirect('/events');
    }

    async getItem(req: Request, res: Response, next: NextFunction) {
        const id = normalizeNonEmptyString(req.params.id);
        if (!id) {
            res.status(400).json({error: 'Invalid event id'});
            return;
        }
        const event = await eventService.getById(id);
        if (event) {
            res.send(event);
        } else {
            next();
        }
    }

    async deleteItem(req: Request, res: Response, next: NextFunction) {
        const id = normalizeNonEmptyString(req.params.id);
        if (!id) {
            res.status(400).json({error: 'Invalid event id'});
            return;
        }
        const result = await eventService.delete(id, getCurrentUser(res));
        if (result === 'deleted') {
            res.sendStatus(200);
        } else {
            handleOwnershipFailure(result, res, next, 'You can only delete your own events');
        }
    }

    async updateItem(req: Request, res: Response, next: NextFunction) {
        const id = normalizeNonEmptyString(req.body?.id);
        if (!id) {
            res.status(400).json({error: 'Event id is required'});
            return;
        }
        const {name, location, activity, img, time} = req.body ?? {};
        const result = await eventService.update(id, {name, location, activity, img, time}, getCurrentUser(res));
        if (result === 'not_found' || result === 'forbidden') {
            handleOwnershipFailure(result, res, next, 'You can only edit your own events');
        } else if (result === 'invalid') {
            res.status(400).json({error: 'Event fields must be valid non-empty strings, valid date/time, and http(s) img URL'});
        } else {
            res.status(200).send(`event ${id} was replaced`);
        }
    }
}

export const eventController = new EventController();
