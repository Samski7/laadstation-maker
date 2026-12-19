# CLAUDE.md — context voor agents die aan Laadstation Maker werken

Lees dit bestand eerst. Het is geschreven om je **weinig tokens** te laten gebruiken:
je hoeft meestal maar één of twee andere bestanden te openen.

## Wat is dit?
Een statische webapp (geen build-stap, geen backend) waarmee mensen een 3D-printbaar
laadstation op maat ontwerpen: gsm, oortjes, horloge, batterij … Ze kiezen toestellen,
zien het live in 3D met een insteek-animatie en downloaden **3MF** of **STL**.

**Kernprincipe:** alle geometrie wordt in de browser berekend met `manifold-3d` (WASM)
uit vaste bouwblokken + een JSON-database. Een laadstation maken kost **0 AI-credits**.
AI wordt alleen gebruikt in `js/ai.js` om de maten van een onbekend toestel op te zoeken
(1 kleine call, model kiesbaar; standaard `claude-sonnet-5-5`). Voeg geen AI toe aan het standaardpad.

## Bestanden (wat staat waar)
| Bestand | Rol | Open je als… |
|---|---|---|
| `data/devices.json` | toestellendatabase (maten, poortpositie) | je toestellen toevoegt/corrigeert — **niet volledig inlezen**, gebruik `grep`/`jq` |
| `data/presets.json` | voorbeeldsets voor de demo | je een voorbeeld toevoegt |
| `js/modules.js` | de houders (dock, slide, saddle, tray) + hun UI-parameters | je een houder aanpast of toevoegt |
| `js/layout.js` | modules schikken, bodemplaat, kabelgroeven, indeling compact/rij/los | je de indeling of groeven aanpast |
| `js/devices.js` | db laden, hoesjes, printers, `resolve(item)` → effectieve maten | je hoesjes/printers toevoegt |
| `js/geom.js` | dunne laag rond manifold (box, rbox, cylX, footHull, cleanup) | zelden |
| `js/preview.js` | three.js-scène, toestel-proxies, animatie | je de 3D-weergave aanpast |
| `js/export.js` | STL/3MF-writer + download-adapter | zelden |
| `js/ai.js` | optionele AI-opzoeking (artifact `sample` of eigen API-key); modellen in `MODELS`, standaard Sonnet | je de AI-prompt of modellijst aanpast |
| `js/portpicker.js` | 3D-klikvenster: gebruiker klikt waar de laadpoort/lader zit → `{face, at}` | je het aanduiden van de poort aanpast |
| `js/main.js` | UI, state, events | je de zijbalk/knoppen aanpast |
| `index.html`, `css/app.css` | opmaak | UI-wijzigingen |
| `tools/build-all.mjs` | rooktest zonder browser | **na elke wijziging draaien** |
| `vendor/` | manifold.js + manifold.wasm + fflate.js (lokaal, niet via CDN) | nooit bewerken |

three.js (0.160.0) staat lokaal in `vendor/three/` en wordt via de importmap in `index.html` geladen; geen CDN nodig.

## Assenstelsels
1. **Toestel (rustpositie)** — in `devices.json`: `size = [breedte x, hoogte y (omhoog), diepte z]`, +z = voorkant/scherm.
   - gsm: rechtop, scherm naar voren → `[breedte, hoogte, dikte]`
   - oplaaddoosje: zoals het op tafel staat
   - horloge: plat, wijzerplaat omhoog → `[breedte kast, dikte, lengte kast]`
2. **Geometrie (modules/layout)** — x rechts, y naar achter (weg van de gebruiker), z omhoog, mm.
   Een toestel met `size [w,h,d]` neemt in een module `x=w`, `y=d`, `z=h` in; de voorkant wijst naar −y.
3. **Preview** — three.js is y-up; `preview.js` hangt alles onder een `root` die −90° om x gedraaid is,
   zodat je overal in z-up mm kan blijven denken.

## Poortpositie (`port`)
`{ "type": "usb-c|micro-usb|lightning|garmin|puck|none", "face": "bottom|back|front|left|right|top|none", "at": [a, b] }`
`at` = offset in mm vanaf het **midden van dat vlak**, langs de twee overige assen in volgorde x,y,z:
- `bottom`/`top` → `[x, z]` (z>0 = naar voren)
- `back`/`front` → `[x, y]` (y>0 = omhoog)
- `left`/`right` → `[y, z]`
Voorbeeld JBL Live Beam 4 (61×31×51, USB-C achteraan, 32 mm van links, 7 mm van onder): `face:"back", at:[1.5,-8.5]`.

`ok: true` = officiële specs of nagemeten; `false` = de app toont "meet na".

Horloges hebben `port.face: "none"`; de plek van de lader op de achterkant staat in `chargerAt: [x, z]`
(mm vanaf het midden van de achterkant; z>0 = richting de voorkant/gebruiker). Standaard `[0,0]`.
Gebruikers kunnen per item de poort of lader aanklikken (`portpicker.js`); dat komt in `item.port` / `item.chargerAt`.

