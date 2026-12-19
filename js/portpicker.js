// portpicker.js — klein 3D-venster waarin de gebruiker op het toestel klikt waar de
// laadpoort (of bij een horloge: de lader op de achterkant) zit.
// Resultaat: { face, at:[a,b] } in de conventie van devices.json (zie CLAUDE.md).
//
// Toestel-frame = three.js-frame: x rechts, y omhoog, z naar voren (scherm/wijzerplaat).
// Horloge ligt plat: wijzerplaat = bovenkant (+y), lader = onderkant (−y).

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const FACE_NL = { bottom: 'onderkant', top: 'bovenkant', back: 'achterkant', front: 'voorkant', left: 'linkerzijde', right: 'rechterzijde' };

/** at → punt op het oppervlak (voor het tekenen van de markering). */
export function atToPoint(face, at, [W, H, D]) {
  const [a, b] = at || [0, 0];
  switch (face) {
    case 'bottom': return [a, -H / 2, b];
    case 'top': return [a, H / 2, b];
    case 'back': return [a, b, -D / 2];
    case 'front': return [a, b, D / 2];
    case 'left': return [-W / 2, a, b];
    case 'right': return [W / 2, a, b];
    default: return null;
  }
}

/** punt → { face, at } */
export function pointToAt(p, [W, H, D]) {
  const n = [Math.abs(p.x) / (W / 2), Math.abs(p.y) / (H / 2), Math.abs(p.z) / (D / 2)];
  const ax = n.indexOf(Math.max(...n));
  const r = v => Math.round(v * 2) / 2;              // op 0,5 mm
  if (ax === 1) return { face: p.y < 0 ? 'bottom' : 'top', at: [r(p.x), r(p.z)] };
  if (ax === 2) return { face: p.z < 0 ? 'back' : 'front', at: [r(p.x), r(p.y)] };
  return { face: p.x < 0 ? 'left' : 'right', at: [r(p.y), r(p.z)] };
}

/** Leesbare zin, bv. "onderkant, 3 mm rechts van het midden, 1 mm naar voren". */
export function describe(face, at, size) {
  if (!face || face === 'none') return 'Geen laadpoort aangeduid';
  const [W, H, D] = size, [a, b] = at || [0, 0];
  const mm = v => `${Math.round(Math.abs(v) * 10) / 10} mm`;
  const fromEdge = (v, half, lo) => `${mm(v + half)} van de ${lo}`;
  switch (face) {
    case 'bottom': case 'top': return `${FACE_NL[face]}: ${fromEdge(a, W / 2, 'linkerrand')}, ${fromEdge(-b, D / 2, 'voorrand')}`;
    case 'back': case 'front': return `${FACE_NL[face]}: ${fromEdge(a, W / 2, 'linkerrand')}, ${fromEdge(b, H / 2, 'onderrand')}`;
    default: return `${FACE_NL[face]}: ${fromEdge(-b, D / 2, 'voorrand')}, ${fromEdge(a, H / 2, 'onderrand')}`;
  }
}

