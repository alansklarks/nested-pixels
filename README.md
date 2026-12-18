# Pixel Canvas

A real-time multiplayer pixel canvas in the spirit of Reddit's r/Place: one shared
**1000 × 1000** canvas, a fixed **16-color** palette, and one pixel every
**30 seconds** per signed-in player.

- **Backend:** NestJS (ESM), Prisma, PostgreSQL, Socket.IO, Redis, BullMQ
- **Frontend:** React + HTML Canvas (Vite)
- **Auth:** password sign-in with scrypt hashing and bearer JWTs
- **Infrastructure:** Docker and Docker Compose

## Screenshots

<details>
<summary><strong>View screenshots</strong></summary>

### Shared canvas

![Pixel Canvas shared canvas with a pixel-art heart, stars and the PIXEL label, next to the palette and cooldown sidebar](docs/screenshots/canvas.png)

### Sign in

![Pixel Canvas sign-in dialog with tabs for signing in or registering](docs/screenshots/sign-in.png)

### Mobile layout

<img src="docs/screenshots/mobile.png" alt="Pixel Canvas on a narrow mobile screen with the canvas, cooldown, palette and rules stacked vertically" width="380" />

</details>

## Features

- Register and sign in; the API issues a 7-day JWT and loads the user on every
  request.
- Anyone, signed in or not, can open the canvas and watch pixels appear live.
- Signed-in players pick a color and place a pixel; the cooldown is enforced in
  PostgreSQL, not in the browser.
- Placements are broadcast over Socket.IO and survive a server restart.
- Players can overwrite each other's pixels; the latest committed placement wins.
- Online player count (unique users, guests included) is shared through Redis
  when it is available.
- Canvas state is cached in Redis in 50 × 50 chunks and rebuilt from PostgreSQL
  on a cold start; a background maintenance job refreshes it periodically.
- Pixel and presence broadcasts travel over Redis pub/sub when it is available,
  so clients connected to different server instances stay in sync.
- Rate limiting on HTTP and WebSocket messages, health checks, request IDs and
  structured request logging, and input validation with Zod.
- Statistics, leaderboards (all/day/week), per-user stats and placement history
  with a replayable event feed and historical canvas snapshots.
- Teams (create/join/leave, owner promotion, empty-team cleanup) and competitions
  (create/enter/leave, standings derived from placement history).
- Deterministic daily challenges with per-user progress and an 11-item achievement
  catalog unlocked by placement milestones; unlocks are returned with each placement.

The MVP rules from `PLAN.md` are covered. All roadmap phases (1–6) are
implemented, including Phase 5's statistics/leaderboards, pixel history and
replay, teams, competitions, daily challenges and achievements. Multiple
canvases, advanced analytics, admin tooling and complex anti-cheat remain
intentionally deferred.

## Quick start with Docker

```bash
cp .env.example .env
# Put a real secret in .env:
#   JWT_SECRET=$(openssl rand -base64 32)
docker compose up --build
```

Open <http://localhost:3000>. Compose starts PostgreSQL, Redis, runs the Prisma
migrations in a one-off `migrate` service, then starts the app. The web app is
built in its own stage and served by Nest from `web/dist`.

> The `docker compose` v2 plugin is required. On machines with only the legacy
> binary, use `docker-compose up --build` with the same file.

## Local development

Requirements: Node 22+, PostgreSQL, and optionally Redis.

```bash
npm install
cp .env.example .env        # set DATABASE_URL and a 32+ byte JWT_SECRET
npm run prisma:generate
npm run prisma:migrate      # applies prisma/migrations
npm run start:dev           # API + WebSocket on :3000
npm run web:dev             # Vite on :5173, proxying /auth, /pixels, /socket.io
```

Open <http://localhost:5173> during development. For a single-origin production
build:

```bash
npm run build:all           # Prisma client, Nest, and the React app
npm run start:prod          # serves the built app on :3000
```

