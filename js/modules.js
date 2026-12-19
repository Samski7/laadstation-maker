// modules.js — de bouwblokken ("houders"). Eén module = houder voor één toestel.
//
// CONTRACT van een module-builder  build(dev, p, G)  →  {
//   pos:    [Manifold]   positieve vormen (zonder bodemplaat; die maakt layout.js)
//   cuts:   [Manifold]   uit te snijden vormen (vakken, sleuven, stekkerkanalen)
//   grooves:[{x,y,w,h}]  start van een kabelgroef onderaan; layout.js trekt die door tot de achterrand
//   proxy:  {...}        hoe preview.js het toestel tekent (zie onderaan elke builder)
//   notes:  [string]     tips/waarschuwingen voor de gebruiker
// }
// Alle maten in mm, lokale coördinaten (x rechts, y naar achter, z omhoog). layout.js
// normaliseert achteraf zodat de module linksvoor op (0,0) begint.
//
// dev = toestel na hoesje-correctie: { cat, name, size:[w,h,d], port:{type,face,at:[a,b]}, charger }
//   size in RUSTPOSITIE van het toestel: w = breedte (x), h = hoogte (omhoog), d = diepte (voor↔achter)
//   port.face: bottom | back | front | left | right | top | none
//   port.at: offset t.o.v. het midden van dat vlak, langs de twee overige assen in volgorde x,y,z
//            (bottom/top → [x,z]; back/front → [x,y]; left/right → [y,z]); +z = voorkant (scherm)
// p   = parameters van deze module (defaults uit params[], overschreven door de gebruiker)
// G   = globale instellingen (plaatdikte, wand, groefmaat, speling, ...)

import { box, rbox, cylX, cylZ, footHull, union } from './geom.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ DOCK
// Toestel staat rechtop, poort onderaan, stekker komt van onderen door de bodem.
function buildDock(dev, p, G) {
  const [w, h, d] = dev.size;
  const c = G.clear;
  const slotW = w + 2 * c, slotT = d + 2 * c;
  const side = 7, dockW = slotW + 2 * side;
  const tilt = p.tilt, floorZ = p.floorZ;
  const sfy = 12;                                   // voorkant sleuf (lokaal, wordt genormaliseerd)
  const place = m => m.rotate([-tilt, 0, 0]).translate([0, sfy, floorZ]);
  const backH = p.backH;
  const pos = [
    footHull(place(box(0, dockW, slotT, slotT + 6, -12, backH))),
    footHull(place(box(0, dockW, -6, 0, -12, p.lipH))),
    footHull(place(box(0, dockW, -6, slotT + 6, -30, 0))),
  ];
  const [ax, az] = dev.port.at || [0, 0];
  // poortmidden vanaf de voorkant van het (hoesje van het) toestel; devices.js rekent dit uit
  const pv = c + (dev.portFromFront ?? (d / 2 - az));
  const pu = dockW / 2 + ax;
  const cuts = [
    place(box((dockW - slotW) / 2, (dockW + slotW) / 2, 0, slotT, 0, 400)),
    place(box(pu - p.plugW / 2, pu + p.plugW / 2, pv - p.plugT / 2, pv + p.plugT / 2, -70, 1)),
  ];
  if (p.thumb > 0) cuts.push(place(box(dockW / 2 - p.thumb / 2, dockW / 2 + p.thumb / 2, -7, 0.5, 6, 400)));
  // holte onder de bodem (stekkerkop + kabelbocht) loopt als brede groef naar achter
  const grooves = [{ x: pu, y: sfy - 2, w: 30, h: Math.min(30, floorZ - 12) }];
  return {
    pos, cuts, grooves,
    proxy: { kind: dev.cat === 'phone' ? 'phone' : 'box', size: [w, d, h], origin: [0, sfy, floorZ], tilt,
             local: [dockW / 2, c + d / 2, h / 2], insert: [0, 0, h * 1.15], insertLocal: true,
             port: [pu, pv, 0] },
    notes: ['Stekker van onderen door het gat duwen tot hij goed in het toestel steekt; vastzetten met een druppel lijm.'],
  };
}

