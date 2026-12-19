// main.js — UI en toestand. Alles wat de gebruiker kiest zit in één JSON-object `state`
// (zie CLAUDE.md). Elke wijziging → save() → rebuild() → preview.
import Module from '../vendor/manifold.js';
import { initGeom } from './geom.js';
import { loadDB, allDevices, getDevice, resolve, setCustom, CASES, CATS, PRINTERS } from './devices.js';
import { buildDesign, GLOBAL_DEFAULTS } from './layout.js';
import { MODULES, allowedModules, autoModule, paramDefaults } from './modules.js';
import { Preview } from './preview.js';
import { toSTL, to3MF, saveFile } from './export.js';
import * as AI from './ai.js';
import { PortPicker, describe } from './portpicker.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STORE = 'laadstation-maker:state:v1';
const uid = () => Math.random().toString(36).slice(2, 9);

let state = null, presets = [], preview = null, last = null, busy = false;

// ------------------------------------------------------------ opslaan / laden
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { }
  schedule();
}
window.claude?.hot?.snapshot?.(() => state);

function normalizeState(s) {
  s = s && typeof s === 'object' ? s : {};
  s.version = 1;
  s.global = { ...GLOBAL_DEFAULTS, ...(s.global || {}) };
  s.items = Array.isArray(s.items) ? s.items.filter(i => i && i.deviceId).map(i => ({ uid: i.uid || uid(), ...i })) : [];
  s.custom = Array.isArray(s.custom) ? s.custom : [];
  s.color = s.color || '#ff6a1a';
  return s;
}

// ------------------------------------------------------------ opbouw
let timer = 0;
function schedule() { clearTimeout(timer); timer = setTimeout(rebuild, 120); }

function rebuild() {
  if (busy) return schedule();
  busy = true;
  try {
    setCustom(state.custom);
    last = buildDesign(state);
    preview.setParts(last.parts);
    preview.setItems(last.items);
    const s = last.size;
    $('dims').textContent = last.parts.length ? `${s[0]} × ${s[1]} × ${s[2]} mm${state.global.layout === 'separate' ? ' (grootste module)' : ''}` : 'Voeg een toestel toe';
    const f = $('fit');
    f.textContent = last.parts.length ? (last.fits ? 'past op je printer' : 'te groot voor je printer') : '';
    f.className = 'badge ' + (last.fits ? 'ok' : 'no');
    $('warn').innerHTML = last.warnings.map(w => `<li>${esc(w)}</li>`).join('');
    const notes = [...new Set(last.items.flatMap(i => i.notes))];
    $('notes').innerHTML = notes.map(n => `<li>${esc(n)}</li>`).join('');
    renderCards();
  } catch (e) {
    console.error(e);
    $('warn').innerHTML = `<li>Fout bij het bouwen: ${esc(e.message)}</li>`;
  } finally { busy = false; }
}

// ------------------------------------------------------------ zijbalk
function deviceOptions(selected) {
  const groups = {};
  for (const d of allDevices()) (groups[d.id.startsWith('custom-') ? 'custom' : d.cat] ||= []).push(d);
  let h = '';
  for (const [cat, label] of [...Object.entries(CATS), ['custom', 'Eigen toestellen']]) {
    if (!groups[cat]) continue;
    h += `<optgroup label="${esc(label)}">` + groups[cat]
      .map(d => `<option value="${esc(d.id)}"${d.id === selected ? ' selected' : ''}>${esc(d.brand + ' ' + d.model)}</option>`).join('') + '</optgroup>';
  }
  return h;
}

