// Iron Yeti Paint Forge — two-way sync with a Google Sheet (Apps Script in the sheet calls this).
// GET  → every paint as a sheet row.   POST {rows:[...]} → apply rows edited in the sheet, then return all rows.
// Admin PIN required (x-forge-pin). Last edit wins, per paint; the Forge keeps its daily backup.
import { KEY, SHEET_FIELDS, env, checkPin } from './paints.js';

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const num = (v, d, lo, hi) => { const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) && String(v ?? '').trim() !== '' ? Math.min(hi, Math.max(lo, n)) : d; };
const str = v => String(v ?? '').trim().slice(0, 500);

function clean(row, base) {
  const o = {};
  if ('name' in row) o.name = str(row.name);
  if ('brand' in row) o.brand = str(row.brand);
  if ('line' in row) o.line = str(row.line);
  if ('type' in row) o.type = str(row.type) || base.type || 'Acrylic';
  if ('hex' in row) { const h = str(row.hex).replace(/^#/, ''); if (/^[0-9a-f]{6}$/i.test(h)) o.hex = '#' + h.toLowerCase(); }
  if ('upc' in row) o.upc = str(row.upc).replace(/\D/g, '');
  if ('qty' in row) o.qty = Math.round(num(row.qty, base.qty ?? 1, 0, 999));
  if ('fill' in row) o.fill = Math.round(num(row.fill, base.fill ?? 100, 0, 100));
  if ('size' in row) o.size = num(row.size, base.size ?? 12, 0, 10000);
  if ('unit' in row) o.unit = str(row.unit) || base.unit || 'ml';
  if ('keep' in row) o.keep = Math.round(num(row.keep, 0, 0, 99));
  if ('notes' in row) o.notes = str(row.notes);
  if (o.type) o.air = o.type === 'Air';
  return o;
}
const toRow = p => {
  const r = { id: p.id, mod: p.mod || p.added || 0 };
  SHEET_FIELDS.filter(f => f !== 'air').forEach(f => { r[f] = p[f] ?? ''; });
  return r;
};

export default async function handler(req, res) {
  const E = env();
  if (!E.url || !E.token || !E.pin) return res.status(501).json({ error: 'Sync not configured' });
  res.setHeader('Cache-Control', 'no-store');
  const pinState = await checkPin(req, E);
  if (pinState === 'locked') return res.status(429).json({ error: 'Too many wrong PINs. Try again in 15 minutes.' });
  if (pinState !== 'ok') return res.status(401).json({ error: 'Wrong PIN' });
  const auth = { Authorization: `Bearer ${E.token}` };
  const j = await fetch(`${E.url}/get/${KEY}`, { headers: auth }).then(r => r.json());
  const data = j.result ? JSON.parse(j.result) : { paints: [], palettes: [], portfolio: { themes: [] }, trash: [], updatedAt: 0 };
  data.paints = data.paints || [];
  const now = Date.now();

  if (req.method === 'GET') return res.status(200).json({ at: now, rows: data.paints.map(toRow) });
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  let rows, sheetUrl = '';
  try { const b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {}; rows = b.rows; sheetUrl = typeof b.sheetUrl === 'string' ? b.sheetUrl : ''; if (!Array.isArray(rows)) throw 0; }
  catch { return res.status(400).json({ error: 'Send {rows:[...]}' }); }
  if (rows.length > 5000) return res.status(413).json({ error: 'Too many rows' });

  const byId = new Map(data.paints.map(p => [p.id, p]));
  const binned = new Set((data.trash || []).map(t => t && t.item && t.item.id).filter(Boolean));
  const created = [], skipped = [];
  let changed = 0;
  for (const row of rows) {
    const id = str(row.id), edited = Number(row.editedAt) || now;
    const p = id && byId.get(id);
    if (p) {
      if (edited < (p.mod || 0)) { skipped.push(id); continue; }   // the Forge changed it more recently
      Object.assign(p, clean(row, p));
      p.mod = p.sheetAt = now; changed++;
    } else if (!id && str(row.name)) {
      const base = { line: '', type: 'Acrylic', upc: '', qty: 1, fill: 100, size: 12, unit: 'ml', notes: '', air: false, thin: '', hex: '#808080' };
      const np = Object.assign({ id: uid(), added: now }, base, clean(row, base), { mod: now, sheetAt: now });
      if (!row.hex) np.colorUnknown = true;
      data.paints.push(np); byId.set(np.id, np); created.push({ row: row.row, id: np.id }); changed++;
    } else if (id && binned.has(id)) skipped.push(id);           // deleted in the Forge — stays deleted
  }
  // Remember which Google Sheet is syncing, so Forge Master mode can show an "Open the Google Sheet" button
  let linkChanged = false;
  const m = sheetUrl.match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]{20,}/);
  if (m) { const u = m[0] + '/edit'; data.settings = data.settings || {}; if (data.settings.sheetUrl !== u) { data.settings.sheetUrl = u; linkChanged = true; } }
  if (changed || linkChanged) {
    data.updatedAt = now;
    const body = JSON.stringify(data);
    await fetch(`${E.url}/set/${KEY}`, { method: 'POST', headers: auth, body });
    await fetch(`${E.url}/set/${KEY}:backup:${new Date().toISOString().slice(0, 10)}`, { method: 'POST', headers: auth, body });
  }
  return res.status(200).json({ at: now, changed, created, skipped, rows: data.paints.map(toRow) });
}