export class PortPicker {
  /** el = container; onPick({face, at}) wordt opgeroepen bij elke klik */
  constructor(el, onPick) {
    this.el = el; this.onPick = onPick;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.prepend(r.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 3000);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x556677, 1.2));
    const l1 = new THREE.DirectionalLight(0xffffff, 1.3); l1.position.set(150, 250, 200); this.scene.add(l1);
    const l2 = new THREE.DirectionalLight(0xffffff, 0.5); l2.position.set(-150, -120, -200); this.scene.add(l2);
    this.group = new THREE.Group(); this.scene.add(this.group);
    this.marker = new THREE.Group();
    this.marker.add(new THREE.Mesh(new THREE.SphereGeometry(2.4, 20, 14),
      new THREE.MeshStandardMaterial({ color: 0xff6a1a, emissive: 0xff6a1a, emissiveIntensity: 0.6 })));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(4.5, 6, 32), new THREE.MeshBasicMaterial({ color: 0xff6a1a, side: THREE.DoubleSide }));
    this.marker.add(this.ring); this.marker.visible = false; this.scene.add(this.marker);
    this.ray = new THREE.Raycaster();
    let down = null;
    r.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
    r.domElement.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
      this.click(e);
    });
    new ResizeObserver(() => this.resize()).observe(el);
    this.live = true;
    const loop = () => { if (!this.live) return; this.controls.update(); r.render(this.scene, this.camera); requestAnimationFrame(loop); };
    loop();
  }

  dispose() { this.live = false; this.renderer.dispose(); this.renderer.domElement.remove(); }

  label(text) {
    const h = this.ls || 6;
    const c = document.createElement('canvas'), x = c.getContext('2d');
    x.font = '600 40px Inter, sans-serif'; const w = x.measureText(text).width + 24;
    c.width = w; c.height = 56; x.font = '600 40px Inter, sans-serif';
    x.fillStyle = 'rgba(255,255,255,.92)'; x.beginPath(); x.roundRect(0, 0, w, 56, 12); x.fill();
    x.fillStyle = '#0b0b10'; x.fillText(text, 12, 42);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
    s.scale.set(h * w / 56, h, 1); return s;
  }

  /** size = [W,H,D] in rustpositie; cat bepaalt vorm en labels; onlyFace beperkt de klikbare zijde (bv. 'bottom' voor horloges) */
  setDevice(size, cat, port, onlyFace = null) {
    this.size = size.map(Number); this.onlyFace = onlyFace;
    this.ls = Math.max(6, Math.max(...this.size) * 0.075);     // labels groeien mee met het toestel
    this.group.clear();
    const [W, H, D] = this.size;
    let body;
    if (cat === 'watch') {
      body = new THREE.Mesh(new THREE.CylinderGeometry(W / 2, W / 2, H, 48), new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.45 }));
      const face = new THREE.Mesh(new THREE.CircleGeometry(W * 0.38, 48), new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0x3aa0ff, emissiveIntensity: 0.3 }));
      face.rotation.x = -Math.PI / 2; face.position.y = H / 2 + 0.2; this.group.add(face);
      for (const s of [-1, 1]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(22, 3, 20), new THREE.MeshStandardMaterial({ color: 0x555b66 }));
        strap.position.set(0, 0, s * (D / 2 + 9)); this.group.add(strap);
      }
      const l = this.label('wijzerplaat'); l.position.set(0, H / 2 + 12, 0); this.group.add(l);
      const l2 = this.label('achterkant: klik hier'); l2.position.set(0, -H / 2 - 12, 0); this.group.add(l2);
    } else {
      const r = Math.min(cat === 'phone' ? 7 : 5, W / 2 - 0.5, H / 2 - 0.5, D / 2 - 0.5);
      body = new THREE.Mesh(new RoundedBoxGeometry(W, H, D, 3, Math.max(0.5, r)), new THREE.MeshStandardMaterial({ color: 0x3a4a5c, roughness: 0.55 }));
      if (cat === 'phone') {
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(W - 6, H - 8), new THREE.MeshStandardMaterial({ color: 0x05080d, roughness: 0.15 }));
        scr.position.z = D / 2 + 0.2; this.group.add(scr);
      }
      const l = this.label(cat === 'phone' ? 'scherm (voorkant)' : 'voorkant'); l.position.set(0, 0, D / 2 + this.ls * 1.5); this.group.add(l);
      const l2 = this.label('onderkant'); l2.position.set(0, -H / 2 - this.ls * 1.4, 0); this.group.add(l2);
    }
    body.userData.pick = true;
    this.body = body; this.group.add(body);
    // dunne omtrek
    const ed = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W, H, D)),
      new THREE.LineBasicMaterial({ color: 0x9aa6b4, transparent: true, opacity: 0.35 }));
    this.group.add(ed);
    this.setPort(port);
    this.view(cat === 'watch' ? 'onder' : 'schuin');
  }

  setPort(port) {
    const p = port && atToPoint(port.face, port.at, this.size);
    this.marker.visible = !!p;
    if (!p) return;
    this.marker.position.set(...p);
    const n = { bottom: [0, -1, 0], top: [0, 1, 0], back: [0, 0, -1], front: [0, 0, 1], left: [-1, 0, 0], right: [1, 0, 0] }[port.face];
    this.ring.lookAt(this.marker.position.clone().add(new THREE.Vector3(...n)));
  }

  click(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    this.ray.setFromCamera(v, this.camera);
    const hit = this.ray.intersectObject(this.body, false)[0];
    if (!hit) return;
    let res = pointToAt(hit.point, this.size);
    if (this.onlyFace && res.face !== this.onlyFace) {
      // horloge: projecteer op de achterkant
      res = { face: this.onlyFace, at: [Math.round(hit.point.x * 2) / 2, Math.round(hit.point.z * 2) / 2] };
    }
    this.setPort(res);
    this.onPick?.(res);
  }

  view(k) {
    const dirs = { schuin: [1, 0.7, 1.4], voor: [0, 0.05, 1], achter: [0, 0.05, -1], onder: [0.3, -1, 0.5], boven: [0, 1, 0.01], links: [-1, 0, 0.05], rechts: [1, 0, 0.05] };
    const size = Math.max(...this.size) * 2.0;
    const d = new THREE.Vector3(...dirs[k]).normalize();
    this.controls.target.set(0, 0, 0);
    this.camera.position.copy(d.multiplyScalar(size));
  }

  resize() {
    const r = this.el.getBoundingClientRect();
    if (!r.width) return;
    this.renderer.setSize(r.width, r.height, false);
    this.camera.aspect = r.width / Math.max(1, r.height); this.camera.updateProjectionMatrix();
  }
}
