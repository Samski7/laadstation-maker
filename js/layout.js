// layout.js — zet modules naast elkaar, maakt de bodemplaat, trekt kabelgroeven door
// en levert het eindresultaat: printbare delen + data voor de 3D-preview.
//
// buildDesign(state) → {
//   parts:   [{ name, mesh:{positions,indices}, size:[x,y,z], offset:[x,y] }]   (1 deel bij compact/rij, n bij los)
//   items:   [{ uid, name, kind, dev, proxy (in wereldcoördinaten), notes, offset }]
//   size:    [x,y,z] van het geheel,  fits: past op het printbed?,  warnings: [string]
// }

import { box, rbox, union, bbox, meshData, cleanup } from './geom.js';
import { MODULES, autoModule, paramDefaults } from './modules.js';
import { resolve } from './devices.js';

export const GLOBAL_DEFAULTS = {
  plate: 12,          // dikte bodemplaat (de kabelgroeven zitten hierin)
  wall: 3,            // wanddikte vakken
  clear: 1,           // speling rond elk toestel
  groove: [10, 7],    // breedte × hoogte kabelgroef onderaan
  gap: 3,             // ruimte tussen modules
  layout: 'compact',  // compact | row | separate
  bed: [220, 220],
  printer: 'ender-3',
};

/** Bouwt één module in lokale coördinaten en normaliseert naar (0,0). */
function makeModule(item, G) {
  const dev = resolve(item);
  if (!dev) return null;
  const kind = item.module && MODULES[item.module] ? item.module : autoModule(dev);
  const p = { ...paramDefaults(kind, dev), ...(item.params || {}) };
  const r = MODULES[kind].build(dev, p, G);
  const u = union(r.pos);
  const b = bbox(u);
  const m = 2;                                     // rand rond de module op de bodemplaat
  const ox = -b.min[0] + m, oy = -b.min[1] + m;
  return {
    item, dev, kind, p, r,
    w: b.max[0] - b.min[0] + 2 * m,
    d: b.max[1] - b.min[1] + 2 * m,
    h: b.max[2],
    ox, oy,                                         // lokale → module-coördinaten
    row: MODULES[kind].row,
  };
}

/** Verdeelt modules over een voorste en achterste rij (hoge docks achteraan). */
function arrangeCompact(mods, gap) {
  const back = mods.filter(m => m.row === 'back');
  const rest = mods.filter(m => m.row !== 'back').sort((a, b) => b.w - a.w);
  const front = [];
  const width = list => list.reduce((s, m) => s + m.w, 0) + gap * Math.max(0, list.length - 1);
  for (const m of rest) {
    if (m.row === 'front' || !back.length) { front.push(m); continue; }
    (width(back) <= width(front) ? back : front).push(m);
  }
  if (!front.length) return arrangeRow(back, gap);
  if (!back.length) return arrangeRow(front, gap);
  const fd = Math.max(...front.map(m => m.d));
  let x = 0;
  for (const m of front) { m.x = x; m.y = 0; x += m.w + gap; }
  x = 0;
  for (const m of back) { m.x = x; m.y = fd + gap; x += m.w + gap; }
  return mods;
}
function arrangeRow(mods, gap) {
  let x = 0;
  for (const m of mods) { m.x = x; m.y = 0; x += m.w + gap; }
  return mods;
}

const T = (m, dx, dy) => m.translate([dx, dy, 0]);

