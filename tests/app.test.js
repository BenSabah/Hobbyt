const request = require('supertest');
const app = require('../src/app').default;
const {AuthService} = require('../src/services/AuthService');
const {getSchemaName, tableName} = require('../src/db/postgres');

describe('Authentication API', () => {
    it('should register a new user', async () => {
        const response = await request(app)
            .post('/register')
            .send({username: 'testuser', password: 'password123'});
        expect(response.status).toBe(201);
    });

    it('should reject empty registration credentials', async () => {
        const response = await request(app)
            .post('/register')
            .send({username: '   ', password: ''});
        expect(response.status).toBe(400);
    });

    it('should not register an existing user', async () => {
        const response = await request(app)
            .post('/register')
            .send({username: 'admin', password: '1234'});
        expect(response.status).toBe(409);
    });

    it('should login a valid user with HttpOnly cookie', async () => {
        const response = await request(app)
            .post('/login')
            .send({username: 'admin', password: '1234'});
        expect(response.status).toBe(200);
        expect(response.headers['set-cookie']).toBeDefined();
        expect(response.headers['set-cookie'][0]).toContain('HttpOnly');
    });

    it('should not login with invalid credentials', async () => {
        const response = await request(app)
            .post('/login')
            .send({username: 'admin', password: 'wrongpass'});
        expect(response.status).toBe(401);
    });

    it('should invalidate session on logout', async () => {
        const loginRes = await request(app)
            .post('/login')
            .send({username: 'admin', password: '1234'});
        const cookie = loginRes.headers['set-cookie'];

        const logoutRes = await request(app)
            .post('/logout')
            .set('Cookie', cookie);
        expect(logoutRes.status).toBe(200);

        const itemsRes = await request(app)
            .get('/items')
            .set('Cookie', cookie);
        expect(itemsRes.status).toBe(401);
    });
});

describe('Events API', () => {
    let cookie;

    beforeAll(async () => {
        const loginResponse = await request(app)
            .post('/login')
            .send({username: 'admin', password: '1234'});
        cookie = loginResponse.headers['set-cookie'];
    });

    it('should get all events (items)', async () => {
        const response = await request(app)
            .get('/items')
            .set('Cookie', cookie);
        expect(response.status).toBe(200);
        expect(Array.isArray(response.body)).toBe(true);
        expect(response.body.length).toBeGreaterThan(0);
    });

    it('should create a new event', async () => {
        const newEvent = {
            name: 'Test Event',
            location: 'Test Location',
            activity: 'Test Activity',
            img: 'http://test.com/image.jpg',
        };
        const response = await request(app)
            .post('/item/')
            .set('Cookie', cookie)
            .send(newEvent);

        expect(response.status).toBe(302);
        expect(response.headers.location).toBe('/events');

        const itemsResponse = await request(app)
            .get('/items')
            .set('Cookie', cookie);
        expect(itemsResponse.body[0].name).toBe('Test Event');
    });

    it('should reject creating an event with an invalid image URL', async () => {
        const response = await request(app)
            .post('/item/')
            .set('Cookie', cookie)
            .send({
                name: 'Bad Event',
                location: 'Somewhere',
                activity: 'Testing',
                img: 'javascript:alert(1)',
            });
        expect(response.status).toBe(400);
    });

    it('should get a single event by id', async () => {
        const itemsResponse = await request(app)
            .get('/items')
            .set('Cookie', cookie);
        const eventId = itemsResponse.body[0].id;

        const response = await request(app)
            .get(`/item/${eventId}`)
            .set('Cookie', cookie);

        expect(response.status).toBe(200);
        expect(response.body.id).toBe(eventId);
    });

    it('should update an event', async () => {
        const itemsResponse = await request(app)
            .get('/items')
            .set('Cookie', cookie);
        const event = itemsResponse.body[0];

        const updatedEvent = {
            ...event,
            name: 'Updated Name',
        };

        const response = await request(app)
            .put('/item/')
            .set('Cookie', cookie)
            .send(updatedEvent);

        expect(response.status).toBe(200);
        expect(response.text).toContain(`event ${event.id} was replaced`);

        const getResponse = await request(app)
            .get(`/item/${event.id}`)
            .set('Cookie', cookie);
        expect(getResponse.body.name).toBe('Updated Name');
    });

    it('should reject updating an event with invalid fields', async () => {
        const itemsResponse = await request(app)
            .get('/items')
            .set('Cookie', cookie);
        const event = itemsResponse.body[0];

        const response = await request(app)
            .put('/item/')
            .set('Cookie', cookie)
            .send({id: event.id, name: '   ', img: 'javascript:alert(1)'});

        expect(response.status).toBe(400);
    });

    it('should delete an event', async () => {
        const itemsResponse = await request(app)
            .get('/items')
            .set('Cookie', cookie);
        const eventId = itemsResponse.body[0].id;

        const response = await request(app)
            .delete(`/item/${eventId}`)
            .set('Cookie', cookie);

        expect(response.status).toBe(200);

        const getResponse = await request(app)
            .get(`/item/${eventId}`)
            .set('Cookie', cookie);
        expect(getResponse.status).toBe(404);
    });
});

