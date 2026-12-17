import express, {NextFunction, Request, Response} from 'express';
import path from 'path';
import cookieParser from 'cookie-parser';
import {authController} from './controllers/AuthController';
import {eventController} from './controllers/EventController';
import {authMiddleware} from './middleware/authMiddleware';

const app = express();

// Trust reverse proxy (e.g. Render) so req.secure reflects HTTPS
app.set('trust proxy', 1);

// configure app
app.use('/public', express.static(path.join(__dirname, '../public')));
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '../views'));

app.use(express.urlencoded({extended: true}));
app.use(express.json());
app.use(cookieParser());

// --- PUBLIC ROUTES ---
app.post('/register', (req, res) => authController.register(req, res));
app.post('/login', (req, res) => authController.login(req, res));
app.post('/logout', (req, res) => authController.logout(req, res));

// --- AUTHENTICATION MIDDLEWARE ---
app.use(authMiddleware);

// --- PROTECTED ROUTES ---
app.get('/events', (req, res) => eventController.getEventsPage(req, res));
app.get('/items', (req, res) => eventController.getItems(req, res));
app.post('/item/', (req, res) => eventController.createItem(req, res));
app.get('/item/:id', (req, res, next) => eventController.getItem(req, res, next));
app.delete('/item/:id', (req, res, next) => eventController.deleteItem(req, res, next));
app.put('/item/', (req, res, next) => eventController.updateItem(req, res, next));

// catch 404
app.use((_req, res) => {
    res.status(404).send('Not Found');
});

// global error handler for async route/database errors
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled error:', err);
    res.status(500).json({error: 'Internal server error'});
});

export default app;
