// Iron Yeti Paint Forge — optional cloud sync so the phone and the computer share one Armoury.
// Needs a Redis store connected in Vercel (Storage → Upstash Redis / KV) plus an env var FORGE_PIN.
// If those aren't set up, it answers 501 and the page simply keeps working on each device.

const KEY = 'ironyeti:forge';

export default async function handler(req, res) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  const pin = process.env.FORGE_PIN;
  if (!url || !token || !pin) return res.status(501).json({ error: 'Sync not configured' });
  if ((req.headers['x-forge-pin'] || '') !== pin) return res.status(401).json({ error: 'Wrong PIN' });

  const auth = { Authorization: `Bearer ${token}` };

  if (req.method === 'GET') {
    const r = await fetch(`${url}/get/${KEY}`, { headers: auth });
    const j = await r.json();
    return res.status(200).json(j.result ? JSON.parse(j.result) : null);
  }

  if (req.method === 'POST') {
    const body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
    if (body.length > 2_000_000) return res.status(413).json({ error: 'Too big' });
    try { if (!Array.isArray(JSON.parse(body).paints)) throw 0; }
    catch { return res.status(400).json({ error: 'Not a forge payload' }); }
    await fetch(`${url}/set/${KEY}`, { method: 'POST', headers: auth, body });
    // one rolling backup per day
    const day = new Date().toISOString().slice(0, 10);
    await fetch(`${url}/set/${KEY}:backup:${day}`, { method: 'POST', headers: auth, body });
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