describe('Public Routes and Middleware', () => {
    it('should return 401 JSON for unauthenticated API routes', async () => {
        const response = await request(app).get('/items');
        expect(response.status).toBe(401);
        expect(response.body.error).toBe('Authentication required');
    });

    it('should render login page on /events if not authenticated', async () => {
        const response = await request(app).get('/events');
        expect(response.status).toBe(200);
        expect(response.text).toContain('<title>Hobbyt - Login</title>');
    });

    it('should render login page on root if not authenticated', async () => {
        const response = await request(app).get('/');
        expect(response.status).toBe(200);
        expect(response.text).toContain('<title>Hobbyt - Login</title>');
    });

    it('should redirect to /events on root if authenticated', async () => {
        const loginResponse = await request(app)
            .post('/login')
            .send({username: 'admin', password: '1234'});
        const cookie = loginResponse.headers['set-cookie'];

        const response = await request(app)
            .get('/')
            .set('Cookie', cookie);
        expect(response.status).toBe(302);
        expect(response.headers.location).toBe('/events');
    });
});

describe('AuthService Environment Configuration', () => {
    const prevUser = process.env.ADMIN_USERNAME;
    const prevPass = process.env.ADMIN_PASSWORD;

    afterEach(() => {
        if (prevUser === undefined) delete process.env.ADMIN_USERNAME;
        else process.env.ADMIN_USERNAME = prevUser;
        if (prevPass === undefined) delete process.env.ADMIN_PASSWORD;
        else process.env.ADMIN_PASSWORD = prevPass;
    });

    it('should seed admin credentials from environment variables when set', async () => {
        process.env.ADMIN_USERNAME = 'customAdmin';
        process.env.ADMIN_PASSWORD = 'superSecretPassword';
        const customAuth = new AuthService();

        expect(await customAuth.login('admin', '1234')).toBeNull();
        expect(await customAuth.login('customAdmin', 'superSecretPassword')).not.toBeNull();
    });
});

describe('PostgreSQL Schema Configuration', () => {
    const prevSchema = process.env.DB_SCHEMA;

    afterEach(() => {
        if (prevSchema === undefined) delete process.env.DB_SCHEMA;
        else process.env.DB_SCHEMA = prevSchema;
    });

    it('should default schema to hobbyt', () => {
        delete process.env.DB_SCHEMA;
        expect(getSchemaName()).toBe('hobbyt');
        expect(tableName('events')).toBe('"hobbyt"."events"');
    });

    it('should accept valid custom DB_SCHEMA values', () => {
        process.env.DB_SCHEMA = 'hobbyt_prod_2';
        expect(getSchemaName()).toBe('hobbyt_prod_2');
        expect(tableName('users')).toBe('"hobbyt_prod_2"."users"');
    });

    it('should reject unsafe DB_SCHEMA values', () => {
        process.env.DB_SCHEMA = 'hobbyt; DROP TABLE users;';
        expect(() => getSchemaName()).toThrow(/Invalid DB_SCHEMA/);
    });
});
