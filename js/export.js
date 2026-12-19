// export.js — STL en 3MF schrijven, en bestanden aanbieden om te downloaden.
// Geen externe afhankelijkheden behalve een zip-functie (fflate.zipSync) voor 3MF.

/** Binaire STL van één of meer delen (elk deel op zijn offset geplaatst). */
export function toSTL(parts) {
  let n = 0;
  for (const p of parts) n += p.mesh.indices.length / 3;
  const buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
  const head = 'laadstation-maker';
  for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
  dv.setUint32(80, n, true);
  let o = 84;
  for (const p of parts) {
    const { positions: P, indices: I } = p.mesh;
    const [ox, oy] = p.offset || [0, 0];
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      for (const v of [nx / l, ny / l, nz / l]) { dv.setFloat32(o, v, true); o += 4; }
      for (const k of [a, b, c]) {
        dv.setFloat32(o, P[k] + ox, true); dv.setFloat32(o + 4, P[k + 1] + oy, true); dv.setFloat32(o + 8, P[k + 2], true); o += 12;
      }
      o += 2;
    }
  }
  return new Uint8Array(buf);
}

/** 3MF (zip) met één object per deel. zipSync = fflate.zipSync. */
export function to3MF(parts, zipSync, title = 'Laadstation') {
  const enc = new TextEncoder();
  const f = v => +v.toFixed(3);
  let objs = '', items = '';
  parts.forEach((p, i) => {
    const { positions: P, indices: I } = p.mesh;
    const vs = [], ts = [];
    for (let k = 0; k < P.length; k += 3) vs.push(`<vertex x="${f(P[k])}" y="${f(P[k + 1])}" z="${f(P[k + 2])}"/>`);
    for (let k = 0; k < I.length; k += 3) ts.push(`<triangle v1="${I[k]}" v2="${I[k + 1]}" v3="${I[k + 2]}"/>`);
    objs += `<object id="${i + 1}" type="model" name="${esc(p.name)}"><mesh><vertices>${vs.join('')}</vertices><triangles>${ts.join('')}</triangles></mesh></object>`;
    const [ox, oy] = p.offset || [0, 0];
    items += `<item objectid="${i + 1}" transform="1 0 0 0 1 0 0 0 1 ${f(ox)} ${f(oy)} 0"/>`;
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="nl-BE" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Title">${esc(title)}</metadata><metadata name="Application">laadstation-maker</metadata>
<resources>${objs}</resources><build>${items}</build></model>`;
  const types = `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;
  return zipSync({
    '[Content_Types].xml': enc.encode(types),
    '_rels/.rels': enc.encode(rels),
    '3D/3dmodel.model': enc.encode(model),
  }, { level: 6 });
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

/**
 * Bied een bestand aan. In een Claude-artifact via de downloads-capability,
 * anders via een gewone <a download>. Geeft 'saved' | 'declined' | 'error:<code>' terug.
 */
export async function saveFile(filename, data) {
  try {
    const dl = window.claude?.use ? await window.claude.use('downloads') : null;
    if (dl) {
      try { await dl.save({ filename, data: new Blob([data]) }); return 'saved'; }
      catch (e) { return e?.code === 'declined' ? 'declined' : 'error:' + (e?.code || 'onbekend'); }
    }
  } catch { /* geen claude-runtime: val terug op gewone download */ }
  const url = URL.createObjectURL(new Blob([data]));
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2000);
  return 'saved';
}