function renderCards() {
  const wrap = $('cards');
  const open = new Set([...wrap.querySelectorAll('details[open]')].map(d => d.closest('.card')?.dataset.uid));
  wrap.innerHTML = state.items.map(it => {
    const base = getDevice(it.deviceId), dev = resolve(it);
    if (!dev) return '';
    const kind = it.module && MODULES[it.module] ? it.module : autoModule(dev);
    const p = { ...paramDefaults(kind, dev), ...(it.params || {}) };
    const caseSel = dev.cat === 'phone' ? `<label>Hoesje <select data-f="case">${Object.entries(CASES).map(([k, c]) =>
      `<option value="${k}"${(it.case || 'none') === k ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>` : '';
    const cs = it.case === 'custom' ? `<div class="grid2">${['breedte', 'hoogte', 'dikte'].map((l, i) =>
      `<label>Totaal ${l} <input type="number" step="0.1" data-cs="${i}" value="${(it.caseSize || dev.size)[i]}"></label>`).join('')}</div>` : '';
    const mods = allowedModules(dev).map(k => `<option value="${k}"${k === kind ? ' selected' : ''}>${esc(MODULES[k].label)}</option>`).join('');
    const params = MODULES[kind].params.map(q =>
      `<label>${esc(q.label)} <input type="number" data-p="${q.key}" min="${q.min}" max="${q.max}" step="${q.step}" value="${p[q.key]}"></label>`).join('');
    const st = preview.anim.get(it.uid);
    return `<article class="card" data-uid="${esc(it.uid)}">
      <header><b>${esc(dev.name)}</b><span class="tag">${esc(CATS[dev.cat] || '')}</span>
        <button class="x" data-act="remove" aria-label="Verwijder ${esc(dev.name)}">×</button></header>
      <label>Toestel <select data-f="deviceId">${deviceOptions(it.deviceId)}</select></label>
      ${caseSel}${cs}
      <label>Houder <select data-f="module">${mods}</select></label>
      ${base && !base.ok ? `<p class="unver">Maten nog niet geverifieerd (${esc(base.src || 'onbekend')}). Meet even na.</p>` : ''}
      <details${open.has(it.uid) ? ' open' : ''}><summary>Fijnafstelling</summary><div class="grid2">${params}</div>
        <button data-act="reset" class="ghost">Standaardwaarden</button></details>
      <p class="port">${dev.cat === 'watch' ? 'Lader' : 'Laadpoort'}: ${esc(portText(it, dev))}${it.port || it.chargerAt ? ' (zelf aangeduid)' : ''}</p>
      <div class="acts"><button data-act="port">${dev.cat === 'watch' ? 'Plek lader aanduiden' : 'Laadpoort aanduiden'}</button>
        <button data-act="toggle">${st && st.target === 1 ? 'Eruit halen' : 'Erin schuiven'}</button></div>
    </article>`;
  }).join('') || '<p class="hint">Nog geen toestellen. Kies hieronder een toestel of laad een voorbeeld.</p>';
}

function portText(it, dev) {
  const base = getDevice(it.deviceId);
  if (dev.cat === 'watch') return describe('bottom', dev.chargerAt, base.size).replace('onderkant', 'achterkant');
  return describe(dev.port.face, dev.port.at, base.size);
}

function itemOf(el) { const c = el.closest('.card'); return c && state.items.find(i => i.uid === c.dataset.uid); }

function wireSidebar() {
  const cards = $('cards');
  cards.addEventListener('change', e => {
    const it = itemOf(e.target); if (!it) return;
    const t = e.target;
    if (t.dataset.f === 'deviceId') { it.deviceId = t.value; delete it.module; delete it.params; delete it.caseSize; }
    else if (t.dataset.f === 'case') { it.case = t.value; if (t.value === 'custom' && !it.caseSize) it.caseSize = resolve({ ...it, case: 'rugged' }).size.map(v => +v.toFixed(1)); }
    else if (t.dataset.f === 'module') { it.module = t.value; delete it.params; }
    else if (t.dataset.cs != null) { it.caseSize = it.caseSize || [0, 0, 0]; it.caseSize[+t.dataset.cs] = +t.value; }
    else if (t.dataset.p) { const v = parseFloat(t.value); if (Number.isFinite(v)) (it.params ||= {})[t.dataset.p] = v; }
    save();
  });
  cards.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const it = itemOf(b); if (!it) return;
    if (b.dataset.act === 'remove') { state.items = state.items.filter(i => i !== it); save(); }
    if (b.dataset.act === 'reset') { delete it.params; save(); }
    if (b.dataset.act === 'toggle') { preview.toggle(it.uid); setTimeout(renderCards, 50); }
    if (b.dataset.act === 'port') openPortDialog(it);
  });
  $('addDev').innerHTML = deviceOptions('');
  $('addBtn').onclick = () => {
    const id = $('addDev').value; if (!id) return;
    const d = getDevice(id);
    state.items.push({ uid: uid(), deviceId: id, case: d?.cat === 'phone' ? 'normal' : undefined });
    save();
  };
  $('newDev').onclick = () => openDevDialog();
  // voorbeelden
  $('preset').innerHTML = presets.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  $('loadPreset').onclick = () => {
    const p = presets.find(x => x.id === $('preset').value); if (!p) return;
    const custom = state.custom;
    state = normalizeState(JSON.parse(JSON.stringify(p.state))); state.custom = custom;
    syncGlobalsUI(); preview.firstFit = true; save();
  };
  // printer + indeling
  $('printer').innerHTML = Object.entries(PRINTERS).map(([k, p]) => `<option value="${k}">${esc(p.label)}</option>`).join('');
  $('printer').onchange = () => {
    const k = $('printer').value; state.global.printer = k;
    if (PRINTERS[k].bed) state.global.bed = [...PRINTERS[k].bed];
    syncGlobalsUI(); save();
  };
  for (const id of ['bedW', 'bedD']) $(id).onchange = () => { state.global.bed = [+$('bedW').value || 220, +$('bedD').value || 220]; save(); };
  document.querySelectorAll('[data-layout]').forEach(b => b.onclick = () => { state.global.layout = b.dataset.layout; syncGlobalsUI(); preview.firstFit = true; save(); });
  $('color').oninput = e => { state.color = e.target.value; preview.setColor(state.color); try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { } };
  const G = [['plate', 'Bodemplaat (mm)', 8, 25, 0.5], ['wall', 'Wanddikte (mm)', 1.6, 8, 0.2], ['clear', 'Speling rond toestel (mm)', 0.2, 3, 0.1],
             ['gap', 'Ruimte tussen houders', 0, 20, 1], ['groove.0', 'Kabelgroef breedte', 5, 16, 0.5], ['groove.1', 'Kabelgroef hoogte', 4, 10, 0.5]];
  $('globals').innerHTML = G.map(([k, l, mi, ma, st]) => `<label>${l} <input type="number" data-g="${k}" min="${mi}" max="${ma}" step="${st}"></label>`).join('');
  $('globals').addEventListener('change', e => {
    const k = e.target.dataset.g, v = parseFloat(e.target.value); if (!k || !Number.isFinite(v)) return;
    if (k.startsWith('groove.')) { state.global.groove = [...state.global.groove]; state.global.groove[+k.split('.')[1]] = v; }
    else state.global[k] = v;
    save();
  });
}

function syncGlobalsUI() {
  const g = state.global;
  $('printer').value = PRINTERS[g.printer] ? g.printer : 'custom';
  $('bedRow').hidden = $('printer').value !== 'custom';
  $('bedW').value = g.bed[0]; $('bedD').value = g.bed[1];
  document.querySelectorAll('[data-layout]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.layout === g.layout)));
  document.querySelectorAll('[data-g]').forEach(i => {
    const k = i.dataset.g; i.value = k.startsWith('groove.') ? g.groove[+k.split('.')[1]] : g[k];
  });
  $('color').value = state.color; preview.setColor(state.color);
}

// ------------------------------------------------------------ laadpoort aanduiden (per toestel)
let pdPicker = null, pdItem = null, pdValue = null;
function openPortDialog(it) {
  const base = getDevice(it.deviceId); if (!base) return;
  const watch = base.cat === 'watch';
  pdItem = it;
  pdValue = watch ? { face: 'bottom', at: it.chargerAt || base.chargerAt || [0, 0] }
                  : { ...(it.port || base.port || { type: 'usb-c', face: 'bottom', at: [0, 0] }) };
  $('pd-title').textContent = `${watch ? 'Plek van de lader' : 'Laadpoort'}: ${base.brand} ${base.model}`;
  $('pd-hint').textContent = watch ? 'Het horloge ligt plat, wijzerplaat boven. Klik op de achterkant waar de laadclip of puck komt.'
                                   : 'Draai het toestel en klik op de plek waar de laadpoort zit. Maten zonder hoesje.';
  $('pd-typebox').hidden = watch;
  if (!watch) $('pd-type').value = ['usb-c', 'micro-usb', 'lightning'].includes(pdValue.type) ? pdValue.type : 'usb-c';
  $('portDlg').showModal();
  if (!pdPicker) pdPicker = new PortPicker($('pd-pick'), v => { pdValue = { ...pdValue, ...v }; showPd(); });
  requestAnimationFrame(() => { pdPicker.resize(); pdPicker.setDevice(base.size, base.cat, pdValue, watch ? 'bottom' : null); });
  showPd();
}
function showPd() {
  const base = getDevice(pdItem.deviceId);
  const txt = describe(pdValue.face, pdValue.at, base.size);
  $('pd-desc').textContent = base.cat === 'watch' ? txt.replace('onderkant', 'achterkant') : txt;
}
function wirePortDialog() {
  $('portForm').addEventListener('submit', e => {
    if (e.submitter?.value !== 'save' || !pdItem) return;
    const base = getDevice(pdItem.deviceId);
    if (base.cat === 'watch') pdItem.chargerAt = pdValue.at;
    else { pdItem.port = { type: $('pd-type').value, face: pdValue.face, at: pdValue.at }; delete pdItem.module; delete pdItem.params; }
    save();
  });
  $('pd-reset').onclick = () => {
    if (!pdItem) return;
    delete pdItem.port; delete pdItem.chargerAt; delete pdItem.module; delete pdItem.params;
    $('portDlg').close(); save();
  };
  document.querySelectorAll('.pickbar').forEach(bar => bar.addEventListener('click', e => {
    const v = e.target.dataset?.v; if (!v) return;
    (bar.dataset.pick === 'pd' ? pdPicker : fPicker)?.view(v);
  }));
}

// ------------------------------------------------------------ eigen toestel
let fPicker = null;
function fSize() { return [+$('f-w').value || 70, +$('f-h').value || 150, +$('f-d').value || 9]; }
function fPort() { return { face: $('f-face').value, at: [+$('f-a').value || 0, +$('f-b').value || 0] }; }
function refreshFPicker() {
  const watch = $('f-cat').value === 'watch';
  $('f-picktitle').textContent = watch ? 'Waar zit de lader? Klik op de achterkant van het horloge.' : 'Waar zit de laadpoort? Klik op het toestel.';
  const port = watch ? { face: 'bottom', at: [+$('f-a').value || 0, +$('f-b').value || 0] } : fPort();
  if (watch) $('f-face').value = 'bottom';
  if (!fPicker) fPicker = new PortPicker($('f-pick'), v => {
    $('f-face').value = v.face; [$('f-a').value, $('f-b').value] = v.at; showF();
  });
  fPicker.resize();
  fPicker.setDevice(fSize(), $('f-cat').value, port.face === 'none' ? null : port, watch ? 'bottom' : null);
  showF();
}
function showF() {
  const watch = $('f-cat').value === 'watch';
  const t = describe($('f-face').value, [+$('f-a').value || 0, +$('f-b').value || 0], fSize());
  $('f-portdesc').textContent = watch ? t.replace('onderkant', 'achterkant') : t;
}

function openDevDialog(prefill) {
  const d = prefill || { brand: '', model: '', cat: 'phone', size: ['', '', ''], port: { type: 'usb-c', face: 'bottom', at: [0, 0] } };
  $('f-cat').innerHTML = Object.entries(CATS).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('');
  $('f-brand').value = d.brand; $('f-model').value = d.model; $('f-cat').value = d.cat;
  [$('f-w').value, $('f-h').value, $('f-d').value] = d.size;
  $('f-ptype').value = d.port.type; $('f-face').value = d.port.face; [$('f-a').value, $('f-b').value] = d.port.at;
  const ch = d.charger || { kind: 'clip', size: [26, 28] };
  $('f-ck').value = ch.kind; $('f-c1').value = ch.kind === 'puck' ? ch.dia : ch.size[0]; $('f-c2').value = ch.kind === 'puck' ? ch.t : ch.size[1];
  if (d.cat === 'watch' && d.chargerAt) { $('f-face').value = 'bottom'; [$('f-a').value, $('f-b').value] = d.chargerAt; }
  $('f-chg').hidden = d.cat !== 'watch';
  $('f-aimsg').textContent = d.src ? `Ingevuld door ${d.src} (zekerheid: ${d.confidence || '?'}). Controleer de maten en de plek van de poort.` : '';
  if (!$('devDlg').open) $('devDlg').showModal();
  requestAnimationFrame(refreshFPicker);
}

function readDevForm() {
  const cat = $('f-cat').value, brand = $('f-brand').value.trim(), model = $('f-model').value.trim();
  const dev = {
    id: 'custom-' + `${brand}-${model}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + uid().slice(0, 3),
    cat, brand, model,
    size: [+$('f-w').value, +$('f-h').value, +$('f-d').value],
    port: cat === 'watch' ? { type: $('f-ptype').value, face: 'none', at: [0, 0] }
                          : { type: $('f-ptype').value, face: $('f-face').value, at: [+$('f-a').value || 0, +$('f-b').value || 0] },
    src: 'eigen meting', ok: true,
  };
  if (cat === 'watch') dev.chargerAt = [+$('f-a').value || 0, +$('f-b').value || 0];
  if (cat === 'watch') dev.charger = $('f-ck').value === 'puck'
    ? { kind: 'puck', dia: +$('f-c1').value, t: +$('f-c2').value }
    : { kind: 'clip', size: [+$('f-c1').value, +$('f-c2').value] };
  return dev;
}

function wireDialog() {
  $('f-cat').onchange = () => { $('f-chg').hidden = $('f-cat').value !== 'watch'; refreshFPicker(); };
  for (const id of ['f-w', 'f-h', 'f-d']) $(id).addEventListener('change', refreshFPicker);
  for (const id of ['f-face', 'f-a', 'f-b']) $(id).addEventListener('change', refreshFPicker);
  $('devForm').addEventListener('submit', e => {
    if (e.submitter?.value !== 'save') return;
    const dev = readDevForm();
    if (!dev.model || dev.size.some(v => !(v > 0))) { e.preventDefault(); $('f-aimsg').textContent = 'Vul minstens een model en drie maten in.'; return; }
    state.custom.push(dev);
    state.items.push({ uid: uid(), deviceId: dev.id, case: dev.cat === 'phone' ? 'none' : undefined });
    $('addDev').innerHTML = deviceOptions('');
    save();
  });
  $('f-copy').onclick = async () => {
    const txt = JSON.stringify({ ...readDevForm(), id: readDevForm().id.replace(/^custom-/, '').replace(/-[a-z0-9]{3}$/, '') });
    try { await navigator.clipboard.writeText(txt); $('f-aimsg').textContent = 'Gekopieerd: plak dit in data/devices.json.'; }
    catch { $('f-aimsg').textContent = txt; }
  };
  $('f-ai').onclick = async () => {
    const q = `${$('f-brand').value} ${$('f-model').value}`.trim();
    if (!q) { $('f-aimsg').textContent = 'Typ eerst merk en model.'; return; }
    $('f-aimsg').textContent = `Bezig met opzoeken met ${AI.getModel()}…`; $('f-ai').disabled = true;
    try { openDevDialog(await AI.lookupDevice(q, $('f-cat').value)); }
    catch (err) { $('f-aimsg').textContent = err.code === 'not_granted' ? 'AI is hier niet toegestaan.' : 'Opzoeken lukte niet: ' + err.message; }
    finally { $('f-ai').disabled = false; }
  };
}

// ------------------------------------------------------------ AI-instellingen
async function wireAI() {
  $('apiKey').value = AI.getApiKey();
  const opts = AI.MODELS.map(m => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join('') + '<option value="__custom">Ander model…</option>';
  const sync = () => {
    const m = AI.getModel(), known = AI.MODELS.some(x => x.id === m);
    document.querySelectorAll('.aimodel').forEach(sel => { sel.value = known ? m : '__custom'; });
    $('aiCustomBox').hidden = known; if (!known) $('aiCustom').value = m;
  };
  document.querySelectorAll('.aimodel').forEach(sel => {
    sel.innerHTML = opts;
    sel.onchange = () => {
      if (sel.value === '__custom') { $('aiCustomBox').hidden = false; $('aiBox').open = true; return; }
      AI.setModel(sel.value); sync(); refreshAI();
    };
  });
  $('aiCustom').onchange = () => { const v = $('aiCustom').value.trim(); if (v) { AI.setModel(v); sync(); refreshAI(); } };
  $('apiKey').onchange = () => { AI.setApiKey($('apiKey').value.trim()); refreshAI(); };
  sync(); refreshAI();
}
async function refreshAI() {
  const mode = await AI.aiMode();
  $('aiStatus').textContent = mode === 'artifact' ? 'AI-opzoeking werkt hier via Claude, zonder API-key.'
    : mode === 'apikey' ? `AI-opzoeking actief met jouw API-key.`
    : 'AI is alleen nodig om onbekende toestellen op te zoeken. Al de rest werkt zonder.';
  $('aiKeyBox').hidden = mode === 'artifact';
  $('f-airow').hidden = !mode;
}

// ------------------------------------------------------------ export
function wireExport() {
  const msg = t => { $('dlMsg').textContent = t; };
  const name = () => 'laadstation-' + (state.global.layout === 'separate' ? 'modules' : state.global.layout);
  const report = r => msg(r === 'saved' ? 'Bestand klaar.' : r === 'declined' ? 'Download geweigerd.' : 'Downloaden lukte niet (' + r + ').');
  $('dl3mf').onclick = async () => {
    if (!last?.parts.length) return msg('Voeg eerst een toestel toe.');
    if (!window.fflate) return msg('Zip-bibliotheek niet geladen; gebruik STL.');
    report(await saveFile(name() + '.3mf', to3MF(last.parts, window.fflate.zipSync, 'Laadstation')));
  };
  $('dlStl').onclick = async () => {
    if (!last?.parts.length) return msg('Voeg eerst een toestel toe.');
    report(await saveFile(name() + '.stl', toSTL(last.parts)));
  };
  $('dlJson').onclick = async () => report(await saveFile('laadstation-ontwerp.json', new TextEncoder().encode(JSON.stringify(state, null, 2))));
  $('openJson').onchange = async e => {
    const f = e.target.files?.[0]; if (!f) return;
    try { state = normalizeState(JSON.parse(await f.text())); syncGlobalsUI(); $('addDev').innerHTML = deviceOptions(''); preview.firstFit = true; save(); msg('Ontwerp geladen.'); }
    catch { msg('Dit is geen geldig ontwerpbestand.'); }
    e.target.value = '';
  };
}

// ------------------------------------------------------------ preview-knoppen
function wirePreview() {
  $('insert').onclick = () => { preview.insertAll(); setTimeout(renderCards, 50); };
  $('remove').onclick = () => { preview.removeAll(); setTimeout(renderCards, 50); };
  document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => preview.fit(b.dataset.view));
  $('opacity').oninput = e => preview.setOpacity(+e.target.value);
}

// ------------------------------------------------------------ start
async function start(hotData) {
  preview = new Preview($('view'));
  try {
    const wasm = await Module({ locateFile: f => new URL('../vendor/' + f, import.meta.url).href });
    initGeom(wasm);
    await loadDB(new URL('../data/devices.json', import.meta.url).href);
    presets = (await (await fetch(new URL('../data/presets.json', import.meta.url).href)).json()).presets;
  } catch (e) {
    $('loading').textContent = 'Laden mislukt: ' + e.message;
    return;
  }
  $('loading').remove();
  let saved = hotData && Object.keys(hotData).length ? hotData : null;
  if (!saved) try { saved = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { }
  state = normalizeState(saved || JSON.parse(JSON.stringify(presets[0].state)));
  setCustom(state.custom);
  wireSidebar(); wireDialog(); wirePortDialog(); wireExport(); wirePreview(); wireAI();
  syncGlobalsUI();
  rebuild();
  preview.setAllOut();
  setTimeout(() => { preview.insertAll(); setTimeout(renderCards, 100); }, 500);
}

window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
