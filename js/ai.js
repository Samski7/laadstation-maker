// ai.js — OPTIONEEL: maten van een onbekend toestel laten opzoeken door Claude.
// Dit is de enige plek in de app die AI gebruikt. Al de rest (geometrie, preview,
// export) draait lokaal en kost niets.
//
// Twee routes:
//  1. In een Claude-artifact: de 'sample'-capability (gebruikt de limieten van de kijker).
//  2. Zelf gehost: de eigen Anthropic API-key van de gebruiker (blijft in deze browser).
// Elke opzoeking is één kleine vraag (~1–2k tokens + max. 3 webzoekopdrachten).
// Het model is kiesbaar (MODELS hieronder); standaard Sonnet.

const KEY = 'laadstation-maker:apikey';
const MODEL_KEY = 'laadstation-maker:model';
export const DEFAULT_MODEL = 'claude-sonnet-5-5';
/** Modellen in de keuzelijst. Voeg hier een regel toe voor een ander model. */
export const MODELS = [
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 — nauwkeurig (aanrader)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 — snelst en goedkoopst' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 — grondigst, duurst' },
];

export function getApiKey() { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } }
export function setApiKey(k) { try { k ? localStorage.setItem(KEY, k) : localStorage.removeItem(KEY); } catch { } }
export function getModel() { try { return localStorage.getItem(MODEL_KEY) || DEFAULT_MODEL; } catch { return DEFAULT_MODEL; } }
export function setModel(m) { try { localStorage.setItem(MODEL_KEY, m || DEFAULT_MODEL); } catch { } }

let samplePromise = null;
function getSample() {
  if (!samplePromise) samplePromise = (window.claude?.use ? window.claude.use('sample') : Promise.resolve(null)).catch(() => null);
  return samplePromise;
}

/** 'artifact' | 'apikey' | null */
export async function aiMode() {
  if (await Promise.race([getSample(), new Promise(r => setTimeout(() => r(null), 1500))])) return 'artifact';
  return getApiKey() ? 'apikey' : null;
}

function prompt(query, cat) {
  return `Je helpt een app die 3D-printbare laadstations maakt. Zoek de officiële afmetingen op van dit toestel: "${query}" (categorie: ${cat}).
Antwoord ALLEEN met één JSON-object, zonder uitleg, in dit schema:
{"brand":string,"model":string,"cat":"phone"|"earbuds"|"watch"|"battery"|"other",
 "size":[breedte,hoogte,diepte] in mm in RUSTPOSITIE,
 "port":{"type":"usb-c"|"micro-usb"|"lightning"|"garmin"|"puck"|"none","face":"bottom"|"back"|"front"|"left"|"right"|"top"|"none","at":[a,b]},
 "charger":null of {"kind":"clip","size":[l,b]} of {"kind":"puck","dia":mm,"t":mm},
 "src":"bron (domein)","confidence":"high"|"medium"|"low"}
Rustpositie: gsm rechtop met scherm naar voren (breedte, hoogte, dikte). Oplaaddoosje van oortjes: zoals het op tafel staat (breedte, hoogte, diepte). Horloge plat, wijzerplaat omhoog: [breedte kast, dikte, lengte kast].
port.face = het vlak met de laadpoort in die rustpositie. port.at = offset in mm vanaf het midden van dat vlak langs de twee andere assen in volgorde x,y,z (+z = voorkant); [0,0] als gecentreerd of onbekend.
Horloges: port.face = "none" en vul charger in. Gebruik officiële specs; als je moet schatten, zet confidence op "low".`;
}

function parseJson(text) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Geen JSON in het antwoord');
  return JSON.parse(m[0]);
}

/** Zoekt een toestel op; geeft een device-object terug (nog niet opgeslagen). */
export async function lookupDevice(query, cat = 'phone') {
  const mode = await aiMode();
  if (!mode) throw new Error('Geen AI beschikbaar: vul in Instellingen een API-key in.');
  let data;
  if (mode === 'artifact') {
    const sample = await getSample();
    const lim = await sample.limits?.().catch(() => ({})) || {};
    const opts = { webSearch: !!lim.webSearch, cache: true, model: getModel(), modelTier: 'default' };
    const r = await sample(prompt(query, cat), opts);
    data = parseJson(r.text);
  } else {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': getApiKey(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: getModel(),
        max_tokens: 800,
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }],
        messages: [{ role: 'user', content: prompt(query, cat) }],
      }),
    });
    if (!res.ok) throw new Error(`API-fout ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j = await res.json();
    const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
    data = parseJson(text);
  }
  return normalize(data, query, cat);
}

function normalize(d, query, cat) {
  const num = v => Math.max(1, Math.min(400, +v || 0));
  const size = Array.isArray(d.size) && d.size.length === 3 ? d.size.map(num) : [70, 150, 9];
  const face = ['bottom', 'back', 'front', 'left', 'right', 'top', 'none'].includes(d.port?.face) ? d.port.face : 'bottom';
  const at = Array.isArray(d.port?.at) ? d.port.at.slice(0, 2).map(v => +v || 0) : [0, 0];
  return {
    id: 'custom-' + String(`${d.brand || ''}-${d.model || query}`).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    cat: ['phone', 'earbuds', 'watch', 'battery', 'other'].includes(d.cat) ? d.cat : cat,
    brand: String(d.brand || '').slice(0, 40), model: String(d.model || query).slice(0, 60),
    size, port: { type: String(d.port?.type || 'usb-c'), face, at },
    charger: d.charger && typeof d.charger === 'object' ? d.charger : null,
    src: 'AI: ' + String(d.src || 'onbekend').slice(0, 60), ok: false, confidence: d.confidence || 'low',
  };
}
