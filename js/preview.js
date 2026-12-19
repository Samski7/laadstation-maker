// preview.js — three.js-weergave van het laadstation + vereenvoudigde toestellen
// die met een animatie in hun houder schuiven. Weet niets van de UI.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const COLORS = { phone: 0x3a4a5c, earbuds: 0x20242b, watch: 0x2a2d33, battery: 0x2f9e57, other: 0x6a5acd };

export class Preview {
  constructor(el) {
    this.el = el;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    el.prepend(r.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 6000);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(250, 450, 300); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -500, right: 500, top: 500, bottom: -500, near: 10, far: 1500 });
    this.scene.add(sun);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.ShadowMaterial({ opacity: 0.16 }));
    this.ground.rotation.x = -Math.PI / 2; this.ground.receiveShadow = true; this.scene.add(this.ground);
    this.root = new THREE.Group(); this.root.rotation.x = -Math.PI / 2; this.scene.add(this.root);  // z-up wereld
    this.mat = new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.55, transparent: true, opacity: 1 });
    this.station = new THREE.Group(); this.devices = new THREE.Group();
    this.root.add(this.station, this.devices);
    this.anim = new Map();      // uid → {obj, home, from, t, target}
    this.queue = [];
    this.reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    new ResizeObserver(() => this.resize()).observe(el);
    this.clock = new THREE.Clock();
    this.firstFit = true;
    const loop = () => { this.tick(); requestAnimationFrame(loop); };
    loop();
  }

  setColor(hex) { this.mat.color.set(hex); }
  setOpacity(v) { this.mat.opacity = v; this.mat.depthWrite = v > 0.95; }

  /** parts uit layout.buildDesign */
  setParts(parts) {
    for (const c of [...this.station.children]) { c.geometry.dispose(); this.station.remove(c); }
    for (const p of parts) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p.mesh.positions, 3));
      g.setIndex(new THREE.BufferAttribute(p.mesh.indices, 1));
      const ng = g.toNonIndexed(); ng.computeVertexNormals(); g.dispose();
      const m = new THREE.Mesh(ng, this.mat); m.castShadow = m.receiveShadow = true;
      m.position.set(p.offset[0], p.offset[1], 0);
      this.station.add(m);
    }
    this.root.position.set(0, 0, 0); this.scene.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(this.station);
    const c = b.getCenter(new THREE.Vector3());
    this.root.position.set(-c.x, 0, -c.z);     // centreren op de grond (root is -90° om x gedraaid)
    this.scene.updateMatrixWorld(true);
    if (this.firstFit && parts.length) { this.fit(); this.firstFit = false; }
  }

  /** items uit layout.buildDesign — behoudt de animatiestand per uid */
  setItems(items) {
    const old = this.anim; this.anim = new Map();
    for (const c of [...this.devices.children]) this.devices.remove(c);
    for (const it of items) {
      const { holder, obj, home, from } = this.makeDevice(it);
      this.devices.add(holder);
      const prev = old.get(it.uid);
      const st = { obj, home, from, t: prev ? prev.t : 0, target: prev ? prev.target : 1 };
      this.anim.set(it.uid, st);
    }
  }

  makeDevice(it) {
    const P = it.proxy, [sx, sy, sz] = P.size;
    const col = COLORS[it.cat] ?? COLORS.other;
    const mat = (c, r = 0.5, m = 0.1) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
    const obj = new THREE.Group();
    let holder = new THREE.Group();
    if (P.kind === 'watch') {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(sx / 2, sx / 2, sz, 48), mat(col, 0.4, 0.3));
      body.rotation.x = Math.PI / 2; obj.add(body);
      const face = new THREE.Mesh(new THREE.CircleGeometry(sx * 0.37, 48),
        new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0x3aa0ff, emissiveIntensity: 0.25, roughness: 0.15 }));
      face.position.z = sz / 2 + 0.2; obj.add(face);
      const s = P.saddle, dz = s.axisZ - P.center[2];
      const strap = new THREE.Mesh(new THREE.CylinderGeometry(s.R + 2.5, s.R + 2.5, 22, 40, 1, true, -Math.PI * 0.62, Math.PI * 1.24),
        new THREE.MeshStandardMaterial({ color: 0x555b66, roughness: 0.8, side: THREE.DoubleSide }));
      strap.rotation.z = -Math.PI / 2; strap.position.z = dz; obj.add(strap);
    } else {
      // gsm/doosje/batterij: afgeronde balk; in toestel-frame x=breedte, y=diepte, z=hoogte
      const r = Math.min(P.kind === 'bar' ? sy / 2.2 : 6, sx / 2 - 0.5, sy / 2 - 0.5, sz / 2 - 0.5);
      const body = new THREE.Mesh(new RoundedBoxGeometry(sx, sy, sz, 3, Math.max(0.5, r)), mat(col));
      obj.add(body);
      if (P.kind === 'phone') {
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(sx - 7, sz - 9), mat(0x05080d, 0.15, 0.2));
        scr.rotation.x = Math.PI / 2; scr.position.y = -sy / 2 - 0.2; obj.add(scr);
      } else if (it.cat === 'earbuds') {
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(sx * 0.5, sy * 0.4),
          new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xff8a3a, emissiveIntensity: 0.2 }));
        scr.position.z = sz / 2 + 0.2; obj.add(scr);
      }
    }
    obj.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
    let home, from;
    if (P.origin) {                         // gekanteld frame (dock)
      holder.position.set(...P.origin);
      holder.rotation.x = -P.tilt * Math.PI / 180;
      home = new THREE.Vector3(...P.local);
    } else {
      home = new THREE.Vector3(...P.center);
    }
    from = home.clone().add(new THREE.Vector3(...P.insert));
    obj.position.copy(home);
    holder.add(obj);
    return { holder, obj, home, from };
  }

  insertAll() { this.queue = [...this.anim.keys()].filter(k => this.anim.get(k).target !== 1); }
  removeAll() { this.queue = []; for (const s of this.anim.values()) s.target = 0; }
  toggle(uid) { const s = this.anim.get(uid); if (s) { this.queue = this.queue.filter(q => q !== uid); s.target = s.target === 1 ? 0 : 1; } }
  setAllOut() { for (const s of this.anim.values()) { s.t = 0; s.target = 0; } }

  fit(view = 'schuin') {
    this.scene.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(this.station);
    if (b.isEmpty()) return;
    const size = b.getSize(new THREE.Vector3()).length();
    const dirs = { schuin: [0.55, 0.75, 1], voor: [0, 0.25, 1], boven: [0, 1, 0.01], onder: [0.3, -1, 0.6] };
    const d = new THREE.Vector3(...dirs[view]).normalize();
    this.controls.target.copy(b.getCenter(new THREE.Vector3()));
    this.camera.position.copy(this.controls.target).addScaledVector(d, size * 1.45);
    this.ground.visible = view !== 'onder';
  }

  resize() {
    const r = this.el.getBoundingClientRect();
    this.renderer.setSize(r.width, r.height, false);
    this.camera.aspect = r.width / Math.max(1, r.height); this.camera.updateProjectionMatrix();
  }

  tick() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (this.queue.length) {
      const s = this.anim.get(this.queue[0]);
      if (!s) this.queue.shift();
      else { s.target = 1; if (s.t >= 1) this.queue.shift(); }
    }
    for (const s of this.anim.values()) {
      if (s.t !== s.target) {
        s.t += Math.sign(s.target - s.t) * dt * (this.reduce ? 100 : 1.1);
        s.t = Math.max(0, Math.min(1, s.t));
      }
      const e = s.t < 0.5 ? 4 * s.t ** 3 : 1 - (-2 * s.t + 2) ** 3 / 2;
      s.obj.position.lerpVectors(s.from, s.home, e);
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
