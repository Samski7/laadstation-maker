# Laadstation Maker

Ontwerp in je browser een 3D-printbaar laadstation voor je eigen toestellen:
gsm (met of zonder hoesje), oortjes, smartwatch, batterijen … en download het als **3MF** of **STL**.

## Voor gebruikers
1. Kies een voorbeeld of voeg je toestellen toe. Staat je toestel er niet tussen, kies dan
   **Eigen toestel invoeren**: meet breedte, hoogte en diepte, en geef aan waar de laadpoort zit.
   Heb je AI ingesteld, dan kan de app de maten ook opzoeken.
2. Kies je printer: de app zegt meteen of het ontwerp op je printbed past.
3. Kies de indeling: **Compact blok**, **Op één rij** of **Losse modules** (voor kleine printers).
4. Bekijk het in 3D en druk op **Erin schuiven** om te zien hoe alles erin past.
5. Download de **3MF** en open die in je slicer (Bambu Studio, PrusaSlicer, OrcaSlicer, Cura).

Printtips: PLA of PETG, 0,2 mm laagdikte, 15 % infill, geen supports nodig.
Leg elke laadkabel in zijn groef onderaan en zet de stekker na het passen vast met een druppel lijm.

## Voor ontwikkelaars
Statische site, geen build-stap. Zie **CLAUDE.md** voor de architectuur, de assenstelsels,
de datamodellen en hoe je toestellen of houders toevoegt.

```bash
npm install && npm test          # rooktest: bouwt elk toestel in elke houder
python3 -m http.server 8000      # open http://localhost:8000
```

AI is optioneel en wordt alleen gebruikt om onbekende toestellen op te zoeken
(eigen Anthropic API-key in de instellingen, of automatisch via Claude wanneer de app
als Claude-artifact draait).
