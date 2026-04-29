# WideLife 🧭

A calm, big-picture life planner. You are **Me**; your future branches out as big directions (goals), each broken into small steps (subtasks).

- **Map view:** “Me” node with SVG future paths branching to each goal — title, progress, step counts, due date, priority.
- **List view:** clean cards with status, priority, horizon, due date, progress bar, subtask summary, edit/delete/open.
- **Goal detail:** edit everything, manage subtasks, delete with safe confirmation.
- Stack: TypeScript + Cloudflare Workers + Hono + D1 + vanilla HTML/CSS/JS + SVG. No heavy framework, no external DB.

## Quick start

```bash
npm install
wrangler login
wrangler d1 create widelife-db
```

Copy the `database_id` from the output into `wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "widelife-db"
database_id = "PASTE_REAL_ID_HERE"
```

Then:

```bash
wrangler d1 migrations apply widelife-db --local
wrangler dev
```

Open http://localhost:8787 — `#/` is the map, `#/list` is the list, `#/goal/1` opens a goal.

## Seed sample data

Safe options (never auto-seeds in production):

**Option A — SQL file (local):**
```bash
npm run db:seed:local
```

**Option B — API endpoint (works local or deployed):**
```bash
# only seeds when DB is empty; use ?force=1 to reseed
curl -X POST http://localhost:8787/api/seed
```

Remote:
```bash
wrangler d1 migrations apply widelife-db --remote
curl -X POST https://widelife.<your-subdomain>.workers.dev/api/seed
# or: npm run db:seed:remote
wrangler deploy
```

## Deploy

```bash
wrangler d1 migrations apply widelife-db --remote
wrangler deploy
```

Open the deployed URL printed by Wrangler.

## Accounts & auth

Multi-user signup/login with `HttpOnly` cookie sessions (30 days). Every goal belongs to one user — all `/api/state`, goal, and subtask endpoints require login and only ever touch the logged-in user's rows.

- Passwords are **never stored raw**: salted PBKDF2-SHA256 (100k iterations, Web Crypto, no dependency). Only `pbkdf2$…$salt$hash` is persisted.
- Session cookies carry an opaque token; D1 stores only its SHA-256 hash.
- Demo account after seeding: `demo@widelife.local` / `demo1234`.

| Method | Path | Notes |
|---|---|---|
| POST | `/api/auth/signup` | `{email, password}` (min 8 chars), sets session cookie |
| POST | `/api/auth/login` | `{email, password}`, sets session cookie |
| POST | `/api/auth/logout` | Destroys session, clears cookie |
| GET | `/api/auth/me` | `{user: {id, email}}` or `{user: null}` |

## API

| Method | Path | Notes |
|---|---|---|
| GET | `/api/state` | 🔒 All goals + subtasks for the logged-in user, progress computed |
| POST | `/api/goals` | `title` required |
| PATCH | `/api/goals/:id` | Partial update, bumps `updated_at` |
| DELETE | `/api/goals/:id` | Deletes subtasks first, then goal |
| POST | `/api/goals/:id/subtasks` | `title` required |
| PATCH | `/api/subtasks/:id` | `title`, `done` (0/1/bool), `due_date`, `sort_order` |
| DELETE | `/api/subtasks/:id` | — |
| POST | `/api/seed?force=1` | Seeds demo user + sample goals (only when no users exist unless forced) |

Progress: `progress_manual` wins if set; else `round(done/total*100)`; else `100` if status is `done`, else `0`.

## Project structure

```
widelife/
  wrangler.toml          # Worker + assets + D1 binding
  migrations/
    0001_init.sql        # goals + subtasks tables
    0002_auth.sql        # users, sessions, goals.user_id
  seed/seed.sql
  src/
    index.ts             # Worker entry + static asset fallback
    api.ts               # Hono JSON API (auth + scoped CRUD)
    auth.ts              # PBKDF2 hashing, cookie sessions
    db.ts                # per-user fetchState + progress logic
    types.ts             # Env, DTOs, constants
    utils.ts             # validation helpers
  public/
    index.html
    styles.css
    app.js
```

## Decisions

- **Workers Assets (`public/`)** instead of inlining HTML: simplest reliable deploy, keeps frontend maintainable; Worker falls back to `index.html` for hash routes.
- **No ORM:** parameterized D1 prepared statements only.
- **Deterministic SVG map:** no physics library; Me on the left, goals spread vertically, cubic curves. On mobile the SVG hides and a tappable vertical path list shows instead (same data, no overlap).
