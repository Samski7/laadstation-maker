// geom.js — dunne laag rond manifold-3d (WASM). Werkt in browser én Node.
// Assenstelsel overal in de geometrie: x = links→rechts, y = voor→achter, z = omhoog, mm.
// Elk Manifold-object dat via deze laag ontstaat, wordt bijgehouden en na een build
// met cleanup() vrijgegeven (WASM-geheugen wordt niet automatisch opgeruimd).

let M = null;
const live = [];

export function initGeom(wasm) {
  wasm.setup?.();
  M = wasm.Manifold;
  patch();
  return M;
}

function track(r) { if (r && typeof r.delete === 'function') live.push(r); return r; }

function patch() {
  const P = M.prototype;
  for (const k of ['translate', 'rotate', 'add', 'subtract', 'intersect', 'hull', 'mirror', 'scale']) {
    const f = P[k];
    if (!f || f.__tracked) continue;
    P[k] = function (...a) { return track(f.apply(this, a)); };
    P[k].__tracked = true;
  }
  for (const k of ['cube', 'cylinder', 'hull', 'union', 'sphere']) {
    const f = M[k];
    if (!f || f.__tracked) continue;
    M[k] = function (...a) { return track(f.apply(M, a)); };
    M[k].__tracked = true;
  }
}

/** Geeft alle tussenresultaten vrij. Roep aan nadat meshes zijn uitgelezen. */
export function cleanup() {
  while (live.length) { try { live.pop().delete(); } catch { /* al vrij */ } }
}

export const SEG = 40;

/** As-gealigneerde balk van (x0,y0,z0) tot (x1,y1,z1). */
export function box(x0, x1, y0, y1, z0, z1) {
  return M.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0]);
}

/** Balk met afgeronde verticale ribben (straal r). */
export function rbox(x0, x1, y0, y1, z0, z1, r, seg = SEG) {
  r = Math.max(0.2, Math.min(r, (x1 - x0) / 2 - 0.05, (y1 - y0) / 2 - 0.05));
  const cs = [];
  for (const x of [x0 + r, x1 - r]) for (const y of [y0 + r, y1 - r])
    cs.push(M.cylinder(z1 - z0, r, r, seg).translate([x, y, z0]));
  return M.hull(cs);
}

/** Cilinder met as langs x, gecentreerd op (cx,cy,cz). */
export function cylX(len, r, cx, cy, cz, seg = SEG * 2) {
  return M.cylinder(len, r, r, seg, true).rotate([0, 90, 0]).translate([cx, cy, cz]);
}

/** Verticale cilinder (as langs z). */
export function cylZ(h, r, cx, cy, z0, seg = SEG * 2) {
  return M.cylinder(h, r, r, seg).translate([cx, cy, z0]);
}

/** Vult een (gekanteld) onderdeel op tot op z=0 via een convex omhulsel. */
export function footHull(m) {
  const b = m.boundingBox();
  return M.hull([m, box(b.min[0], b.max[0], b.min[1], b.max[1], 0, 0.5)]);
}

export function union(list) {
  const l = list.filter(Boolean);
  if (!l.length) return null;
  return l.length === 1 ? l[0] : M.union(l);
}

export function bbox(m) { const b = m.boundingBox(); return { min: b.min, max: b.max }; }

/** Mesh-data (Float32 posities + Uint32 indices) voor three.js en export. */
export function meshData(m) {
  const g = m.getMesh();
  const n = g.numProp, vp = g.vertProperties, nv = vp.length / n;
  const pos = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) { pos[i * 3] = vp[i * n]; pos[i * 3 + 1] = vp[i * n + 1]; pos[i * 3 + 2] = vp[i * n + 2]; }
  return { positions: pos, indices: new Uint32Array(g.triVerts) };
}

export function manifold() { return M; }