/** Maakt het solide lichaam voor een set modules die op één bodemplaat staan. */
function solidFor(mods, G, rect) {
  const [X0, Y0, X1, Y1] = rect;
  const pos = [rbox(X0, X1, Y0, Y1, 0, G.plate, 6)];
  const cuts = [];
  for (const m of mods) {
    const dx = m.x + m.ox, dy = m.y + m.oy;
    for (const q of m.r.pos) pos.push(T(q, dx, dy));
    for (const q of m.r.cuts) cuts.push(T(q, dx, dy));
    for (const g of m.r.grooves) {
      const gx = g.x + dx, gy = g.y + dy;
      const [gw, gh] = G.groove;
      if (g.h > gh) {
        // hoge holte (bv. stekker onder een dock) enkel onder de module zelf, daarna gewone groef
        cuts.push(box(gx - g.w / 2, gx + g.w / 2, gy, m.y + m.d - 3, -1, g.h));
        cuts.push(box(gx - gw / 2, gx + gw / 2, gy, Y1 + 1, -1, gh));
      } else {
        cuts.push(box(gx - g.w / 2, gx + g.w / 2, gy - 5, Y1 + 1, -1, g.h));
      }
    }
  }
  let body = union(pos);
  if (cuts.length) body = body.subtract(union(cuts));
  return body;
}

function proxyWorld(m) {
  const dx = m.x + m.ox, dy = m.y + m.oy;
  const P = JSON.parse(JSON.stringify(m.r.proxy));
  const add = a => a && [a[0] + dx, a[1] + dy, a[2]];
  if (P.origin) P.origin = add(P.origin);
  if (P.center) P.center = add(P.center);
  if (P.port && !P.origin) P.port = add(P.port);
  return P;
}

export function buildDesign(state) {
  const G = { ...GLOBAL_DEFAULTS, ...(state.global || {}) };
  const warnings = [];
  try {
    const mods = [];
    for (const it of state.items || []) {
      const m = makeModule(it, G);
      if (!m) { warnings.push(`Onbekend toestel: ${it.deviceId}`); continue; }
      if (!m.dev.verified) warnings.push(`${m.dev.name}: maten nog niet geverifieerd — meet na.`);
      mods.push(m);
    }
    if (!mods.length) return { parts: [], items: [], size: [0, 0, 0], fits: true, warnings };

    if (G.layout === 'compact') arrangeCompact(mods, G.gap);
    else if (G.layout === 'row') arrangeRow(mods, G.gap);
    else arrangeRow(mods, 12);

    const parts = [];
    if (G.layout === 'separate') {
      for (const m of mods) {
        const sx = m.x, sy = m.y;
        m.x = 0; m.y = 0;                                   // elk deel in zijn eigen oorsprong bouwen
        const body = solidFor([m], G, [0, 0, m.w, m.d]);
        m.x = sx; m.y = sy;
        const b = bbox(body);
        parts.push({ name: m.dev.name, mesh: meshData(body), size: sub(b.max, b.min), offset: [m.x, m.y] });
      }
    } else {
      const X1 = Math.max(...mods.map(m => m.x + m.w)), Y1 = Math.max(...mods.map(m => m.y + m.d));
      const body = solidFor(mods, G, [0, 0, X1, Y1]);
      const b = bbox(body);
      parts.push({ name: 'laadstation', mesh: meshData(body), size: sub(b.max, b.min), offset: [0, 0] });
    }
    const items = mods.map(m => ({
      uid: m.item.uid, name: m.dev.name, kind: m.kind, cat: m.dev.cat, dev: m.dev, params: m.p,
      proxy: proxyWorld(m), notes: m.r.notes, offset: [m.x, m.y],
    }));
    const size = G.layout === 'separate'
      ? [Math.max(...parts.map(p => p.size[0])), Math.max(...parts.map(p => p.size[1])), Math.max(...parts.map(p => p.size[2]))]
      : parts[0].size;
    const fits = parts.every(p => fitsBed(p.size, G.bed));
    if (!fits) warnings.unshift(G.layout === 'separate'
      ? 'Een module is groter dan je printbed.'
      : 'Past niet op je printbed: kies "Losse modules" of een andere indeling.');
    return { parts, items, size, fits, warnings, G };
  } finally {
    cleanup();
  }
}

const sub = (a, b) => a.map((v, i) => +(v - b[i]).toFixed(1));
/** Past een onderdeel op het bed, eventueel 90° gedraaid (5 mm marge)? */
export function fitsBed(s, bed) {
  const [bx, by] = bed, m = 5;
  return (s[0] <= bx - m && s[1] <= by - m) || (s[1] <= bx - m && s[0] <= by - m);
}
