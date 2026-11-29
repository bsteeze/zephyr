# Iron Yeti Paint Forge — zephyr.guru/colortheory

## Install (copy into the zephyr repo)
- `colortheory/index.html`  → repo root `/colortheory/index.html`  (page lives at https://zephyr.guru/colortheory)
- `api/upc.js`              → repo root `/api/upc.js`     (barcode lookup)
- `api/paints.js`           → repo root `/api/paints.js`  (optional phone ↔ computer sync)

Push to `main`; Vercel deploys it. No environment variables are needed for the page or barcode lookup.

## Optional: shared collection across devices
1. Vercel → zephyr project → Storage → add an **Upstash Redis** (free tier) and connect it to the project.
2. Vercel → Settings → Environment Variables → add `FORGE_PIN` = any PIN you choose. Redeploy.
3. On each phone/computer: Requisition tab → Backups & sync → enter the PIN.

Without this, each device keeps its own copy (use Download/Restore backup to move it).

## Notes
- Camera scanning needs https (zephyr.guru is fine) and camera permission.
- Barcode lookup uses UPCitemdb's free tier (~100 lookups/day), then Open Products Facts.
  Online listings give the name, not the exact color — confirm the color with the 📸 photo picker.
- Starter-library colors are approximate.