// ------------------------------------------------------------------ SLIDE
// Toestel ligt in een vak; poort op een zijvlak. Je legt het erin en schuift het op een
// liggende stekker die op poorthoogte in een kanaaltje ligt.
const DIRS = { back: [0, 1], front: [0, -1], right: [1, 0], left: [-1, 0] };

function buildSlide(dev, p, G) {
  const [w, h, d] = dev.size;
  const c = G.clear, W = G.wall;
  const n = DIRS[dev.port.face];
  const t = [-n[1], n[0]];                                  // raaklijn in het vlak
  const hx = w / 2, hy = d / 2;
  const en = Math.abs(n[0]) * hx + Math.abs(n[1]) * hy;     // halve maat langs n
  const et = Math.abs(t[0]) * hx + Math.abs(t[1]) * hy;     // halve maat langs t
  // poortpositie langs t en hoogte vanaf onderkant toestel
  const at = dev.port.at || [0, 0];
  let portT, portZ;
  if (n[1] !== 0) { portT = at[0] * t[0]; portZ = at[1] + h / 2; }         // back/front: at=[x,y]
  else { portT = -at[1] * t[1]; portZ = at[0] + h / 2; }                   // left/right: at=[y,z], +z = voor = -y
  const floor = G.plate + 2;
  const top = floor + p.pocketDepth;
  // (a,b)-rechthoek → xy-balk
  const R = (a0, a1, b0, b1, z0, z1, r = 0) => {
    const xs = [n[0] * a0 + t[0] * b0, n[0] * a1 + t[0] * b1];
    const ys = [n[1] * a0 + t[1] * b0, n[1] * a1 + t[1] * b1];
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return r ? rbox(x0, x1, y0, y1, z0, z1, r) : box(x0, x1, y0, y1, z0, z1);
  };
  const aBack = -(en + c + p.slide);
  const chF = floor + portZ - p.plugT / 2;
  const hsgTop = Math.max(top, chF + p.plugT + 4);
  const pos = [
    R(aBack - W, en + W, -(et + c + W), et + c + W, 0, top, 5),
    R(en - 2, en + p.plugLen + W, portT - p.plugW / 2 - 5, portT + p.plugW / 2 + 5, 0, hsgTop, 4),
  ];
  const holeA = en + p.plugLen - 6;
  const cuts = [
    R(aBack, en + 0.3, -(et + c), et + c, floor, 400, Math.min(6, et)),
    R(en - 1, en + p.plugLen, portT - p.plugW / 2 - 0.25, portT + p.plugW / 2 + 0.25, chF, 400),
    R(holeA - 5, holeA + 5, portT - 5, portT + 5, -1, chF + 0.01),
  ];
  if (p.notch > 0) cuts.push(R(-p.notch / 2, p.notch / 2, -(et + c + W + 2), et + c + W + 2, floor + Math.min(6, p.pocketDepth / 2), 400));
  const hole = [n[0] * holeA + t[0] * portT, n[1] * holeA + t[1] * portT];
  const ins = p.slide + 2;
  return {
    pos, cuts,
    grooves: [{ x: hole[0], y: hole[1], w: G.groove[0], h: G.groove[1] }],
    proxy: { kind: dev.cat === 'battery' ? 'bar' : 'box', size: [w, d, h], center: [0, 0, floor + h / 2],
             insert: [-n[0] * ins, -n[1] * ins, 70],
             port: [n[0] * en + t[0] * portT, n[1] * en + t[1] * portT, floor + portZ] },
    notes: ['Leg de stekker in het kanaaltje, schuif het toestel erop en zet de stekker vast met een druppel lijm.'],
  };
}

