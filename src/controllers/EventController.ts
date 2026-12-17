import {NextFunction, Request, Response} from 'express';
import {eventService} from '../services/EventService';
import {normalizeNonEmptyString} from '../utils/validation';

export class EventController {
    async getEventsPage(_req: Request, res: Response) {
        const events = await eventService.getAll();
        res.render('events', {events});
    }

    async getItems(_req: Request, res: Response) {
        res.send(await eventService.getAll());
    }

    async createItem(req: Request, res: Response) {
        const created = await eventService.create(req.body ?? {});
        if (!created) {
            res.status(400).json({error: 'Valid activity, name, location, and http(s) img URL are required'});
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
        if (await eventService.delete(id)) {
            res.sendStatus(200);
        } else {
            next();
        }
    }

    async updateItem(req: Request, res: Response, next: NextFunction) {
        const id = normalizeNonEmptyString(req.body?.id);
        if (!id) {
            res.status(400).json({error: 'Event id is required'});
            return;
        }
        const result = await eventService.update(id, req.body ?? {});
        if (result === 'not_found') {
            next();
        } else if (result === 'invalid') {
            res.status(400).json({error: 'Event fields must be valid non-empty strings and a valid http(s) img URL'});
        } else {
            res.status(200).send(`event ${id} was replaced`);
        }
    }
}

export const eventController = new EventController();
