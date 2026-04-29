import { Hono } from 'hono';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  createSession,
  destroySession,
  getSessionUser,
  hashPassword,
  isValidEmail,
  verifyPassword,
} from './auth.ts';
import { fetchState } from './db.ts';
import { GOAL_HORIZONS, GOAL_STATUSES, type Env, type UserRow } from './types.ts';
import { isValidDateString, isValidHexColor } from './utils.ts';

type AppEnv = { Bindings: Env; Variables: { user: UserRow } };

export const api = new Hono<AppEnv>();

function publicUser(u: UserRow): { id: number; email: string } {
  return { id: u.id, email: u.email };
}

// --- Auth: signup / login / logout / me (public) ---

api.post('/auth/signup', async (c) => {
  let body: { email?: unknown; password?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!isValidEmail(email)) return c.json({ error: 'Enter a valid email address' }, 400);
  if (password.length < 8) return c.json({ error: 'Password must be at least 8 characters' }, 400);
  if (password.length > 200) return c.json({ error: 'Password is too long' }, 400);
  try {
    const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (existing) return c.json({ error: 'An account with this email already exists' }, 409);
    // Only the salted PBKDF2 hash is stored — never the raw password.
    const res = await c.env.DB.prepare(
      `INSERT INTO users (email, password_hash, created_at, updated_at)
       VALUES (?, ?, datetime('now'), datetime('now'))`,
    )
      .bind(email, await hashPassword(password))
      .run();
    const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(res.meta.last_row_id).first<UserRow>();
    if (!user) return c.json({ error: 'Failed to create account' }, 500);
    const { token, expiresAt } = await createSession(c.env.DB, user.id);
    c.header('Set-Cookie', buildSessionCookie(c.req.url, token, expiresAt));
    return c.json({ user: publicUser(user) }, 201);
  } catch (e) {
    console.error(e);
    return c.json({ error: 'Failed to create account' }, 500);
  }
});

api.post('/auth/login', async (c) => {
  let body: { email?: unknown; password?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) return c.json({ error: 'Email and password are required' }, 400);
  try {
    const user = await c.env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<UserRow>();
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return c.json({ error: 'Invalid email or password' }, 401);
    }
    const { token, expiresAt } = await createSession(c.env.DB, user.id);
    c.header('Set-Cookie', buildSessionCookie(c.req.url, token, expiresAt));
    return c.json({ user: publicUser(user) });
  } catch (e) {
    console.error(e);
    return c.json({ error: 'Failed to log in' }, 500);
  }
});

api.post('/auth/logout', async (c) => {
  try {
    await destroySession(c.env.DB, c.req.raw);
  } catch (e) {
    console.error(e);
  }
  c.header('Set-Cookie', buildClearSessionCookie(c.req.url));
  return c.json({ ok: true });
});

api.get('/auth/me', async (c) => {
  try {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    if (!user) return c.json({ user: null });
    return c.json({ user: publicUser(user) });
  } catch (e) {
    console.error(e);
    return c.json({ error: 'Failed to check session' }, 500);
  }
});

// --- Everything below requires a valid session (except /seed) ---

api.use(async (c, next) => {
  const path = c.req.path;
  if (path === '/api/seed' || path.startsWith('/api/auth/')) return next();
  let user: UserRow | null = null;
  try {
    user = await getSessionUser(c.env.DB, c.req.raw);
  } catch (e) {
    console.error(e);
    return c.json({ error: 'Failed to check session' }, 500);
  }
  if (!user) return c.json({ error: 'Not logged in' }, 401);
  c.set('user', user);
  await next();
});

api.get('/state', async (c) => {
  try {
    return c.json(await fetchState(c.env.DB, c.get('user').id));
  } catch (e) {
    console.error(e);
    return c.json({ error: 'Failed to load state' }, 500);
  }
});

interface GoalCreateBody {
  title?: unknown;
  why?: unknown;
  status?: unknown;
  priority?: unknown;
  horizon?: unknown;
  color?: unknown;
  due_date?: unknown;
  progress_manual?: unknown;
  sort_order?: unknown;
}

