# Hobbyt – Fun With Anyone, Anytime

Hobbyt is a lightweight web application for posting and discovering hobby and activity meetups on the fly—whether you need a few extra players for a pickup basketball game or a crew for your next adventure.

## Features

- **User Registration & Login**: Cookie-based session authentication (`uid` cookie) backed by Express middleware.
- **Event Dashboard**: View all posted activities in both an interactive table (with hover image previews) and an image gallery.
- **Full Event Management**: Create new events, edit activity details inline, and delete events directly from the UI or REST-style endpoints.
- **Seeded Demo Data**: Starts with a default account and sample events out of the box so you can try it immediately.

## Tech Stack

- **Backend**: Node.js, Express 5, TypeScript, `cookie-parser`
- **Views & Styling**: EJS templates, vanilla JavaScript, CSS, Material Design Lite & Material Icons
- **Tooling & Testing**: `tsx`, `tsc`, Jest, `ts-jest`, Supertest

## Getting Started

### Prerequisites

- Node.js and npm

### Installation

```bash
npm install
```

### Running the App

```bash
npm start
```

The server listens on `process.env.PORT` or defaults to **port 8080**. Open `http://localhost:8080` in your browser.

### Environment Variables

- `PORT` — HTTP port (defaults to `8080`)
- `ADMIN_USERNAME` — Seeded admin username (defaults to `admin`)
- `ADMIN_PASSWORD` — Seeded admin password (defaults to `1234`)
- `DATA_DIR` — Directory for JSON persistence files when `DATABASE_URL` is unset (defaults to `./data`)
- `DATABASE_URL` — PostgreSQL connection string (e.g., Supabase Session Pooler URI) for persistent users, events, and sessions
- `DB_SCHEMA` — PostgreSQL schema name used to isolate tables per project (defaults to `hobbyt`)

### Building & Testing

```bash
# Compile TypeScript to dist/
npm run build

# Run the Jest + Supertest suite
npm test
```

## Usage

1. Open `http://localhost:8080` to reach the login and registration page.
2. Register a new account by entering a username and password and clicking **Register Now**, then click **Login** (or log in directly with the seeded demo account: username `admin`, password `1234`).
3. On the `/events` page:
   - **Add an event** using the form on the left (Activity Type, Event Name, Location, Image URL).
   - **Edit an event** inline by clicking the pencil icon, updating the fields, and clicking the save icon (available for your own events, or all events as `admin`).
   - **Delete an event** by clicking the trash icon next to the row (available for your own events, or all events as `admin`).

## Routes & API

### Public Routes

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/register` | Register a new user with JSON `{ username, password }` (`201`, `409` duplicate, `400` invalid) |
| `POST` | `/login` | Authenticate with JSON `{ username, password }` and set `HttpOnly` `uid` cookie (`200` or `401`) |
| `POST` | `/logout` | Invalidate the session and clear the `uid` cookie (`200`) |

### Protected Routes

Protected routes require a valid `uid` cookie; unauthenticated page requests render the login page and unauthenticated API requests return `401`.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/` | Redirects authenticated users to `/events` |
| `GET` | `/events` | Renders the events dashboard (`views/events.ejs`) |
| `GET` | `/items` | Returns all events as JSON |
| `GET` | `/item/:id` | Returns a single event by `id` as JSON (`404` if not found) |
| `POST` | `/item/` | Creates a new event and redirects to `/events` |
| `PUT` | `/item/` | Updates an existing event matching `id` (`403` if not owner or admin) |
| `DELETE` | `/item/:id` | Deletes an event by `id` (`403` if not owner or admin) |

## Project Structure

```text
Hobbyt/
├── public/
│   ├── css/                # Stylesheets (globals.css, login.css, events.css)
│   └── js/                 # Client-side JavaScript (script.js)
├── src/
│   ├── controllers/        # AuthController and EventController
│   ├── db/                 # PostgreSQL connection pool and schema initialization
│   ├── middleware/         # Cookie-based authMiddleware
│   ├── models/             # User and Event TypeScript interfaces
│   ├── services/           # AuthService (scrypt + sessions) and EventService
│   ├── utils/              # UUID, JSON store, timestamp, and validation helpers
│   ├── app.ts              # Express app configuration and routes
│   └── server.ts           # HTTP server entry point (port 8080)
├── tests/
│   └── app.test.js         # Supertest integration tests
└── views/                  # EJS templates (login-page.ejs, events.ejs)
```

## Notes

- **Persistence**: When `DATABASE_URL` is set (outside `NODE_ENV=test`), users, events, and sessions are stored in PostgreSQL under the `DB_SCHEMA` schema (`hobbyt` by default, with schema and tables created automatically on startup). Otherwise, data falls back to `DATA_DIR` (`./data/users.json` and `./data/events.json`), or in-memory during tests.

## License

Licensed under **GPL-3.0-only**.
