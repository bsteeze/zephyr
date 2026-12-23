// Iron Yeti Paint Forge — shared data store.
// Public visitors (no PIN) get a read-only copy with private items and client names removed.
// Saving requires the admin PIN (env FORGE_PIN). Needs Upstash Redis connected in Vercel.

export const KEY = 'ironyeti:forge';
// Paint fields the Google Sheet can edit (see api/sheet.js)
export const SHEET_FIELDS = ['name', 'brand', 'line', 'type', 'hex', 'upc', 'qty', 'fill', 'size', 'unit', 'keep', 'notes', 'air'];

export function env() {
  return {
    url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN,
    pin: process.env.FORGE_PIN
  };
}

// Returns 'ok' | 'none' (no pin sent) | 'bad' | 'locked'
export async function checkPin(req, { url, token, pin }) {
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
  delete o.projects;                                // works in progress (who's owed, payment) are admin-only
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
    res.setHeader('x-forge-at', String(Date.now()));
    if (pinState === 'ok') { res.setHeader('x-forge-admin', '1'); return res.status(200).json(data); }
    return res.status(200).json(publicCopy(data));
  }

  if (req.method === 'POST') {
    if (pinState !== 'ok') return res.status(401).json({ error: 'Wrong PIN' });
    if (req.query && req.query.check) return res.status(200).json({ ok: true });
    const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
    if (raw.length > 3_000_000) return res.status(413).json({ error: 'Too big' });
    let incoming;
    try { incoming = JSON.parse(raw); if (!Array.isArray(incoming.paints)) throw 0; }
    catch { return res.status(400).json({ error: 'Not a forge payload' }); }
    const now = Date.now();
    const j = await fetch(`${E.url}/get/${KEY}`, { headers: auth }).then(r => r.json()).catch(() => ({}));
    const stored = j.result ? JSON.parse(j.result) : null;
    const sm = new Map(((stored && stored.paints) || []).map(p => [p.id, p]));
    // Keep Google Sheet edits this device hasn't seen yet (made after it last pulled)
    const pulled = Number(req.headers['x-forge-pulled'] || 0);
    let merged = false;
    if (stored && pulled) {
      const im = new Map(incoming.paints.map(p => [p.id, p]));
      const binned = new Set((incoming.trash || []).map(t => t && t.item && t.item.id).filter(Boolean));
      for (const s of stored.paints || []) {
        if (!s.sheetAt || s.sheetAt <= pulled || binned.has(s.id)) continue;
        const p = im.get(s.id);
        if (p) SHEET_FIELDS.forEach(f => { if (s[f] !== undefined) p[f] = s[f]; });
        else incoming.paints.push(s);
        if (p) p.sheetAt = s.sheetAt;
        merged = true;
      }
    }
    // Stamp each paint with when it last changed, so the sheet knows what's newer
    const same = (a, b) => SHEET_FIELDS.every(f => JSON.stringify(a[f] ?? '') === JSON.stringify(b[f] ?? ''));
    incoming.paints.forEach(p => {
      const s = sm.get(p.id);
      p.mod = !s ? (p.added || now) : same(p, s) ? (s.mod || s.added || 0) : now;
      if (s && s.sheetAt && !p.sheetAt) p.sheetAt = s.sheetAt;
    });
    const body = JSON.stringify(incoming);
    await fetch(`${E.url}/set/${KEY}`, { method: 'POST', headers: auth, body });
    const day = new Date().toISOString().slice(0, 10);
    await fetch(`${E.url}/set/${KEY}:backup:${day}`, { method: 'POST', headers: auth, body }); // daily backup
    return res.status(200).json(merged ? { ok: true, at: now, state: incoming } : { ok: true, at: now });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