// ------------------------------------------------------------------ SADDLE (horloges)
function buildSaddle(dev, p, G) {
  const [w, h, d] = dev.size;
  const R = p.radius, L = Math.max(p.length, 30);
  const axisZ = G.plate + p.height;
  const top = axisZ + R;
  const pos = [footHull(cylX(L, R, 0, 0, axisZ))];
  const cuts = [];
  const grooves = [];
  const ch = dev.charger || { kind: 'clip', size: [26, 28] };
  // plek van de lader op de achterkant van het horloge: [x, z] (z>0 = richting wijzerplaat-onderkant/voor)
  // horloge ligt met de voorkant (+z) naar de gebruiker (−y) → module: x = ax, y = −az
  const [ax, az] = dev.chargerAt || [0, 0];
  const cx = clamp(ax, -L / 2 + 6, L / 2 - 6), cy = clamp(-az, -R + 4, R - 4);
  if (ch.kind === 'puck') {
    const r = ch.dia / 2 + 0.3;
    cuts.push(cylZ(ch.t + 60, r, cx, cy, top - ch.t));               // uitsparing voor de laadpuck
    cuts.push(box(cx - 2.5, cx + 2.5, cy, R + 2, top - ch.t, 400));   // kabel naar achter
    cuts.push(box(cx - 3, cx + 3, R - 5, R + 2, -1, top));            // kabel langs de achterkant naar beneden
    grooves.push({ x: cx, y: R - 2, w: G.groove[0], h: G.groove[1] });
  } else {
    const [cw, cd] = ch.size;
    cuts.push(rbox(cx - cw / 2, cx + cw / 2, cy - cd / 2, cy + cd / 2, G.groove[1] - 0.5, 400, 3)); // laadclip valt erin
    grooves.push({ x: cx, y: cy, w: G.groove[0], h: G.groove[1] });
  }
  return {
    pos, cuts, grooves,
    proxy: { kind: 'watch', size: [w, d, h], center: [0, 0, top + h / 2], saddle: { axisZ, R, L },
             insert: [0, 0, 110] },
    notes: [ch.kind === 'puck' ? 'Druk de laadpuck in de uitsparing; het horloge ligt er met de achterkant op.'
                               : 'Klik de laadclip op het horloge en laat hem in de uitsparing zakken.'],
  };
}

// ------------------------------------------------------------------ TRAY (zonder laden)
function buildTray(dev, p, G) {
  const [w, h, d] = dev.size;
  const c = G.clear + 0.5, W = G.wall;
  const floor = G.plate + 2;
  const top = floor + p.pocketDepth;
  const x = w / 2 + c, y = d / 2 + c;
  const pos = [rbox(-x - W, x + W, -y - W, y + W, 0, top, 5)];
  const cuts = [rbox(-x, x, -y, y, floor, 400, Math.min(6, x, y))];
  if (p.notch > 0) cuts.push(box(-p.notch / 2, p.notch / 2, -y - W - 2, -y + 1, floor + Math.min(6, p.pocketDepth / 2), 400));
  return { pos, cuts, grooves: [], proxy: { kind: 'box', size: [w, d, h], center: [0, 0, floor + h / 2], insert: [0, 0, 80] },
           notes: [] };
}