## Module-keuze (automatisch, overschrijfbaar per item)
- `watch` → `saddle` (charger `clip` = uitsparing, `puck` = ronde inkeping + kabelsleuf)
- poort `bottom` → `dock` (rechtop, stekker van onderen, holte onder de bodem)
- poort `back|front|left|right` → `slide` (liggend vak, toestel schuift op een liggende stekker)
- anders → `tray` (bakje, niet laden)

### Module-contract (`js/modules.js`)
`build(dev, p, G)` geeft terug: `{ pos:[Manifold], cuts:[Manifold], grooves:[{x,y,w,h}], proxy:{…}, notes:[…] }`
in lokale coördinaten. `layout.js` normaliseert, voegt de bodemplaat toe, snijdt de groeven door tot
de achterrand. Parameters staan in `MODULES[kind].params` met `def(dev)`, `min`, `max`, `step`:
de UI genereert de invoervelden daar automatisch uit. **Een nieuwe parameter = één regel in die lijst.**

### Nieuwe houder toevoegen (stappen)
1. Schrijf `buildX(dev, p, G)` in `modules.js` volgens het contract.
2. Registreer in `MODULES` (label, `row: 'front'|'back'|'any'`, params).
3. Voeg toe aan `allowedModules()` (en eventueel `autoModule()`).
4. Als de proxy een nieuwe vorm nodig heeft: `preview.js → makeDevice()`.
5. `node tools/build-all.mjs` → alles ✓.

### Nieuw toestel toevoegen (goedkoopst)
Eén regel JSON in `data/devices.json` (kopieer een bestaand item van dezelfde soort),
daarna `node tools/build-all.mjs <deel-van-id>`. Geen code nodig. De app kan zo'n regel ook
genereren: "Eigen toestel" → "Kopieer als JSON".

## State (wat de gebruiker ontwerpt; ook het formaat van "Ontwerp bewaren")
```json
{ "version": 1,
  "global": { "layout": "compact|row|separate", "printer": "bambu-a1", "bed": [256,256],
              "plate": 12, "wall": 3, "clear": 1, "gap": 3, "groove": [10,7] },
  "items": [ { "uid": "p1", "deviceId": "oneplus-nord-3", "case": "rugged",
               "module": "dock", "params": { "tilt": 15 }, "caseSize": [81,168,15],
               "port": { "type": "usb-c", "face": "bottom", "at": [0,0] },   // optioneel: zelf aangeduid, gaat voor op de database
               "chargerAt": [0, 5] } ],                                       // optioneel, horloges: plek lader op de achterkant [x, z]
  "custom": [ /* eigen toestellen, zelfde schema als devices.json */ ],
  "color": "#ff6a1a" }
```
Opgeslagen in `localStorage` (`laadstation-maker:state:v1`). Hou sleutels en betekenis stabiel;
voeg velden toe met een standaardwaarde in `normalizeState()` (main.js) of `GLOBAL_DEFAULTS` (layout.js).

## Lokaal draaien en testen
```bash
npm install                 # manifold-3d + fflate (alleen nodig voor de Node-test)
npm test                    # = node tools/build-all.mjs  → alle toestellen × houders + presets
npm run stl                 # schrijft ook STL's naar out/
python3 -m http.server 8000 # app op http://localhost:8000 (moet via http, niet file://)
```
Na een wijziging aan geometrie: eerst `npm test`, pas daarna eventueel visueel kijken.

## Hosten
Live op **https://samski7.github.io/laadstation-maker/** (GitHub Pages, bron = branch `gh-pages`).
Een wijziging live zetten: committen op `main`, dan `git push origin main main:gh-pages`.
Elders statisch hosten (Netlify, Cloudflare Pages …) kan ook: de map uploaden zoals ze is.
In een **Claude-artifact** werkt het ook: downloads lopen dan via de `downloads`-capability en de
AI-opzoeking via `sample` (zie `export.js → saveFile` en `ai.js`). In een artifact kan de app
`api.anthropic.com` niet rechtstreeks bereiken; daar wordt automatisch `sample` gebruikt.

## Regels om tokens/geld te sparen (voor agents)
- Lees niet de hele repo. Begin bij dit bestand, open dan alleen het bestand uit de tabel.
- `devices.json` nooit volledig in context laden: `grep -n '"id": "samsung' data/devices.json`.
- Test met `node tools/build-all.mjs <filter>` in plaats van een browser.
- Geen frameworks, geen bundler, geen TypeScript-migratie: gewone ES-modules houden het overzichtelijk.
- UI-teksten in het Nederlands (Vlaams), code-commentaar ook.

## Bekende beperkingen / ideeën voor later
- Maten met `ok:false` in `devices.json` zijn geschat: verifiëren en `ok:true` zetten.
- Geen Qi/draadloos-vak (idee: `slide`-variant met ronde uitsparing onder de bodem).
- Losse modules worden niet aan elkaar vastgemaakt (idee: zwaluwstaart of magneetgaatjes).
- Lay-out is een eenvoudige 2-rijen-heuristiek; geen echte bin-packing.
- Geen tekst/naam in reliëf (idee: manifold `CrossSection` + extrude met een fontpad).
- Stekkerkop-maten zijn gemiddelden (`PLUG` in modules.js); gebruikers kunnen ze per houder aanpassen.