function parseGoalFields(body: GoalCreateBody, isCreate: boolean): { ok: true; values: Record<string, unknown> } | { ok: false; error: string } {
  const values: Record<string, unknown> = {};

  if ('title' in body || isCreate) {
    const t = typeof body.title === 'string' ? body.title.trim() : '';
    if (!t) return { ok: false, error: 'Goal title is required' };
    if (t.length > 200) return { ok: false, error: 'Goal title is too long (max 200 chars)' };
    values.title = t;
  }
  if ('why' in body && body.why !== undefined) {
    values.why = body.why === null ? '' : String(body.why).slice(0, 2000);
  }
  if ('status' in body && body.status !== undefined) {
    if (!GOAL_STATUSES.includes(body.status as (typeof GOAL_STATUSES)[number]))
      return { ok: false, error: 'Invalid status' };
    values.status = body.status;
  }
  if ('priority' in body && body.priority !== undefined) {
    const p = Number(body.priority);
    if (!Number.isInteger(p) || p < 1 || p > 5) return { ok: false, error: 'Priority must be 1-5' };
    values.priority = p;
  }
  if ('horizon' in body && body.horizon !== undefined) {
    if (!GOAL_HORIZONS.includes(body.horizon as (typeof GOAL_HORIZONS)[number]))
      return { ok: false, error: 'Invalid horizon' };
    values.horizon = body.horizon;
  }
  if ('color' in body && body.color !== undefined) {
    if (!isValidHexColor(body.color)) return { ok: false, error: 'Color must be hex like #6366f1' };
    values.color = body.color;
  }
  if ('due_date' in body) {
    const v = body.due_date;
    if (v === null || v === '' || v === undefined) values.due_date = null;
    else if (!isValidDateString(v)) return { ok: false, error: 'due_date must be YYYY-MM-DD' };
    else values.due_date = v;
  }
  if ('progress_manual' in body) {
    const v = body.progress_manual;
    if (v === null || v === '' || v === undefined) values.progress_manual = null;
    else {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 100)
        return { ok: false, error: 'progress_manual must be 0-100 or null' };
      values.progress_manual = n;
    }
  }
  if ('sort_order' in body && body.sort_order !== undefined) {
    const n = Number(body.sort_order);
    if (!Number.isInteger(n)) return { ok: false, error: 'sort_order must be an integer' };
    values.sort_order = n;
  }
  return { ok: true, values };
}

async function ownGoal(db: D1Database, goalId: number, userId: number): Promise<boolean> {
  const row = await db.prepare('SELECT id FROM goals WHERE id = ? AND user_id = ?').bind(goalId, userId).first();
  return !!row;
}

async function ownSubtask(db: D1Database, subtaskId: number, userId: number): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT s.id FROM subtasks s JOIN goals g ON g.id = s.goal_id
       WHERE s.id = ? AND g.user_id = ?`,
    )
    .bind(subtaskId, userId)
    .first();
  return !!row;
}

api.post('/goals', async (c) => {
  let body: GoalCreateBody;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }
  const parsed = parseGoalFields(body, true);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const v = parsed.values;
  try {
    const res = await c.env.DB.prepare(
      `INSERT INTO goals (user_id, title, why, status, priority, horizon, color, due_date, progress_manual, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
    )
      .bind(
        c.get('user').id,
        v.title as string,
        (v.why as string) ?? '',
        (v.status as string) ?? 'active',
        (v.priority as number) ?? 3,
        (v.horizon as string) ?? '1 year',
        (v.color as string) ?? '#6366f1',
        (v.due_date as string | null) ?? null,
        (v.progress_manual as number | null) ?? null,
        (v.sort_order as number) ?? 0,
      )
      .run();
    const id = res.meta.last_row_id;
    const row = await c.env.DB.prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?').bind(id, c.get('user').id).first();
    return c.json(row, 201);
  } catch (e) {
    console.error(e);
    return c.json({ error: 'Failed to create goal' }, 500);
  }
});

