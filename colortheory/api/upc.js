// Iron Yeti Paint Forge — barcode lookup
// GET /api/upc?code=5011921026111
// Looks the code up on UPCitemdb (free trial tier, ~100 lookups/day), then Open Products Facts as a fallback.

export default async function handler(req, res) {
  const code = String((req.query && req.query.code) || '').replace(/\D/g, '');
  if (code.length < 6 || code.length > 14) {
    return res.status(400).json({ found: false, error: 'Bad barcode' });
  }

  // 1) UPCitemdb
  try {
    const r = await fetch('https://api.upcitemdb.com/prod/trial/lookup?upc=' + code, {
      headers: { Accept: 'application/json', 'User-Agent': 'IronYetiPaintForge/1.0' }
    });
    if (r.ok) {
      const j = await r.json();
      const it = (j.items || [])[0];
      if (it && it.title) {
        res.setHeader('Cache-Control', 's-maxage=604800');
        return res.status(200).json({
          found: true, code, source: 'upcitemdb',
          title: it.title, brand: it.brand || '', description: it.description || '',
          image: (it.images || [])[0] || null
        });
      }
    }
  } catch (e) { /* fall through */ }

  // 2) Open Products Facts
  try {
    const r = await fetch(`https://world.openproductsfacts.org/api/v2/product/${code}.json`, {
      headers: { 'User-Agent': 'IronYetiPaintForge/1.0' }
    });
    if (r.ok) {
      const j = await r.json();
      const p = j.product;
      if (j.status === 1 && p && (p.product_name || p.generic_name)) {
        res.setHeader('Cache-Control', 's-maxage=604800');
        return res.status(200).json({
          found: true, code, source: 'openproductsfacts',
          title: [p.brands, p.product_name || p.generic_name].filter(Boolean).join(' '),
          brand: p.brands || '', description: '', image: p.image_url || null
        });
      }
    }
  } catch (e) { /* fall through */ }

  return res.status(200).json({ found: false, code });
}
