// Iron Yeti Paint Forge — shared data store.
// Public visitors (no PIN) get a read-only copy with private items and client names removed.
// Saving requires the admin PIN (env FORGE_PIN). Needs Upstash Redis connected in Vercel.

const KEY = 'ironyeti:forge';

function env() {
  return {
    url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN,
    pin: process.env.FORGE_PIN
  };
}

// Returns 'ok' | 'none' (no pin sent) | 'bad' | 'locked'
async function checkPin(req, { url, token, pin }) {
  const sent = String(req.headers['x-forge-pin'] || '');
  if (!sent) return 'none';
  const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0].trim().replace(/[^0-9a-f:.]/gi, '');
  const failKey = `ironyeti:fail:${ip}`;
  const auth = { Authorization: `Bearer ${token}` };
  const fails = await fetch(`${url}/get/${failKey}`, { headers: auth }).then(r => r.json()).catch(() => ({}));
  if (Number(fails.result || 0) >= 10) return 'locked';
  if (sent === pin) return 'ok';
  await fetch(`${url}/incr/${failKey}`, { headers: auth });
  await fetch(`${url}/expire/${failKey}/900`, { headers: auth });
  return 'bad';
}

export function publicCopy(d) {
  if (!d) return null;
  const o = JSON.parse(JSON.stringify(d));
  delete o.trash;                                   // Recently Deleted is admin-only
  delete o.proposals;                               // client quotes are admin-only
  if (o.settings) delete o.settings.pricing;        // price menu & rates are admin-only (for now)
  (o.palettes || []).forEach(p => { delete p.client; });
  (o.paints || []).forEach(p => { delete p.client; });
  const clean = nodes => (nodes || []).filter(n => !n.private).map(n => {
    delete n.client;
    n.figures = (n.figures || []).filter(f => !f.private).map(f => { delete f.client; return f; });
    n.children = clean(n.children);                 // groups can nest to any depth
    return n;
  });
  if (o.portfolio) o.portfolio.themes = clean(o.portfolio.themes);
  o.public = true;
  return o;
}

export default async function handler(req, res) {
  const E = env();
  if (!E.url || !E.token || !E.pin) return res.status(501).json({ error: 'Sync not configured' });
  res.setHeader('Cache-Control', 'no-store');
  const auth = { Authorization: `Bearer ${E.token}` };
  const pinState = await checkPin(req, E);
  if (pinState === 'locked') return res.status(429).json({ error: 'Too many wrong PINs. Try again in 15 minutes.' });

  if (req.method === 'GET') {
    const j = await fetch(`${E.url}/get/${KEY}`, { headers: auth }).then(r => r.json());
    const data = j.result ? JSON.parse(j.result) : null;
    if (pinState === 'ok') { res.setHeader('x-forge-admin', '1'); return res.status(200).json(data); }
    return res.status(200).json(publicCopy(data));
  }

  if (req.method === 'POST') {
    if (pinState !== 'ok') return res.status(401).json({ error: 'Wrong PIN' });
    if (req.query && req.query.check) return res.status(200).json({ ok: true });
    const body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
    if (body.length > 3_000_000) return res.status(413).json({ error: 'Too big' });
    try { if (!Array.isArray(JSON.parse(body).paints)) throw 0; }
    catch { return res.status(400).json({ error: 'Not a forge payload' }); }
    await fetch(`${E.url}/set/${KEY}`, { method: 'POST', headers: auth, body });
    const day = new Date().toISOString().slice(0, 10);
    await fetch(`${E.url}/set/${KEY}:backup:${day}`, { method: 'POST', headers: auth, body }); // daily backup
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
