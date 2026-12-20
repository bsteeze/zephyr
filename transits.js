/* Zephyr · Transit Timeline
   Shows where the slow planets (Jupiter → Pluto) touch the natal chart over a
   twelve-month window: orb bars, exact hits (with retrograde passes), sign and
   house ingresses, a detail card, and an overlay on the natal wheel.
   Runs entirely in the browser with the same engine as the natal chart. */
(function () {
  'use strict';
  const ENGINE = window.ZephyrNatalEngine;
  if (!ENGINE) return;

  const DAY = 864e5;
  const STEP_DAYS = 3;       // sample spacing; cubic interpolation recovers exact times
  const PAD_MONTHS = 6;      // look beyond the window so begin/end dates are real
  const ORB = 1.5;           // degrees either side of exact
  const VS = '\uFE0E';       // force text (not emoji) glyphs on iOS

  const TRANSITERS = ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
  const NATAL_POINTS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'asc', 'mc'];
  const GLYPH = { sun: '☉', moon: '☽', mercury: '☿', venus: '♀', mars: '♂', jupiter: '♃', saturn: '♄', uranus: '♅', neptune: '♆', pluto: '♇', asc: 'AC', mc: 'MC' };
  const LABEL = { sun: 'Sun', moon: 'Moon', mercury: 'Mercury', venus: 'Venus', mars: 'Mars', jupiter: 'Jupiter', saturn: 'Saturn', uranus: 'Uranus', neptune: 'Neptune', pluto: 'Pluto', asc: 'Ascendant', mc: 'Midheaven' };
  const ROLE = {
    sun: 'your core identity and vitality', moon: 'your emotional life and sense of home', mercury: 'how you think, learn and talk',
    venus: 'love, pleasure and what you value', mars: 'drive, desire and how you act', jupiter: 'your faith, growth and luck',
    saturn: 'your structures, duties and long work', uranus: 'your need for freedom and originality', neptune: 'your dreams, ideals and intuition',
    pluto: 'your deepest power and capacity to change', asc: 'how you show up and begin things', mc: 'career, reputation and life direction'
  };
  const ASPECTS = [
    { key: 'conjunction', label: 'Conjunction', angle: 0, glyph: '☌', tone: 'fuse' },
    { key: 'sextile', label: 'Sextile', angle: 60, glyph: '⚹', tone: 'easy' },
    { key: 'square', label: 'Square', angle: 90, glyph: '□', tone: 'hard' },
    { key: 'trine', label: 'Trine', angle: 120, glyph: '△', tone: 'easy' },
    { key: 'opposition', label: 'Opposition', angle: 180, glyph: '☍', tone: 'hard' }
  ];
  const TONE_COLOR = { fuse: '#e7b754', easy: '#5db7ff', hard: '#ff6f6f' };
  const SIGNS = [['Aries', '♈'], ['Taurus', '♉'], ['Gemini', '♊'], ['Cancer', '♋'], ['Leo', '♌'], ['Virgo', '♍'], ['Libra', '♎'], ['Scorpio', '♏'], ['Sagittarius', '♐'], ['Capricorn', '♑'], ['Aquarius', '♒'], ['Pisces', '♓']];
  const TRANSIT_READ = {
    jupiter: { verb: 'expands', theme: 'growth, opportunity and confidence', feel: 'Doors tend to open here; the main risk is overdoing it.' },
    saturn: { verb: 'tests and builds on', theme: 'responsibility, limits and earned progress', feel: 'Slow, serious effort pays off; shortcuts usually don’t.' },
    uranus: { verb: 'electrifies', theme: 'change, freedom and sudden insight', feel: 'Expect the unexpected—and a real chance to break an old pattern.' },
    neptune: { verb: 'softens and dissolves', theme: 'imagination, idealism and spiritual longing', feel: 'Inspiration runs high while clarity can run low, so check the facts.' },
    pluto: { verb: 'deepens and transforms', theme: 'power, endings and renewal', feel: 'What no longer fits gets cleared away to make room for something truer.' }
  };
  const ASPECT_READ = {
    conjunction: 'A conjunction fuses the two, so this reads as a new chapter more than a passing mood.',
    sextile: 'A sextile is an opening: helpful, but it rewards you for acting on it.',
    square: 'A square builds friction that asks for a decision or an adjustment.',
    trine: 'A trine flows—support tends to arrive with less effort than usual.',
    opposition: 'An opposition often plays out through other people, showing you what needs balancing.'
  };
  const PASS_READ = n => n <= 1 ? 'It makes one clean pass.'
    : n === 2 ? 'It makes two passes, so the retrograde loop gives you a second look.'
    : n === 3 ? 'It makes three passes: the first introduces the theme, the retrograde pass reworks it, and the last one settles it.'
    : `It makes ${n} passes, a long back-and-forth that keeps returning to the same place.`;
  const EXACT_LABEL = ['Exact', 'Exact again', 'Exact a third time', 'Exact a fourth time', 'Exact a fifth time'];

  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const norm = n => ((n % 360) + 360) % 360;
  const wrap180 = n => { const x = norm(n); return x > 180 ? x - 360 : x; };
  const g = k => (GLYPH[k] || '') + (k === 'asc' || k === 'mc' ? '' : VS);
  const signOf = lon => SIGNS[Math.floor(norm(lon) / 30) % 12];
  const fmtDeg = lon => { const d = norm(lon) % 30; let deg = Math.floor(d), min = Math.round((d - deg) * 60); if (min === 60) { deg++; min = 0; } return `${deg}°${String(min).padStart(2, '0')}′`; };
  const fmtDate = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const fmtTime = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const fmtMonth = t => new Date(t).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)]);
  const addMonths = (t, m) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth() + m, 1).getTime(); };
  const decimal = o => o?.ChartPosition?.Ecliptic?.DecimalDegrees ?? 0;

  const state = { busy: false, wanted: false, natal: null, offset: 0, cache: new Map(), result: null, filter: 'all', selected: null, computing: 0, ingressNote: '' };

  /* ---------- Natal inputs ---------- */
  function natalSnapshot(h, profile) {
    const pts = {};
    NATAL_POINTS.forEach(k => {
      if (k === 'asc') pts[k] = decimal(h.Ascendant);
      else if (k === 'mc') pts[k] = decimal(h.Midheaven);
      else if (h.CelestialBodies?.[k]) pts[k] = decimal(h.CelestialBodies[k]);
    });
    const cusps = (h.Houses || []).map(x => x?.ChartPosition?.StartPosition?.Ecliptic?.DecimalDegrees ?? 0);
    return { pts, cusps, asc: decimal(h.Ascendant), zodiac: profile?.zodiac || 'tropical', name: profile?.name || '', key: JSON.stringify([profile?.year, profile?.month, profile?.day, profile?.hour, profile?.minute, profile?.latitude, profile?.longitude, profile?.houseSystem, profile?.zodiac]) };
  }
  function houseOf(lon, cusps) {
    if (cusps.length !== 12) return null;
    for (let i = 0; i < 12; i++) {
      const a = cusps[i], b = cusps[(i + 1) % 12];
      if (norm(lon - a) < norm(b - a) || norm(b - a) === 0) return i + 1;
    }
    return null;
  }

  /* ---------- Sampling ---------- */
  function skyAt(t, zodiac) {
    const d = new Date(t);
    const origin = new ENGINE.Origin({ year: d.getUTCFullYear(), month: d.getUTCMonth(), date: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(), latitude: 0, longitude: 0 });
    const h = new ENGINE.Horoscope({ origin, houseSystem: 'whole-sign', zodiac, aspectPoints: [], aspectWithPoints: [], aspectTypes: [], language: 'en' });
    return TRANSITERS.map(k => decimal(h.CelestialBodies[k]));
  }
  function sampleRange(t0, t1, zodiac, onProgress) {
    const times = [];
    for (let t = t0; t <= t1 + 1; t += STEP_DAYS * DAY) times.push(t);
    const lons = TRANSITERS.map(() => new Float64Array(times.length));
    let i = 0;
    return new Promise((resolve, reject) => {
      const chunk = () => {
        try {
          const stop = Math.min(times.length, i + 18);
          for (; i < stop; i++) skyAt(times[i], zodiac).forEach((lon, p) => { lons[p][i] = lon; });
          onProgress?.(i / times.length);
          if (i < times.length) setTimeout(chunk, 0); else resolve({ times, lons });
        } catch (err) { reject(err); }
      };
      chunk();
    });
  }

  // Root of a function sampled at times[], between index i and i+1, using a
  // cubic through the neighbouring samples (falls back to linear at the edges).
  function rootBetween(times, vals, i) {
    const n = vals.length;
    const j0 = Math.max(0, Math.min(n - 4, i - 1));
    const xs = [0, 1, 2, 3].map(k => j0 + k), ys = xs.map(k => vals[k]);
    const smooth = ys.every(v => Math.abs(v) < 20);
    const f = x => {
      if (!smooth) return vals[i] + (vals[i + 1] - vals[i]) * (x - i);
      let s = 0;
      for (let a = 0; a < 4; a++) { let w = ys[a]; for (let b = 0; b < 4; b++) if (b !== a) w *= (x - xs[b]) / (xs[a] - xs[b]); s += w; }
      return s;
    };
    let lo = i, hi = i + 1, flo = f(lo);
    for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2, fm = f(mid); if ((fm < 0) === (flo < 0)) { lo = mid; flo = fm; } else hi = mid; }
    const x = (lo + hi) / 2;
    return times[i] + (x - i) * (times[i + 1] - times[i]);
  }
  const speedAt = (lons, i) => wrap180(lons[Math.min(lons.length - 1, i + 1)] - lons[Math.max(0, i - 1)]);
  function lonAt(times, lons, t) {
    const i = Math.max(0, Math.min(times.length - 2, Math.floor((t - times[0]) / (times[1] - times[0]))));
    const f = (t - times[i]) / (times[i + 1] - times[i]);
    return norm(lons[i] + wrap180(lons[i + 1] - lons[i]) * f);
  }

  /* ---------- Transit search ---------- */
  function findTransits(sample, natal, win) {
    const { times, lons } = sample, out = [];
    TRANSITERS.forEach((tk, p) => {
      const L = lons[p];
      NATAL_POINTS.forEach(nk => {
        if (natal.pts[nk] == null) return;
        ASPECTS.forEach(asp => {
          const targets = asp.angle === 0 || asp.angle === 180 ? [norm(natal.pts[nk] + asp.angle)] : [norm(natal.pts[nk] + asp.angle), norm(natal.pts[nk] - asp.angle)];
          const intervals = [], hits = [];
          targets.forEach(target => {
            const d = Array.from(L, v => wrap180(v - target));
            for (let i = 0; i < d.length - 1; i++) {
              if (Math.abs(d[i]) < 15 && Math.abs(d[i + 1]) < 15 && (d[i] === 0 || (d[i] < 0) !== (d[i + 1] < 0))) {
                const t = rootBetween(times, d, i);
                hits.push({ t, retro: speedAt(L, i) < 0, lon: lonAt(times, L, t) });
              }
            }
            let start = null;
            for (let i = 0; i < d.length; i++) {
              const inside = Math.abs(d[i]) <= ORB;
              if (inside && start === null) {
                if (i === 0) start = { t: times[0], open: true };
                else { const sgn = d[i - 1] > 0 ? 1 : -1; start = { t: rootBetween(times, d.map(v => v - sgn * ORB), i - 1), open: false }; }
              } else if (!inside && start !== null) {
                const sgn = d[i] > 0 ? 1 : -1;
                intervals.push({ start: start.t, startOpen: start.open, end: rootBetween(times, d.map(v => v - sgn * ORB), i - 1), endOpen: false });
                start = null;
              }
            }
            if (start !== null) intervals.push({ start: start.t, startOpen: start.open, end: times[times.length - 1], endOpen: true });
          });
          const visible = intervals.filter(iv => iv.end > win.start && iv.start < win.end);
          if (!visible.length) return;
          intervals.sort((a, b) => a.start - b.start); hits.sort((a, b) => a.t - b.t);
          // A "transit" is the connected run of orb windows that touch this year
          const first = visible[0].start, last = visible[visible.length - 1].end;
          const runHits = hits.filter(h => h.t >= first - DAY && h.t <= last + DAY);
          out.push({
            id: `${tk}-${asp.key}-${nk}`, transit: tk, point: nk, aspect: asp,
            intervals: visible, begins: visible[0], ends: visible[visible.length - 1], hits: runHits,
            sortT: Math.max(win.start, visible[0].start)
          });
        });
      });
    });
    const order = Object.fromEntries(TRANSITERS.map((k, i) => [k, i]));
    return out.sort((a, b) => a.sortT - b.sortT || order[b.transit] - order[a.transit]);
  }
  function findIngresses(sample, natal, win) {
    const { times, lons } = sample, out = [];
    TRANSITERS.forEach((tk, p) => {
      const L = lons[p];
      for (let i = 0; i < L.length - 1; i++) {
        if (times[i + 1] < win.start || times[i] > win.end) continue;
        const retro = speedAt(L, i) < 0;
        const s0 = Math.floor(L[i] / 30), s1 = Math.floor(L[i + 1] / 30);
        if (s0 !== s1) {
          const boundary = retro ? s0 * 30 : s1 * 30;
          const d = Array.from(L, v => wrap180(v - boundary));
          const t = rootBetween(times, d, i);
          if (t >= win.start && t < win.end) out.push({ kind: 'sign', planet: tk, t, retro, sign: SIGNS[s1 % 12] });
        }
        const h0 = houseOf(L[i], natal.cusps), h1 = houseOf(L[i + 1], natal.cusps);
        if (h0 && h1 && h0 !== h1) {
          const cusp = natal.cusps[(retro ? h0 : h1) - 1];
          const d = Array.from(L, v => wrap180(v - cusp));
          const t = rootBetween(times, d, i);
          if (t >= win.start && t < win.end) out.push({ kind: 'house', planet: tk, t, retro, house: h1 });
        }
      }
    });
    return out.sort((a, b) => a.t - b.t);
  }

  async function compute() {
    if (!state.natal) return;
    const now = Date.now();
    const baseStart = addMonths(new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1).getTime(), 0);
    const win = { start: addMonths(baseStart, state.offset * 12), end: addMonths(baseStart, state.offset * 12 + 12) };
    const key = state.natal.key + '|' + win.start;
    if (state.cache.has(key)) { state.result = state.cache.get(key); render(); return; }
    const run = ++state.computing;
    state.result = null; state.busy = true; render(0);
    try {
      const sample = await sampleRange(addMonths(win.start, -PAD_MONTHS), addMonths(win.end, PAD_MONTHS), state.natal.zodiac, f => { if (run === state.computing) setProgress(f); });
      if (run !== state.computing) return;
      const result = { win, sample, transits: findTransits(sample, state.natal, win), ingresses: findIngresses(sample, state.natal, win) };
      state.cache.set(key, result); state.result = result; render();
    } catch (err) {
      console.error(err);
      if (run === state.computing) board().innerHTML = `<div class="tr-empty"><b>Transits couldn’t be calculated.</b><span>${esc(err?.message || 'Try regenerating the chart.')}</span></div>`;
    } finally { if (run === state.computing) state.busy = false; }
  }

  /* ---------- Rendering ---------- */
  const board = () => $('#natalTransitBoard');
  const pct = (t, win) => Math.max(0, Math.min(100, (t - win.start) / (win.end - win.start) * 100));
  function setProgress(f) { const bar = $('.tr-progress i', board()); if (bar) bar.style.width = `${Math.round(f * 100)}%`; }

  function monthTicks(win) {
    const ticks = []; for (let m = 0; m < 12; m++) { const t = addMonths(win.start, m); ticks.push({ t, x: pct(t, win), label: new Date(t).toLocaleDateString('en-US', { month: 'short' }), year: new Date(t).getMonth() === 0 ? new Date(t).getFullYear() : null }); }
    return ticks;
  }
  function trackBase(win, ticks) {
    const now = Date.now();
    return ticks.map(k => `<i class="tr-tick" style="left:${k.x}%"></i>`).join('') + (now > win.start && now < win.end ? `<i class="tr-today" style="left:${pct(now, win)}%"></i>` : '');
  }

  function render(progress) {
    const el = board(); if (!el) return;
    if (!state.natal) { el.innerHTML = '<div class="tr-empty"><b>Create your chart first.</b><span>Transits are measured against your birth chart.</span></div>'; return; }
    if (!state.result) {
      el.innerHTML = `<div class="tr-loading"><span>Tracking the slow planets across your chart…</span><div class="tr-progress"><i style="width:${Math.round((progress || 0) * 100)}%"></i></div></div>`;
      return;
    }
    const { win, transits, ingresses } = state.result;
    const ticks = monthTicks(win);
    const counts = Object.fromEntries(TRANSITERS.map(k => [k, transits.filter(x => x.transit === k).length]));
    const list = transits.filter(x => state.filter === 'all' || x.transit === state.filter);
    const ingr = ingresses.filter(x => state.filter === 'all' || x.planet === state.filter);
    const rangeLabel = `${fmtMonth(win.start)} – ${fmtMonth(addMonths(win.end, -1))}`;

    const head = `
      <div class="tr-toolbar">
        <div class="tr-range" role="group" aria-label="Time window">
          <button type="button" data-tr-shift="-1" aria-label="Previous twelve months">‹</button>
          <strong>${esc(rangeLabel)}</strong>
          <button type="button" data-tr-shift="1" aria-label="Next twelve months">›</button>
          ${state.offset ? '<button type="button" class="tr-now" data-tr-shift="0">This year</button>' : ''}
        </div>
        <div class="tr-filters" role="group" aria-label="Filter by planet">
          <button type="button" data-tr-filter="all" class="${state.filter === 'all' ? 'active' : ''}">All <small>${transits.length}</small></button>
          ${TRANSITERS.map(k => `<button type="button" data-tr-filter="${k}" class="${state.filter === k ? 'active' : ''}" ${counts[k] ? '' : 'disabled'}><b>${g(k)}</b>${LABEL[k]} <small>${counts[k]}</small></button>`).join('')}
        </div>
      </div>
      <div class="tr-legend"><span><i class="fuse"></i>Conjunction</span><span><i class="easy"></i>Trine · Sextile</span><span><i class="hard"></i>Square · Opposition</span><span><i class="dot"></i>Exact</span><span><b>R</b>Retrograde</span></div>`;

    const months = `<div class="tr-row tr-months"><div class="tr-label"></div><div class="tr-track">${ticks.map((k, i) => `<span style="left:${k.x}%"><em>${esc(k.label)}</em><b>${esc(k.label[0])}</b>${k.year ? `<small>${k.year}</small>` : ''}</span>`).join('')}</div></div>`;

    const byPlanet = TRANSITERS.filter(k => state.filter === 'all' || state.filter === k).map(k => {
      const items = ingr.filter(x => x.planet === k);
      if (!items.length) return '';
      const signN = items.filter(x => x.kind === 'sign').length, houseN = items.length - signN;
      const sub = [signN ? `${signN} sign` : '', houseN ? `${houseN} house` : ''].filter(Boolean).join(' · ');
      return `<div class="tr-row tr-ingress-row"><div class="tr-label"><b class="tr-g">${g(k)}</b><span><strong>${LABEL[k]}</strong><small>${sub} ingress${items.length > 1 ? 'es' : ''}</small></span></div>
        <div class="tr-track">${trackBase(win, ticks)}${items.map(x => {
          const text = x.kind === 'sign' ? x.sign[1] + VS : x.house;
          const note = x.kind === 'sign' ? `${LABEL[k]} enters ${x.sign[0]}` : `${LABEL[k]} enters your ${ordinal(x.house)} house`;
          return `<button type="button" class="tr-tag ${x.kind}${x.retro ? ' retro' : ''}" style="left:${pct(x.t, win)}%" data-tr-note="${esc(`${note} · ${fmtDate(x.t)}${x.retro ? ' (retrograde)' : ''}`)}" aria-label="${esc(note)}">${esc(text)}${x.retro ? '<sup>R</sup>' : ''}</button>`;
        }).join('')}</div></div>`;
    }).join('');

    const rows = list.map(x => {
      const open = state.selected === x.id, col = TONE_COLOR[x.aspect.tone];
      const bars = x.intervals.map(iv => `<i class="tr-bar ${x.aspect.tone}${iv.start < win.start ? ' cut-l' : ''}${iv.end > win.end ? ' cut-r' : ''}" style="left:${pct(iv.start, win)}%;width:${Math.max(.6, pct(iv.end, win) - pct(iv.start, win))}%"></i>`).join('');
      const dots = x.hits.filter(h => h.t >= win.start && h.t < win.end).map(h => `<i class="tr-dot ${x.aspect.tone}${h.retro ? ' retro' : ''}" style="left:${pct(h.t, win)}%" title="${esc(fmtDate(h.t))}">${x.aspect.glyph}${VS}</i>`).join('');
      return `<div class="tr-row tr-aspect-row${open ? ' open' : ''}" data-tr-id="${x.id}" style="--tone:${col}">
        <button type="button" class="tr-hit" aria-expanded="${open}" aria-controls="tr-d-${x.id}">
          <span class="tr-label"><b class="tr-g">${g(x.transit)}</b><i class="tr-chip ${x.aspect.tone}">${x.aspect.glyph}${VS}</i><b class="tr-g pt">${g(x.point)}</b>
            <span><strong>${LABEL[x.transit]} ${x.aspect.label.toLowerCase()} ${LABEL[x.point]}</strong>${x.hits.length > 1 ? `<small>exact ${x.hits.length}×</small>` : x.hits.length ? '' : '<small>near miss · never quite exact</small>'}</span></span>
          <span class="tr-track">${trackBase(win, ticks)}${bars}${dots}</span>
        </button>
        ${open ? detail(x) : ''}
      </div>`;
    }).join('');

    el.innerHTML = head + `<div class="tr-grid">${months}
      ${byPlanet ? `<div class="tr-group"><span>Ingresses</span><small>Glyph = new sign · number = your house</small></div>${byPlanet}<p class="tr-note" aria-live="polite">${esc(state.ingressNote || 'Tap a marker for its date.')}</p>` : ''}
      <div class="tr-group"><span>Aspects to your chart</span><small>Within ${ORB}° of exact</small></div>
      ${rows || `<div class="tr-empty"><b>A quiet stretch.</b><span>No slow-planet aspects to your chart in this window.</span></div>`}
    </div>`;
  }

  function detail(x) {
    const nat = state.natal, s = state.result.sample, hit0 = x.hits.find(h => h.t >= state.result.win.start) || x.hits[0];
    const focusT = hit0 ? hit0.t : (x.begins.start + x.ends.end) / 2;
    const tLon = hit0 ? hit0.lon : lonAt(s.times, s.lons[TRANSITERS.indexOf(x.transit)], focusT);
    const house = houseOf(tLon, nat.cusps);
    const pLon = nat.pts[x.point];
    const r = TRANSIT_READ[x.transit];
    const begin = x.begins.startOpen ? `Before ${fmtMonth(x.begins.start)}` : fmtDate(x.begins.start);
    const end = x.ends.endOpen ? `After ${fmtMonth(x.ends.end)}` : fmtDate(x.ends.end);
    const facts = [['Begins', begin], ['Ends', end]].concat(x.hits.map((h, i) => [EXACT_LABEL[i] || `Exact (${i + 1})`, `${fmtDate(h.t)} · ${fmtTime(h.t)}`, h.retro]));
    const read = `Transiting ${LABEL[x.transit]} ${r.verb} your ${LABEL[x.point]}—${ROLE[x.point]}—bringing themes of ${r.theme}. ${ASPECT_READ[x.aspect.key]} ${r.feel} ${PASS_READ(x.hits.length)}`;
    return `<div class="tr-detail" id="tr-d-${x.id}">
      <div class="tr-pills"><span class="tr-pill ${x.aspect.tone}">${x.aspect.glyph}${VS} ${x.aspect.label}</span>${x.hits.length ? `<span class="tr-pill">${x.hits.length} pass${x.hits.length > 1 ? 'es' : ''}</span>` : '<span class="tr-pill">Near miss</span>'}</div>
      <h3>${LABEL[x.transit]} ${x.aspect.label.toLowerCase()} your ${LABEL[x.point]}</h3>
      <p class="tr-sub">Transit ${LABEL[x.transit]} · ${signOf(tLon)[0]} → ${LABEL[x.point]} ${fmtDeg(pLon)} ${signOf(pLon)[0]}${house ? ` · in your ${ordinal(house)} house` : ''}</p>
      <div class="tr-facts">${facts.map(f => `<div><span>${esc(f[0])}</span><strong>${esc(f[1])}${f[2] ? ' <sup>R</sup>' : ''}</strong></div>`).join('')}</div>
      <p class="tr-read">${esc(read)}</p>
      <button type="button" class="tr-map-btn" data-tr-map>See it on the map</button>
    </div>`;
  }

  /* ---------- Wheel overlay ---------- */
  const SVGNS = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs) => { const n = document.createElementNS(SVGNS, tag); Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, v)); return n; };
  const polar = (r, deg) => { const a = (deg - 90) * Math.PI / 180; return [400 + r * Math.cos(a), 400 + r * Math.sin(a)]; };
  const angleFor = lon => norm(270 - (lon - state.natal.asc));
  function overlayData() {
    const x = state.result?.transits.find(t => t.id === state.selected); if (!x) return null;
    const s = state.result.sample, hit0 = x.hits.find(h => h.t >= state.result.win.start) || x.hits[0];
    const t = hit0 ? hit0.t : (x.begins.start + x.ends.end) / 2;
    return { x, t, lon: hit0 ? hit0.lon : lonAt(s.times, s.lons[TRANSITERS.indexOf(x.transit)], t) };
  }
  function drawOverlay() {
    const chart = $('#natalChart'); if (!chart) return;
    chart.querySelector('#natalTransitOverlay')?.remove();
    const data = state.natal && overlayData(); if (!data) return;
    const { x, lon } = data, col = TONE_COLOR[x.aspect.tone];
    const grp = mk('g', { id: 'natalTransitOverlay', class: 'tr-overlay', 'pointer-events': 'none' });
    let target;
    const pg = chart.querySelector(`g[data-planet="${x.point}"] circle`);
    if (pg) target = [Number(pg.getAttribute('cx')), Number(pg.getAttribute('cy'))];
    else target = polar(235, angleFor(state.natal.pts[x.point]));
    const pos = polar(268, angleFor(lon));
    grp.appendChild(mk('line', { x1: pos[0], y1: pos[1], x2: target[0], y2: target[1], stroke: col, 'stroke-width': 2.2, 'stroke-dasharray': '6 5', opacity: .95 }));
    grp.appendChild(mk('circle', { cx: target[0], cy: target[1], r: 23, fill: 'none', stroke: col, 'stroke-width': 2, class: 'tr-pulse' }));
    grp.appendChild(mk('circle', { cx: pos[0], cy: pos[1], r: 17, fill: '#0b1630', stroke: col, 'stroke-width': 2.4 }));
    const txt = mk('text', { x: pos[0], y: pos[1] + 1, fill: '#fff4cf', 'font-size': 18, 'text-anchor': 'middle', 'dominant-baseline': 'middle' });
    txt.textContent = g(x.transit); grp.appendChild(txt);
    const tag = mk('text', { x: pos[0], y: pos[1] - 24, fill: col, 'font-size': 9, 'font-weight': 900, 'letter-spacing': 1.2, 'text-anchor': 'middle' });
    tag.textContent = 'TRANSIT'; grp.appendChild(tag);
    chart.appendChild(grp);
    const label = $('#natalObservingLabel');
    if (label) label.textContent = `Transit · ${LABEL[x.transit]} ${x.aspect.label.toLowerCase()} ${LABEL[x.point]} · ${fmtDate(data.t)}`;
  }
  function watchChart() {
    const chart = $('#natalChart'); if (!chart || chart.dataset.trWatch) return;
    chart.dataset.trWatch = '1';
    new MutationObserver(() => { if (state.selected && !chart.querySelector('#natalTransitOverlay')) drawOverlay(); }).observe(chart, { childList: true });
  }

  /* ---------- Events ---------- */
  function select(id) {
    state.selected = state.selected === id ? null : id;
    render(); drawOverlay();
    if (state.selected) $(`[data-tr-id="${state.selected}"]`, board())?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function bind() {
    const el = board(); if (!el || el.dataset.bound) return;
    el.dataset.bound = '1';
    el.addEventListener('click', e => {
      const shift = e.target.closest('[data-tr-shift]');
      if (shift) { const v = Number(shift.dataset.trShift); state.offset = v === 0 ? 0 : state.offset + v; state.selected = null; state.ingressNote = ''; drawOverlay(); compute(); return; }
      const filt = e.target.closest('[data-tr-filter]');
      if (filt) { state.filter = filt.dataset.trFilter; render(); return; }
      const tag = e.target.closest('[data-tr-note]');
      if (tag) { state.ingressNote = tag.dataset.trNote; const n = $('.tr-note', el); if (n) n.textContent = state.ingressNote; el.querySelectorAll('.tr-tag.on').forEach(b => b.classList.remove('on')); tag.classList.add('on'); return; }
      if (e.target.closest('[data-tr-map]')) { ($('.natal-chart-stage') || $('#natalChart'))?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      const hit = e.target.closest('.tr-hit');
      if (hit) select(hit.closest('[data-tr-id]').dataset.trId);
    });
  }
  function onChart(detail) {
    if (!detail?.horoscope) return;
    const snap = natalSnapshot(detail.horoscope, detail.profile);
    const changed = !state.natal || state.natal.key !== snap.key;
    state.natal = snap;
    if (changed) { state.selected = null; state.result = null; state.offset = 0; state.ingressNote = ''; }
    watchChart();
    if (state.wanted || state.result || isNear()) compute(); else render();
    drawOverlay();
  }
  function isNear() { const p = $('#natalTransitsSection'); if (!p || $('#natalApp')?.hidden) return false; const r = p.getBoundingClientRect(); return r.top < innerHeight + 700 && r.bottom > -700; }
  function init() {
    bind(); render();
    const panel = $('#natalTransitsSection');
    if (panel && 'IntersectionObserver' in window) {
      new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { state.wanted = true; if (state.natal && !state.result && !state.busy) compute(); } }, { rootMargin: '700px 0px' }).observe(panel);
    }
    document.querySelector('[data-natal-section="transits"]')?.addEventListener('click', () => { state.wanted = true; if (state.natal && !state.result) compute(); });
    addEventListener('zephyr:natal-chart', e => onChart(e.detail));
    if (window.ZephyrNatalState) onChart(window.ZephyrNatalState);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
