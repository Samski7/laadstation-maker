// tools/build-all.mjs — rooktest zonder browser.
// Bouwt elk toestel uit data/devices.json in elke toegestane module + de voorbeeldsets
// uit data/presets.json, controleert dat de geometrie geldig is en schrijft STL's naar out/.
//
//   npm install            (eenmalig: manifold-3d, fflate)
//   node tools/build-all.mjs            → alle toestellen, korte samenvatting
//   node tools/build-all.mjs --stl      → schrijft ook STL's naar out/
//   node tools/build-all.mjs jbl        → alleen toestellen waarvan de id "jbl" bevat
//
// Gebruik dit na ELKE wijziging aan modules.js, layout.js of devices.json.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import Module from 'manifold-3d';
import { initGeom } from '../js/geom.js';
import { setDB, resolve } from '../js/devices.js';
import { buildDesign } from '../js/layout.js';
import { allowedModules } from '../js/modules.js';
import { toSTL } from '../js/export.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const writeStl = args.includes('--stl');
const filter = args.find(a => !a.startsWith('--')) || '';

initGeom(await Module());
const db = JSON.parse(readFileSync(join(root, 'data/devices.json'), 'utf8'));
setDB(db);
const presets = JSON.parse(readFileSync(join(root, 'data/presets.json'), 'utf8'));
if (writeStl) mkdirSync(join(root, 'out'), { recursive: true });

let ok = 0, bad = 0;
const check = (label, res) => {
  const p = res.parts[0];
  const good = p && p.mesh.indices.length > 0 && p.size.every(v => v > 0);
  if (good) ok++; else bad++;
  console.log(`${good ? '✓' : '✗'} ${label.padEnd(58)} ${p ? p.size.join(' × ') + ' mm' : 'GEEN GEOMETRIE'}${res.fits ? '' : '  (te groot voor bed)'}`);
  if (good && writeStl) writeFileSync(join(root, 'out', label.replace(/[^\w.-]+/g, '_') + '.stl'), Buffer.from(toSTL(res.parts)));
};

for (const d of db.devices.filter(d => d.id.includes(filter))) {
  const dev = resolve({ deviceId: d.id, case: 'none' });
  for (const kind of allowedModules(dev)) {
    const res = buildDesign({ global: { layout: 'compact' }, items: [{ uid: 'x', deviceId: d.id, case: 'none', module: kind }] });
    check(`${d.id} [${kind}]`, res);
  }
}
if (!filter) for (const pr of presets.presets) check(`preset: ${pr.name}`, buildDesign(pr.state));

console.log(`\n${ok} geslaagd, ${bad} mislukt`);
process.exit(bad ? 1 : 0);