If `REDIS_URL` is omitted, presence and the canvas cache fall back to memory.
That is correct for one instance; PostgreSQL remains the source of truth for
pixels and cooldowns either way.

## Environment

| Variable            | Required | Default | Purpose                                        |
| ------------------- | -------- | ------- | ---------------------------------------------- |
| `DATABASE_URL`      | yes      | —       | PostgreSQL connection string                   |
| `JWT_SECRET`        | yes      | —       | HMAC key for access tokens, at least 32 bytes  |
| `REDIS_URL`         | no       | —       | Shared presence and canvas cache               |
| `PORT`              | no       | `3000`  | HTTP port                                      |
| `NODE_ENV`          | no       | `development` | Runtime mode                             |
| `CORS_ORIGIN`       | no       | —       | Comma-separated browser origins                |
| `PIXEL_COOLDOWN_MS` | no       | `30000` | Cooldown between placements                    |

The app validates these at startup and refuses to boot with a missing or
malformed value.

## HTTP API

| Method | Path             | Auth   | Description                                   |
| ------ | ---------------- | ------ | --------------------------------------------- |
| `POST` | `/auth/register` | public | Create an account; returns `{ accessToken, expiresIn, user }` |
| `POST` | `/auth/login`    | public | Sign in; returns the same shape               |
| `GET`  | `/auth/me`       | bearer | Current user                                  |
| `GET`  | `/canvas`        | public | `{ width, height, palette, pixels: [x, y, color][] }` |
| `POST` | `/pixels`        | bearer | Place `{ x, y, color }`; `429` with `remainingMs` during cooldown |
| `GET`  | `/pixels/cooldown` | bearer | `{ remainingMs, cooldownMs }`               |
| `GET`  | `/stats/leaderboard` | public | Leaderboard for `window=all\|day\|week` |
| `GET`  | `/stats/me`         | bearer | Own totals and per-day counts               |
| `GET`  | `/stats/users/:id`  | public | Another user's totals                       |
| `GET`  | `/history`          | public | Recent placements (`limit`, `beforeId`)      |
| `GET`  | `/history/pixel`    | public | Placement history for one coordinate         |
| `GET`  | `/replay/events`    | public | Replay events, optionally `?at=`             |
| `GET`  | `/replay/canvas`    | public | Canvas as of `?at=`                          |
| `GET`  | `/achievements/me`  | bearer | Catalog with unlocked state                  |
| `GET`  | `/challenges/today` | public | Today's deterministic challenge              |
| `GET`  | `/challenges/me`    | bearer | Today's challenge with progress              |
| `GET`  | `/challenges`       | public | Challenge catalog                            |
| `GET`  | `/teams`            | public | Team list                                    |
| `GET`  | `/teams/me`         | bearer | Own team                                     |
| `GET`  | `/teams/:id`        | public | Team details                                 |
| `POST` | `/teams`            | bearer | Create a team                                |
| `POST` | `/teams/:id/join`   | bearer | Join a team                                  |
| `POST` | `/teams/leave`      | bearer | Leave a team                                 |
| `GET`  | `/competitions`     | public | Competitions with standings                  |
| `GET`  | `/competitions/:id` | public | Competition details and standings            |
| `POST` | `/competitions`     | bearer | Create a competition                         |
| `POST` | `/competitions/:id/enter` | bearer | Enter a competition                    |
| `POST` | `/competitions/:id/leave` | bearer | Leave a competition                    |
| `GET`  | `/health`        | public | Terminus health check, including PostgreSQL   |
| `GET`  | `/api`           | public | Service metadata                              |

Sign in with `Authorization: Bearer <accessToken>`.

## WebSocket protocol

Connect to the `/canvas` namespace. Authentication uses the same JWT:

```js
import { io } from 'socket.io-client';

const socket = io('/canvas', { auth: { token } });
```

A missing token makes you a read-only guest; an invalid token closes the
connection.

