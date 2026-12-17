delete process.env.DATABASE_URL;
process.env.ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '1234';

const request = require('supertest');
const app = require('../src/app').default;
const {AuthService} = require('../src/services/AuthService');
const {eventService} = require('../src/services/EventService');
const {getSchemaName, tableName} = require('../src/db/postgres');
const {normalizeEventTime, normalizeHttpUrl, normalizeNonEmptyString} = require('../src/utils/validation');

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

    it('should not register an existing user (admin or regular user)', async () => {
        const adminDup = await request(app)
            .post('/register')
            .send({username: 'admin', password: '1234'});
        expect(adminDup.status).toBe(409);

        const userDup = await request(app)
            .post('/register')
            .send({username: 'testuser', password: 'password123'});
        expect(userDup.status).toBe(409);
    });

    it('should login a valid user with HttpOnly cookie', async () => {
        const response = await request(app)
            .post('/login')
            .send({username: 'admin', password: '1234'});
        expect(response.status).toBe(200);
        expect(response.headers['set-cookie']).toBeDefined();
        expect(response.headers['set-cookie'][0]).toContain('HttpOnly');
    });

    it('should not login with invalid or empty credentials', async () => {
        const wrongPass = await request(app)
            .post('/login')
            .send({username: 'admin', password: 'wrongpass'});
        expect(wrongPass.status).toBe(401);

        const emptyCreds = await request(app)
            .post('/login')
            .send({username: '   ', password: ''});
        expect(emptyCreds.status).toBe(401);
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

    it('should keep only the latest session per user', async () => {
        const firstAdminLogin = await request(app)
            .post('/login')
            .send({username: 'admin', password: '1234'});
        const firstAdminCookie = firstAdminLogin.headers['set-cookie'];

        const secondAdminLogin = await request(app)
            .post('/login')
            .send({username: 'admin', password: '1234'});
        const secondAdminCookie = secondAdminLogin.headers['set-cookie'];

        expect((await request(app).get('/items').set('Cookie', firstAdminCookie)).status).toBe(401);
        expect((await request(app).get('/items').set('Cookie', secondAdminCookie)).status).toBe(200);

        const firstUserLogin = await request(app)
            .post('/login')
            .send({username: 'testuser', password: 'password123'});
        const firstUserCookie = firstUserLogin.headers['set-cookie'];

        const secondUserLogin = await request(app)
            .post('/login')
            .send({username: 'testuser', password: 'password123'});
        const secondUserCookie = secondUserLogin.headers['set-cookie'];

        expect((await request(app).get('/items').set('Cookie', firstUserCookie)).status).toBe(401);
        expect((await request(app).get('/items').set('Cookie', secondUserCookie)).status).toBe(200);
    });

    it('should expire admin and regular user sessions after TTL', async () => {
        const auth = new AuthService('admin', '1234', false);
        await auth.register('expuser', 'pass');

        const baseNow = 1700000000000;
        const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(baseNow);
        try {
            const adminToken = await auth.login('admin', '1234');
            const userToken = await auth.login('expuser', 'pass');
            expect(await auth.isAuthenticated(adminToken)).toBeDefined();
            expect(await auth.isAuthenticated(userToken)).toBeDefined();

            nowSpy.mockReturnValue(baseNow + 3.6e+6 + 1);
            expect(await auth.isAuthenticated(adminToken)).toBeUndefined();
            expect(await auth.isAuthenticated(userToken)).toBeUndefined();
        } finally {
            nowSpy.mockRestore();
        }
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

    it('should create a new event with UTC ISO 8601 Z time', async () => {
        const newEvent = {
            name: 'Test Event',
            location: 'Test Location',
            activity: 'Test Activity',
            time: '2026-12-20T17:30:00.000Z',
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
        expect(itemsResponse.body[0].id).toBe('2');
        expect(itemsResponse.body[0].name).toBe('Test Event');
        expect(itemsResponse.body[0].time).toBe('2026-12-20T17:30:00.000Z');
    });

    it('should reject creating an event with non-Z time, missing time, or invalid image URL', async () => {
        const badImgRes = await request(app)
            .post('/item/')
            .set('Cookie', cookie)
            .send({
                name: 'Bad Event',
                location: 'Somewhere',
                activity: 'Testing',
                time: '2026-12-20T17:30:00.000Z',
                img: 'javascript:alert(1)',
            });
        expect(badImgRes.status).toBe(400);

        const offsetTimeRes = await request(app)
            .post('/item/')
            .set('Cookie', cookie)
            .send({
                name: 'Offset Time Event',
                location: 'Somewhere',
                activity: 'Testing',
                time: '2026-12-20T19:30:00+02:00',
                img: 'https://example.com/img.jpg',
            });
        expect(offsetTimeRes.status).toBe(400);

        const localNoZRes = await request(app)
            .post('/item/')
            .set('Cookie', cookie)
            .send({
                name: 'No Z Time Event',
                location: 'Somewhere',
                activity: 'Testing',
                time: '2026-12-20T19:30',
                img: 'https://example.com/img.jpg',
            });
        expect(localNoZRes.status).toBe(400);

        const epochTimeRes = await request(app)
            .post('/item/')
            .set('Cookie', cookie)
            .send({
                name: 'Epoch Time Event',
                location: 'Somewhere',
                activity: 'Testing',
                time: 1798000000000,
                img: 'https://example.com/img.jpg',
            });
        expect(epochTimeRes.status).toBe(400);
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

        const nonNumericRes = await request(app)
            .get('/item/not-a-number')
            .set('Cookie', cookie);
        expect(nonNumericRes.status).toBe(404);
    });

    it('should update an event', async () => {
        const itemsResponse = await request(app)
            .get('/items')
            .set('Cookie', cookie);
        const event = itemsResponse.body[0];

        const updatedEvent = {
            ...event,
            name: 'Updated Name',
            time: '2026-12-25T20:00:00.000Z',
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
        expect(getResponse.body.time).toBe('2026-12-25T20:00:00.000Z');
    });

    it('should reject updating an event with invalid, missing, or non-Z fields', async () => {
        const itemsResponse = await request(app)
            .get('/items')
            .set('Cookie', cookie);
        const event = itemsResponse.body[0];

        const badNameAndImg = await request(app)
            .put('/item/')
            .set('Cookie', cookie)
            .send({id: event.id, name: '   ', img: 'javascript:alert(1)'});
        expect(badNameAndImg.status).toBe(400);

        const nonZTime = await request(app)
            .put('/item/')
            .set('Cookie', cookie)
            .send({id: event.id, time: '2026-12-25T20:00:00+02:00'});
        expect(nonZTime.status).toBe(400);

        const missingId = await request(app)
            .put('/item/')
            .set('Cookie', cookie)
            .send({name: 'No ID'});
        expect(missingId.status).toBe(400);

        const notFoundPut = await request(app)
            .put('/item/')
            .set('Cookie', cookie)
            .send({id: '99999', name: 'Missing Event'});
        expect(notFoundPut.status).toBe(404);
    });

    it('should delete an event and return 404 for non-existent deletes', async () => {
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

        const deleteMissing = await request(app)
            .delete('/item/99999')
            .set('Cookie', cookie);
        expect(deleteMissing.status).toBe(404);
    });
});

describe('Public Routes, Middleware, and Error Handling', () => {
    it('should return 401 JSON for unauthenticated API routes', async () => {
        expect((await request(app).get('/items')).status).toBe(401);
        expect((await request(app).post('/item/').send({})).status).toBe(401);
        expect((await request(app).put('/item/').send({})).status).toBe(401);
        expect((await request(app).delete('/item/0')).status).toBe(401);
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

    it('should redirect to /events on root and return 404 on unknown routes if authenticated', async () => {
        const loginResponse = await request(app)
            .post('/login')
            .send({username: 'admin', password: '1234'});
        const cookie = loginResponse.headers['set-cookie'];

        const rootRes = await request(app)
            .get('/')
            .set('Cookie', cookie);
        expect(rootRes.status).toBe(302);
        expect(rootRes.headers.location).toBe('/events');

        const notFoundRes = await request(app)
            .get('/unknown-route')
            .set('Cookie', cookie);
        expect(notFoundRes.status).toBe(404);
    });

    it('should return 500 JSON from global error handler when a route throws', async () => {
        const loginResponse = await request(app)
            .post('/login')
            .send({username: 'admin', password: '1234'});
        const cookie = loginResponse.headers['set-cookie'];

        const spy = jest.spyOn(eventService, 'getAll').mockRejectedValueOnce(new Error('DB down'));
        const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const response = await request(app)
                .get('/items')
                .set('Cookie', cookie);
            expect(response.status).toBe(500);
            expect(response.body.error).toBe('Internal server error');
        } finally {
            spy.mockRestore();
            errSpy.mockRestore();
        }
    });
});

describe('Validation Helpers', () => {
    it('should validate non-empty strings', () => {
        expect(normalizeNonEmptyString('  hello  ')).toBe('hello');
        expect(normalizeNonEmptyString('   ')).toBeNull();
        expect(normalizeNonEmptyString(123)).toBeNull();
    });

    it('should validate http and https URLs only', () => {
        expect(normalizeHttpUrl('https://example.com/pic.png')).toBe('https://example.com/pic.png');
        expect(normalizeHttpUrl('http://example.com/pic.png')).toBe('http://example.com/pic.png');
        expect(normalizeHttpUrl('ftp://example.com/pic.png')).toBeNull();
        expect(normalizeHttpUrl('not-a-url')).toBeNull();
        expect(normalizeHttpUrl('data:text/html,hi')).toBeNull();
    });

    it('should enforce strict UTC ISO 8601 Z timestamps and reject rollover dates', () => {
        expect(normalizeEventTime('2026-12-20T17:30Z')).toBe('2026-12-20T17:30:00.000Z');
        expect(normalizeEventTime('2026-12-20T17:30:45Z')).toBe('2026-12-20T17:30:45.000Z');
        expect(normalizeEventTime('2026-02-31T12:00:00.000Z')).toBeNull();
        expect(normalizeEventTime('2026-04-31T12:00:00Z')).toBeNull();
        expect(normalizeEventTime('2026-12-20T17:30:00+02:00')).toBeNull();
        expect(normalizeEventTime(1798000000000)).toBeNull();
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

    it('should not seed a default admin account when env vars are missing', async () => {
        delete process.env.ADMIN_USERNAME;
        delete process.env.ADMIN_PASSWORD;
        const emptyAuth = new AuthService();

        expect(await emptyAuth.login('admin', '1234')).toBeNull();
    });

    it('should prevent regular registration from claiming the in-memory admin username', async () => {
        process.env.ADMIN_USERNAME = 'rootAdmin';
        process.env.ADMIN_PASSWORD = 'rootPassword';
        const auth = new AuthService();

        expect(await auth.register('rootAdmin', 'anything')).toBe('duplicate');
        expect(await auth.register('regularUser', 'userpass')).toBe('created');
        const token = await auth.login('rootAdmin', 'rootPassword');
        expect(token).not.toBeNull();
        expect((await auth.isAuthenticated(token)).role).toBe('admin');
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

describe('Event Ownership and Admin Permissions', () => {
    let userCookie;
    let otherCookie;
    let adminCookie;
    let userEventId;

    beforeAll(async () => {
        await request(app).post('/register').send({username: 'alice', password: 'alicepass'});
        await request(app).post('/register').send({username: 'bob', password: 'bobpass'});

        const aliceLogin = await request(app).post('/login').send({username: 'alice', password: 'alicepass'});
        userCookie = aliceLogin.headers['set-cookie'];

        const bobLogin = await request(app).post('/login').send({username: 'bob', password: 'bobpass'});
        otherCookie = bobLogin.headers['set-cookie'];

        const adminLogin = await request(app).post('/login').send({username: 'admin', password: '1234'});
        adminCookie = adminLogin.headers['set-cookie'];
    });

    it('should allow a regular user to create and edit their own event', async () => {
        const createRes = await request(app)
            .post('/item/')
            .set('Cookie', userCookie)
            .send({
                name: 'Alice Meetup',
                location: 'Tel Aviv',
                activity: 'Board Games',
                time: '2026-12-22T18:00:00.000Z',
                img: 'https://example.com/alice.jpg',
            });
        expect(createRes.status).toBe(302);

        const itemsRes = await request(app).get('/items').set('Cookie', userCookie);
        const aliceEvent = itemsRes.body.find(e => e.name === 'Alice Meetup');
        expect(aliceEvent).toBeDefined();
        expect(aliceEvent.ownerUsername).toBe('alice');
        userEventId = aliceEvent.id;

        const updateRes = await request(app)
            .put('/item/')
            .set('Cookie', userCookie)
            .send({id: userEventId, name: 'Alice Updated Meetup'});
        expect(updateRes.status).toBe(200);
    });

    it('should forbid a regular user from editing or deleting another user event', async () => {
        const editRes = await request(app)
            .put('/item/')
            .set('Cookie', otherCookie)
            .send({id: userEventId, name: 'Hijacked'});
        expect(editRes.status).toBe(403);

        const deleteRes = await request(app)
            .delete(`/item/${userEventId}`)
            .set('Cookie', otherCookie);
        expect(deleteRes.status).toBe(403);

        const adminEventDeleteRes = await request(app)
            .delete('/item/0')
            .set('Cookie', otherCookie);
        expect(adminEventDeleteRes.status).toBe(403);
    });

    it('should render edit/delete controls only for owned events for regular users', async () => {
        const bobEventsRes = await request(app).get('/events').set('Cookie', otherCookie);
        expect(bobEventsRes.status).toBe(200);
        expect(bobEventsRes.text).toContain('bob');
        expect(bobEventsRes.text).toContain('action-disabled');
        expect(bobEventsRes.text).not.toContain('edit-btn');
        expect(bobEventsRes.text).not.toContain('class="material-icons md-dark delete"');

        const adminEventsRes = await request(app).get('/events').set('Cookie', adminCookie);
        expect(adminEventsRes.status).toBe(200);
        expect(adminEventsRes.text).toContain('edit-btn');
        expect(adminEventsRes.text).toContain(`id="${userEventId}" class="material-icons md-dark delete"`);
    });

    it('should allow admin to edit and delete any user event', async () => {
        const editRes = await request(app)
            .put('/item/')
            .set('Cookie', adminCookie)
            .send({id: userEventId, name: 'Admin Moderated Meetup'});
        expect(editRes.status).toBe(200);

        const deleteRes = await request(app)
            .delete(`/item/${userEventId}`)
            .set('Cookie', adminCookie);
        expect(deleteRes.status).toBe(200);
    });
});
