// devices.js — toestellendatabase laden en een "item" (keuze van de gebruiker) omzetten
// naar een toestel met effectieve maten (inclusief hoesje).

export const CASES = {
  none:   { label: 'Geen hoesje',            add: [0, 0, 0],     front: 0 },
  thin:   { label: 'Dun hoesje (~1,2 mm)',   add: [2.4, 2.4, 2.4], front: 1.2 },
  normal: { label: 'Gewoon hoesje (~2 mm)',  add: [4, 4, 4],     front: 1.5 },
  rugged: { label: 'Stevig hoesje / met ring', add: [6, 5.5, 7], front: 1.5 },
  custom: { label: 'Zelf gemeten (totaal)',  add: null,          front: 1.5 },
};

export const CATS = {
  phone:   'Gsm',
  earbuds: 'Oortjes',
  watch:   'Horloge',
  battery: 'Batterij / lamp',
  other:   'Overig',
};

export const PRINTERS = {
  'bambu-a1-mini': { label: 'Bambu Lab A1 mini (180 × 180)', bed: [180, 180] },
  'bambu-a1':      { label: 'Bambu Lab A1 / P1S / X1 (256 × 256)', bed: [256, 256] },
  'prusa-mk4':     { label: 'Prusa MK4 / MK4S (250 × 210)', bed: [250, 210] },
  'prusa-mini':    { label: 'Prusa MINI (180 × 180)', bed: [180, 180] },
  'ender-3':       { label: 'Creality Ender 3 (220 × 220)', bed: [220, 220] },
  'k1':            { label: 'Creality K1 / K1C (220 × 220)', bed: [220, 220] },
  'custom':        { label: 'Eigen maat…', bed: null },
};

let DB = { devices: [] };
let CUSTOM = [];

export async function loadDB(url = 'data/devices.json') {
  const r = await fetch(url);
  if (!r.ok) throw new Error('devices.json niet gevonden (' + r.status + ')');
  DB = await r.json();
  return DB;
}
export function setDB(db) { DB = db; }
export function setCustom(list) { CUSTOM = Array.isArray(list) ? list : []; }
export function allDevices() { return [...DB.devices, ...CUSTOM]; }
export function getDevice(id) { return allDevices().find(d => d.id === id); }

/**
 * item = { uid, deviceId, case, caseSize?, module?, params?, port?, chargerAt? }
 * → dev voor modules.js: { id, cat, name, size:[w,h,d], port, charger, portFromFront }
 */
export function resolve(item) {
  const base = getDevice(item.deviceId);
  if (!base) return null;
  const [w0, h0, d0] = base.size;
  let size = [w0, h0, d0], front = 0;
  if (base.cat === 'phone') {
    const cs = CASES[item.case || 'none'] || CASES.none;
    if (item.case === 'custom' && Array.isArray(item.caseSize)) size = item.caseSize.map(Number);
    else size = size.map((v, i) => v + cs.add[i]);
    front = cs.front;
  }
  // item.port (door de gebruiker aangeklikt) gaat voor op de poort uit de database
  const port = item.port || base.port || { type: 'none', face: 'none', at: [0, 0] };
  const az = port.face === 'bottom' ? (port.at?.[1] || 0) : 0;
  return {
    id: base.id, cat: base.cat, name: `${base.brand} ${base.model}`.trim(),
    size, port, charger: base.charger || null,
    chargerAt: item.chargerAt || base.chargerAt || [0, 0],   // horloge: plek van de lader op de achterkant [x, z]
    portFromFront: front + d0 / 2 - az,
    verified: !!base.ok,
  };
}