| Direction | Event            | Payload |
| --------- | ---------------- | ------- |
| server → client | `canvas:init` | `{ width, height, palette, pixels, online, user, cooldown }` |
| server → client | `pixel:placed` | `{ x, y, color, username, placedAt }` |
| server → client | `presence:update` | `{ online }` |
| client → server | `pixel:place` | `{ x, y, color }`; ack `{ ok, placement }` or `{ ok:false, code, message, remainingMs? }` |
| client → server | `canvas:sync` | ack with the current state |

The sender receives its own placement through `pixel:placed` as well, so clients
only need one code path to update the canvas. Placements made over `POST /pixels`
are broadcast too, and every successful placement returns any newly unlocked
achievements.

## How the rules are enforced

- **Cooldown and concurrency:** each placement runs in one PostgreSQL
  transaction. A conditional `UPDATE` on the user row atomically claims the
  cooldown (`lastPlacedAt IS NULL OR lastPlacedAt <= now - cooldown`), and the
  pixel is written with an upsert. Concurrent placements by the same user
  serialize on that row, so only one can pass; concurrent placements by different
  users on the same pixel serialize in the upsert. The latest commit wins.
- **Bounds and palette:** validated at the HTTP/WebSocket boundary with Zod and
  again in the service, so a bug in one transport cannot write invalid data.
- **Persistence:** the `Pixel` table stores one row per occupied coordinate with
  `(x, y)` as the primary key. The canvas is the set of rows; empty pixels are
  simply absent.
- **Cache:** Redis stores the canvas in 50 × 50 chunk hashes (`canvas:chunk:*`)
  with a chunk registry and a loaded marker. Placements update the matching
  chunk only while the cache is warm; a cold or expired cache is rebuilt from
  the database. A BullMQ maintenance job refreshes the cache every 10 minutes
  when Redis is available.
- **Presence:** Redis stores `socketId → identity`; the count is the number of
  distinct identities. Two tabs for one user count once.
- **Multi-instance broadcasting:** pixel and presence events go through Redis
  pub/sub (`canvas:events`); without Redis each instance broadcasts locally.

## Tests and load testing

```bash
npm test          # unit tests, no services required
npm run test:e2e  # needs PostgreSQL; applies migrations first
npm run loadtest  # WebSocket/HTTP load generator against a running server
```

The e2e suite covers registration/login, duplicate accounts, canvas access,
cooldown enforcement, overwrite semantics, simultaneous placements, and
WebSocket placement/broadcast with a guest observing. It also covers history
and replay endpoints, leaderboards, teams (including owner promotion and
empty-team cleanup), daily challenges, competition scoring, and achievement
unlocks.

`npm run test:e2e` reads `DATABASE_URL` from `.env` and runs
`prisma migrate deploy` before starting the test app.

The load generator connects Socket.IO clients to a running server and reports
init/place latency percentiles:

```bash
npm run loadtest -- --url=http://localhost:3000 --clients=100 --duration=15
npm run loadtest -- --clients=50 --players=5 --place=true --sync=1000
```

`--players` registers authenticated accounts (subject to the auth rate limit)
and uses them to place one pixel each so placement latency can be measured.

## Layout

```
src/
  achievements/  achievement catalog and per-user unlocks
  auth/          sign-in, JWT provider, auth schemas
  canvas/       canvas state/cache, HTTP controller, WebSocket gateway
  challenges/    deterministic daily challenges and progress
  competitions/  competitions and history-derived standings
  config/       environment validation
  health/       Terminus health endpoint
  history/      placement history and replay queries
  jobs/         BullMQ background canvas cache maintenance
  monitoring/   request ID and structured request logging middleware
  pixels/       placement rules, cooldown, events
  presence/     online identity tracking
  prisma/       PrismaService/module
  redis/        Redis with in-memory fallback and pub/sub
  stats/        leaderboards and per-user statistics
  teams/        teams, membership and ownership rules
  users/        user queries and public user type
web/            React + Vite canvas client
prisma/         schema and migrations
scripts/        load test generator
test/           e2e tests
```
