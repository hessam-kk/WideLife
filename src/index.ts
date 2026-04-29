import { Hono } from 'hono';
import { api } from './api.ts';
import type { Env } from './types.ts';

const app = new Hono<{ Bindings: Env }>();

app.route('/api', api);

app.get('/api/health', (c) => c.json({ ok: true }));

// Serve static assets (public/) with SPA-ish fallback to index.html
app.all('*', async (c) => {
  const url = new URL(c.req.url);
  if (url.pathname.startsWith('/api/')) return c.json({ error: 'Not found' }, 404);
  try {
    const assetRes = await c.env.ASSETS.fetch(c.req.raw);
    if (assetRes.status !== 404) return assetRes;
  } catch {
    // ASSETS binding may be unavailable in some environments — fall through
  }
  try {
    const indexReq = new Request(new URL('/index.html', url.origin).toString(), c.req.raw);
    const indexRes = await c.env.ASSETS.fetch(indexReq);
    if (indexRes.status === 200) {
      return new Response(indexRes.body, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }
    return indexRes;
  } catch {
    return c.text('App assets not found. Check [assets] config in wrangler.toml.', 500);
  }
});

export default app;
