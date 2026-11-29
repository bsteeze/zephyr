// Iron Yeti Paint Forge — portfolio photos.
// GET /api/photo?id=...  → the image (public, cached)
// POST {id, data:"data:image/jpeg;base64,..."} and DELETE ?id=  → need the admin PIN.

const ID_OK = /^[a-z0-9]{6,48}$/i;

function env() {
  return {
    url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN,
    pin: process.env.FORGE_PIN
  };
}

async function pinOk(req, { url, token, pin }) {
  const sent = String(req.headers['x-forge-pin'] || '');
  if (!sent) return false;
  const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0].trim().replace(/[^0-9a-f:.]/gi, '');
  const failKey = `ironyeti:fail:${ip}`;
  const auth = { Authorization: `Bearer ${token}` };
  const fails = await fetch(`${url}/get/${failKey}`, { headers: auth }).then(r => r.json()).catch(() => ({}));
  if (Number(fails.result || 0) >= 10) return false;
  if (sent === pin) return true;
  await fetch(`${url}/incr/${failKey}`, { headers: auth });
  await fetch(`${url}/expire/${failKey}/900`, { headers: auth });
  return false;
}

export default async function handler(req, res) {
  const E = env();
  if (!E.url || !E.token || !E.pin) return res.status(501).json({ error: 'Storage not configured' });
  const auth = { Authorization: `Bearer ${E.token}` };
  const id = String((req.query && req.query.id) || (req.body && req.body.id) || '');
  if (!ID_OK.test(id)) return res.status(400).json({ error: 'Bad id' });
  const key = `ironyeti:photo:${id}`;

  if (req.method === 'GET') {
    const j = await fetch(`${E.url}/get/${key}`, { headers: auth }).then(r => r.json());
    if (!j.result) return res.status(404).end();
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.status(200).send(Buffer.from(j.result, 'base64'));
  }

  if (!(await pinOk(req, E))) return res.status(401).json({ error: 'Wrong PIN' });

  if (req.method === 'POST') {
    const data = String((req.body && req.body.data) || '');
    const m = data.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
    if (!m) return res.status(400).json({ error: 'Send a JPEG data URL' });
    if (m[1].length > 3_500_000) return res.status(413).json({ error: 'Photo too large' });
    await fetch(`${E.url}/set/${key}`, { method: 'POST', headers: auth, body: m[1] });
    return res.status(200).json({ ok: true, id });
  }

  if (req.method === 'DELETE') {
    await fetch(`${E.url}/del/${key}`, { headers: auth });
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
