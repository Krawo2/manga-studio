# Manga Studio

Web-App zum Erstellen von Manga. Du stellst Charaktere mit Beispielbildern vor und schreibst die Story selbst. Die App plant daraus Seiten und Panels und lässt sie zeichnen. Danach setzt sie Sprechblasen, Cover, Farbseite und Kapitelbilder und exportiert den Band als PDF.

Sie läuft komplett im Browser und wird über GitHub Pages veröffentlicht. Es gibt keinen eigenen Server.

## Funktionen

- **Charaktere** mit Beispielbildern. Claude erstellt daraus ein visuelles Design-Datenblatt, das jedem Panel mitgegeben wird. Der OpenAI-Generator nutzt die Bilder zusätzlich direkt als Referenz.
- **Story von Hand**: Claude teilt sie in Seiten (1–6 Panels), Kameraeinstellungen und Dialoge auf. Alles bleibt editierbar, auch Layouts (13 Vorlagen), Sprechblasenarten und die Reihenfolge. Jedes Panel kann einzeln neu gezeichnet werden.
- **Zeichenstile**: Shōnen, Shōjo, Seinen, Gekiga, Chibi, Retro, Bleistift, Webtoon. **Kolorierung**: Schwarz-Weiß mit Rasterfolie, Graustufen, Farbe, Aquarell. **Leserichtung**: japanisch oder westlich.
- **Cover**: Frontcover, Farbseite/Coverpage, Rückseite mit Klappentext und ein Titelbild pro Kapitel.
- **Export**: einzelne Seiten als PNG oder der ganze Band als PDF (B5). **Sicherung**: das Projekt inklusive Bilder als JSON-Datei, auch zum Übertragen auf ein anderes Gerät.

## Daten und Schlüssel

- Projekte und Bilder liegen in **IndexedDB im Browser**. Mach regelmäßig unter „Export & Sicherung“ eine Sicherung.
- API-Schlüssel trägst du in der App unter „API-Schlüssel“ ein. Sie bleiben in diesem Browser (localStorage) und gehen nur direkt an api.anthropic.com bzw. api.openai.com.

| Dienst | Wofür | Schlüssel |
|---|---|---|
| Claude (`claude-opus-5-5`) | Story-Planung, Charakteranalyse, Cover-Motive | platform.claude.com → API Keys |
| OpenAI Bild-API | Panels zeichnen, mit Charakter-Referenzbildern | platform.openai.com |
| Stable Diffusion lokal (optional) | Panels zeichnen, kostenlos auf eigener Grafikkarte | WebUI mit `--api --cors-allow-origins=<Seitenadresse>` |
| Platzhalter | Testen ohne Schlüssel | – |

## Entwicklung

```bash
npm install
npm run dev      # lokaler Entwicklungsserver
npm test         # Tests (Layouts, Seitensatz)
npm run build    # → dist/
```

## Veröffentlichung

Jeder Push auf `main` baut die App und veröffentlicht sie über `.github/workflows/deploy.yml` auf GitHub Pages. Einmalig nötig: **Settings → Pages → Source: „GitHub Actions“**.

## Aufbau

```
src/main.js            Oberfläche
src/claude.js          Claude: Charakteranalyse, Kapitelplanung (JSON-Schema), Cover-Motive
src/imageProviders.js  Bildgeneratoren (Platzhalter, OpenAI, Stable Diffusion) – leicht erweiterbar
src/generate.js        Generierungs-Pipeline
src/compose.js         Seiten/Cover als SVG: Panels, Rahmen, Sprechblasen, Titel
src/render.js          SVG → PNG im Browser, Bild-Hilfen
src/presets.js         Stile, Farbmodi, Seitenlayouts
src/store.js           IndexedDB-Speicher, Einstellungen, Sicherung
src/export.js          PDF-Export
```