api.patch('/goals/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid goal id' }, 400);
  let body: GoalCreateBody;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }
  const parsed = parseGoalFields(body, false);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const v = parsed.values;
  if (Object.keys(v).length === 0) return c.json({ error: 'No fields to update' }, 400);
  try {
    if (!(await ownGoal(c.env.DB, id, c.get('user').id))) return c.json({ error: 'Goal not found' }, 404);
    const sets = Object.keys(v).map((k) => `${k} = ?`);
    sets.push(`updated_at = datetime('now')`);
    const vals = [...Object.values(v), id, c.get('user').id];
    await c.env.DB.prepare(`UPDATE goals SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).bind(...vals).run();
    const row = await c.env.DB.prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?').bind(id, c.get('user').id).first();
    return c.json(row);
  } catch (e) {
    console.error(e);
    return c.json({ error: 'Failed to update goal' }, 500);
  }
});

api.delete('/goals/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid goal id' }, 400);
  try {
    if (!(await ownGoal(c.env.DB, id, c.get('user').id))) return c.json({ error: 'Goal not found' }, 404);
    // Delete subtasks first (D1 FK cascade may not be enforced without PRAGMA)
    await c.env.DB.prepare('DELETE FROM subtasks WHERE goal_id = ?').bind(id).run();
    await c.env.DB.prepare('DELETE FROM goals WHERE id = ? AND user_id = ?').bind(id, c.get('user').id).run();
    return c.json({ ok: true });
  } catch (e) {
    console.error(e);
    return c.json({ error: 'Failed to delete goal' }, 500);
  }
});

api.post('/goals/:id/subtasks', async (c) => {
  const goalId = Number(c.req.param('id'));
  if (!Number.isInteger(goalId)) return c.json({ error: 'Invalid goal id' }, 400);
  let body: { title?: unknown; due_date?: unknown; sort_order?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title) return c.json({ error: 'Subtask title is required' }, 400);
  if (title.length > 300) return c.json({ error: 'Subtask title too long' }, 400);
  let dueDate: string | null = null;
  if (body.due_date !== undefined && body.due_date !== null && body.due_date !== '') {
    if (!isValidDateString(body.due_date)) return c.json({ error: 'due_date must be YYYY-MM-DD' }, 400);
    dueDate = body.due_date as string;
  }
  let sortOrder = 0;
  if (body.sort_order !== undefined) {
    const n = Number(body.sort_order);
    if (!Number.isInteger(n)) return c.json({ error: 'sort_order must be an integer' }, 400);
    sortOrder = n;
  }
  try {
    if (!(await ownGoal(c.env.DB, goalId, c.get('user').id))) return c.json({ error: 'Goal not found' }, 404);
    const res = await c.env.DB.prepare(
      `INSERT INTO subtasks (goal_id, title, done, due_date, sort_order, created_at, updated_at)
       VALUES (?, ?, 0, ?, ?, datetime('now'), datetime('now'))`,
    )
      .bind(goalId, title, dueDate, sortOrder)
      .run();
    const row = await c.env.DB.prepare('SELECT * FROM subtasks WHERE id = ?').bind(res.meta.last_row_id).first();
    return c.json(row, 201);
  } catch (e) {
    console.error(e);
    return c.json({ error: 'Failed to create subtask' }, 500);
  }
});

api.patch('/subtasks/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid subtask id' }, 400);
  let body: { title?: unknown; done?: unknown; due_date?: unknown; sort_order?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }
  const values: Record<string, unknown> = {};
  if ('title' in body && body.title !== undefined) {
    const t = typeof body.title === 'string' ? body.title.trim() : '';
    if (!t) return c.json({ error: 'Subtask title cannot be empty' }, 400);
    values.title = t;
  }
  if ('done' in body && body.done !== undefined) {
    const d = body.done;
    const n = d === true ? 1 : d === false ? 0 : Number(d);
    if (n !== 0 && n !== 1) return c.json({ error: 'done must be 0/1 or boolean' }, 400);
    values.done = n;
  }
  if ('due_date' in body) {
    const v = body.due_date;
    if (v === null || v === '' || v === undefined) values.due_date = null;
    else if (!isValidDateString(v)) return c.json({ error: 'due_date must be YYYY-MM-DD' }, 400);
    else values.due_date = v;
  }
  if ('sort_order' in body && body.sort_order !== undefined) {
    const n = Number(body.sort_order);
    if (!Number.isInteger(n)) return c.json({ error: 'sort_order must be an integer' }, 400);
    values.sort_order = n;
  }
  if (Object.keys(values).length === 0) return c.json({ error: 'No fields to update' }, 400);
  try {
    if (!(await ownSubtask(c.env.DB, id, c.get('user').id))) return c.json({ error: 'Subtask not found' }, 404);
    const sets = Object.keys(values).map((k) => `${k} = ?`);
    sets.push(`updated_at = datetime('now')`);
    await c.env.DB.prepare(`UPDATE subtasks SET ${sets.join(', ')} WHERE id = ?`).bind(...Object.values(values), id).run();
    const row = await c.env.DB.prepare('SELECT * FROM subtasks WHERE id = ?').bind(id).first();
    return c.json(row);
  } catch (e) {
    console.error(e);
    return c.json({ error: 'Failed to update subtask' }, 500);
  }
});

api.delete('/subtasks/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return c.json({ error: 'Invalid subtask id' }, 400);
  try {
    if (!(await ownSubtask(c.env.DB, id, c.get('user').id))) return c.json({ error: 'Subtask not found' }, 404);
    await c.env.DB.prepare('DELETE FROM subtasks WHERE id = ?').bind(id).run();
    return c.json({ ok: true });
  } catch (e) {
    console.error(e);
    return c.json({ error: 'Failed to delete subtask' }, 500);
  }
});

// Safe seed: only seeds when no users exist unless ?force=1.
// Creates a demo account (demo@widelife.local) owning the sample goals.
const DEMO_EMAIL = 'demo@widelife.local';
const DEMO_PASSWORD = 'demo1234';

api.post('/seed', async (c) => {
  try {
    const force = c.req.query('force') === '1';
    const userCount = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
    if ((userCount?.n ?? 0) > 0 && !force) return c.json({ ok: false, message: 'Database not empty, use ?force=1 to reseed' }, 409);

    let demo = await c.env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(DEMO_EMAIL).first<UserRow>();
    if (!demo) {
      const res = await c.env.DB.prepare(
        `INSERT INTO users (email, password_hash, created_at, updated_at)
         VALUES (?, ?, datetime('now'), datetime('now'))`,
      )
        .bind(DEMO_EMAIL, await hashPassword(DEMO_PASSWORD))
        .run();
      demo = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(res.meta.last_row_id).first<UserRow>();
      if (!demo) return c.json({ error: 'Failed to seed' }, 500);
    }

    const samples = [
      {
        title: 'Apply to university',
        why: 'Open my future academic and career path',
        status: 'active',
        priority: 5,
        horizon: '6 months',
        color: '#6366f1',
        due_date: null as string | null,
        subtasks: ['Shortlist universities', 'Prepare transcripts', 'Draft personal statement', 'Request recommendation letters'],
      },
      {
        title: 'Publish a paper',
        why: 'Build research experience and credibility',
        status: 'active',
        priority: 4,
        horizon: '1 year',
        color: '#10b981',
        due_date: null as string | null,
        subtasks: ['Choose research topic', 'Read related work', 'Write outline', 'Create first draft'],
      },
      {
        title: 'Sleep well',
        why: 'Protect energy, focus, and health',
        status: 'active',
        priority: 5,
        horizon: 'life',
        color: '#06b6d4',
        due_date: null as string | null,
        subtasks: ['Set consistent bedtime', 'No phone 30 minutes before bed', 'Keep bedroom dark'],
      },
    ];

    for (const [gi, g] of samples.entries()) {
      const res = await c.env.DB.prepare(
        `INSERT INTO goals (user_id, title, why, status, priority, horizon, color, due_date, progress_manual, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, datetime('now'), datetime('now'))`,
      )
        .bind(demo.id, g.title, g.why, g.status, g.priority, g.horizon, g.color, g.due_date, gi)
        .run();
      const goalId = res.meta.last_row_id;
      for (const [si, t] of g.subtasks.entries()) {
        await c.env.DB.prepare(
          `INSERT INTO subtasks (goal_id, title, done, due_date, sort_order, created_at, updated_at)
           VALUES (?, ?, 0, NULL, ?, datetime('now'), datetime('now'))`,
        )
          .bind(goalId, t, si)
          .run();
      }
    }
    const state = await fetchState(c.env.DB, demo.id);
    return c.json({ ok: true, goals: state.goals.length, demo: { email: DEMO_EMAIL, password: DEMO_PASSWORD } }, 201);
  } catch (e) {
    console.error(e);
    return c.json({ error: 'Failed to seed' }, 500);
  }
});
