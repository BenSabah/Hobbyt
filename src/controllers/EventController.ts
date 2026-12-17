import {NextFunction, Request, Response} from 'express';
import {eventService} from '../services/EventService';
import {normalizeNonEmptyString} from '../utils/validation';

export class EventController {
    getEventsPage(_req: Request, res: Response) {
        const events = eventService.getAll();
        res.render('events', {events});
    }

    getItems(_req: Request, res: Response) {
        res.send(eventService.getAll());
    }

    createItem(req: Request, res: Response) {
        const created = eventService.create(req.body ?? {});
        if (!created) {
            res.status(400).json({error: 'Valid activity, name, location, and http(s) img URL are required'});
            return;
        }
        res.redirect('/events');
    }

    getItem(req: Request, res: Response, next: NextFunction) {
        const id = normalizeNonEmptyString(req.params.id);
        if (!id) {
            res.status(400).json({error: 'Invalid event id'});
            return;
        }
        const event = eventService.getById(id);
        if (event) {
            res.send(event);
        } else {
            next();
        }
    }

    deleteItem(req: Request, res: Response, next: NextFunction) {
        const id = normalizeNonEmptyString(req.params.id);
        if (!id) {
            res.status(400).json({error: 'Invalid event id'});
            return;
        }
        if (eventService.delete(id)) {
            res.sendStatus(200);
        } else {
            next();
        }
    }

    updateItem(req: Request, res: Response, next: NextFunction) {
        const id = normalizeNonEmptyString(req.body?.id);
        if (!id) {
            res.status(400).json({error: 'Event id is required'});
            return;
        }
        const result = eventService.update(id, req.body ?? {});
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