// ------------------------------------------------------------------ REGISTER
// params: wat de gebruiker in de UI kan aanpassen. def(dev) geeft de standaardwaarde.
export const MODULES = {
  dock: {
    label: 'Rechtop, stekker van onderen', build: buildDock, row: 'back',
    params: [
      { key: 'tilt', label: 'Helling (°)', def: dev => dev.cat === 'phone' ? 15 : 0, min: 0, max: 25, step: 1 },
      { key: 'floorZ', label: 'Hoogte bodem (ruimte stekker)', def: () => 45, min: 30, max: 70, step: 1 },
      { key: 'backH', label: 'Hoogte rugsteun', def: dev => clamp(dev.size[1] * 0.58, 30, 95), min: 20, max: 140, step: 1 },
      { key: 'lipH', label: 'Hoogte voorrand', def: () => 14, min: 6, max: 30, step: 1 },
      { key: 'thumb', label: 'Duimuitsparing (0 = geen)', def: dev => dev.cat === 'phone' ? 44 : 0, min: 0, max: 80, step: 1 },
      { key: 'plugW', label: 'Stekkerkop breedte', def: dev => plugDims(dev)[0], min: 6, max: 20, step: 0.5 },
      { key: 'plugT', label: 'Stekkerkop dikte', def: dev => plugDims(dev)[1], min: 3, max: 14, step: 0.5 },
    ],
  },
  slide: {
    label: 'Liggend, schuif op stekker', build: buildSlide, row: 'any',
    params: [
      { key: 'pocketDepth', label: 'Diepte vak', def: dev => clamp(dev.size[1] * 0.55, 8, 18), min: 5, max: 40, step: 1 },
      { key: 'slide', label: 'Schuifruimte', def: () => 7, min: 4, max: 15, step: 0.5 },
      { key: 'plugLen', label: 'Lengte stekkerkanaal', def: () => 26, min: 15, max: 45, step: 1 },
      { key: 'plugW', label: 'Stekkerkop breedte', def: dev => plugDims(dev)[0], min: 6, max: 20, step: 0.5 },
      { key: 'plugT', label: 'Stekkerkop dikte', def: dev => plugDims(dev)[1], min: 3, max: 14, step: 0.5 },
      { key: 'notch', label: 'Vingergreep (0 = geen)', def: () => 22, min: 0, max: 40, step: 1 },
    ],
  },
  saddle: {
    label: 'Horlogezadel', build: buildSaddle, row: 'front',
    params: [
      { key: 'radius', label: 'Straal zadel', def: () => 17, min: 12, max: 30, step: 0.5 },
      { key: 'length', label: 'Breedte zadel', def: dev => clamp(dev.size[0] - 3, 30, 60), min: 25, max: 70, step: 1 },
      { key: 'height', label: 'Hoogte as boven plaat', def: () => 32, min: 22, max: 60, step: 1 },
    ],
  },
  tray: {
    label: 'Bakje (niet laden)', build: buildTray, row: 'front',
    params: [
      { key: 'pocketDepth', label: 'Diepte bakje', def: dev => clamp(dev.size[1] * 0.6, 8, 40), min: 5, max: 60, step: 1 },
      { key: 'notch', label: 'Vingergreep (0 = geen)', def: () => 24, min: 0, max: 40, step: 1 },
    ],
  },
};

/** Standaard stekkerkop per poorttype [breedte, dikte] in mm (rechte kabels, gemiddeld). */
export const PLUG = { 'usb-c': [12.5, 7], 'micro-usb': [11.5, 7], 'lightning': [12, 6.5], 'none': [12, 7] };
function plugDims(dev) { return PLUG[dev.port?.type] || PLUG['usb-c']; }

/** Kiest automatisch de juiste module voor een toestel. */
export function autoModule(dev) {
  if (dev.cat === 'watch') return 'saddle';
  const f = dev.port?.face;
  if (f === 'bottom') return 'dock';
  if (f in DIRS) return 'slide';
  return 'tray';
}

/** Welke modules zijn zinvol voor dit toestel (voor de keuzelijst in de UI). */
export function allowedModules(dev) {
  if (dev.cat === 'watch') return ['saddle', 'tray'];
  const f = dev.port?.face;
  if (f === 'bottom') return ['dock', 'tray'];
  if (f in DIRS) return ['slide', 'tray'];
  return ['tray'];
}

export function paramDefaults(kind, dev) {
  const o = {};
  for (const q of MODULES[kind].params) o[q.key] = +q.def(dev).toFixed(1);
  return o;
}
