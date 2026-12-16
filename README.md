# Manga Studio

Web-App zum Erstellen von Manga. Du stellst Charaktere mit Beispielbildern vor und schreibst die Story selbst. Die App plant daraus Seiten und Panels und lässt sie zeichnen. Danach setzt sie Sprechblasen, Cover, Farbseite und Kapitelbilder und exportiert den Band als PDF.

Sie läuft komplett im Browser und wird über GitHub Pages veröffentlicht. Es gibt keinen eigenen Server.

**Komplett kostenlos nutzbar:** Text-KI über einen kostenlosen Google-Gemini-Schlüssel (oder per Kopieren mit einem beliebigen KI-Chat), Bilder mit **ComfyUI auf dem eigenen PC** (eigene Grafikkarte) oder unterwegs über AI Horde. Keine Kreditkarte, kein Guthaben.

## Funktionen

- **Charaktere** mit Beispielbildern. Die Text-KI erstellt daraus ein visuelles Design-Datenblatt, das jedem Panel mitgegeben wird. Der OpenAI-Generator nutzt die Bilder zusätzlich direkt als Referenz.
- **Bild aus Beschreibung**: Zu jeder Figur zeichnet die Bild-KI ein Referenzblatt aus dem Design-Datenblatt, auch ganz ohne Beispielbild.
- **Einheitlicher Zeichenstil**: Neue KI-Bilder nehmen sich ein Beispiel an den Beispielbildern der anderen Charaktere (Strich, Schattierung, Proportionen). Hochgeladene Bilder haben Vorrang; abschaltbar unter „Einstellungen & Stil“. Wirkt mit dem OpenAI-Bildgenerator.
- **Versionen einer Figur**: z. B. als Kind, Erwachsene:r, Alt, weibliche oder männliche Version. Die KI beschreibt die Version passend zur Grundfigur. In den Panels wählst du sie als „Name (Version)“ aus.
- **Universum erkennen**: Spielt die Story in einer bekannten Welt (z. B. Undertale), erkennt die KI das, übernimmt Hinweise zum Look und legt auf Wunsch die bekannten Figuren als Charaktere an.
- **Story von Hand**: Die KI teilt sie in Seiten (1–6 Panels), Kameraeinstellungen und Dialoge auf. Alles bleibt editierbar, auch Layouts (13 Vorlagen), Sprechblasenarten und die Reihenfolge. Jedes Panel kann einzeln neu gezeichnet werden.
- **Zeichenstile**: Shōnen, Shōjo, Seinen, Gekiga, Chibi, Retro, Bleistift, Webtoon. **Kolorierung**: Schwarz-Weiß mit Rasterfolie, Graustufen, Farbe, Aquarell. **Leserichtung**: japanisch oder westlich.
- **Cover**: Frontcover, Farbseite/Coverpage, Rückseite mit Klappentext und ein Titelbild pro Kapitel.
- **Stil-Vorbild**: Unter „Einstellungen & Stil“ ein Beispielbild hochladen, nur für den Zeichenstil. Die KI beschreibt daraus Strich, Schattierung, Raster, Proportionen und Farben (ohne Figuren oder Motiv) und was zu vermeiden ist; die Beschreibung ersetzt dann die Stil-Voreinstellung und geht bei jedem Bild vorne mit. Funktioniert mit jedem Bildgenerator, auch kostenlos mit AI Horde.
- **Bilder groß ansehen**: Tippen auf ein Bild (Figuren, Seiten, Cover, Kapitelbilder) öffnet es bildschirmfüllend. Erneut tippen zoomt hinein, wischen blättert, ✕ oder die Zurück-Taste schließt.
- **Export**: einzelne Seiten als PNG oder der ganze Band als PDF (B5). **Sicherung**: das Projekt inklusive Bilder als JSON-Datei, auch zum Übertragen auf ein anderes Gerät.

## Bilder mit ComfyUI auf dem eigenen PC (empfohlen)

Neue Projekte zeichnen standardmäßig mit **ComfyUI** auf dem PC, auf dem die App geöffnet ist: eigene Grafikkarte, keine Warteschlange, volle Größe (~1 Megapixel).

- **Checkpoint** (Grundmodell) und **Modellfamilie** (Illustrious/NoobAI, Pony, SDXL, SD 1.5, Flux) unter „Einstellungen & Stil“ → „ComfyUI“. Die Familie bestimmt Qualitäts-Stichworte, Größe, Schritte, CFG und Sampler.
- **LoRAs**: Stil-LoRAs gelten für jedes Bild; das LoRA einer Figur (mit Triggerwort und Stärke) wird unter „Charaktere“ eingetragen und nur benutzt, wenn die Figur im Bild ist (auch für ihre Versionen). LoRA und Checkpoint müssen zur selben Familie gehören.
- **Stil-Vorbild als Bild**: Mit der Erweiterung ComfyUI_IPAdapter_plus geht das erste Stil-Vorbild direkt als Bild mit (IP-Adapter, Modus „style transfer“), mit einstellbarer Stärke. Ohne die Erweiterung wird nur die Textbeschreibung genutzt.
- **Einrichtung**: In der App gibt es eine Anleitung und zwei Dateien für die Windows-Portable-Version: `ComfyUI_fuer_Manga_Studio.bat` startet ComfyUI mit `--enable-cors-header <Adresse der App>`, `Stil_Vorbild_einrichten.bat` lädt IP-Adapter-Erweiterung und Modelldateien (ca. 3,5 GB).
- Der Browser erlaubt einer https-Seite nur `127.0.0.1`/`localhost` per http. Am Handy also AI Horde nutzen (oder ComfyUI per https erreichbar machen, z. B. mit Tailscale).

## Kostenlose Bilder mit AI Horde (unterwegs)

Ohne eigenen PC zeichnet **AI Horde** (aihorde.net), einem kostenlosen Netzwerk aus Freiwilligen-Grafikkarten.

1. Auf [aihorde.net/register](https://aihorde.net/register) kostenlos einen Schlüssel holen (Google/Discord/GitHub oder nur Benutzername, keine Kreditkarte).
2. In der App unter „Einstellungen & Stil“ → „AI Horde“ einfügen. Ohne Schlüssel ist der anonyme Zugang meist überlastet.
3. Ein Modell wählen, für Manga am besten aus „Anime & Manga“. Ein Bild dauert je nach Andrang Sekunden bis wenige Minuten.

Ohne Kudos (Punkte) zeichnet AI Horde bei Andrang nur bis etwa 576×576 Pixel kostenlos; die App hält sich automatisch daran und nutzt größere Bilder nur, wenn dein Konto genug Kudos hat. Wartezeiten können ohne Kudos lang sein. „Automatisch – Anime“ nutzt mit Kudos moderne XL-Anime-Modelle (Hassaku XL, Nova Anime XL, Animagine XL) in voller Größe; ohne Kudos SD-1.5-Anime-Modelle (MeinaMix, Anything v5, Counterfeit), weil XL-Modelle bei der kleinen Gratis-Größe zu abstraktem Brei zerfallen. Das Gratis-Bild wird mit einem Anime-Hochskalierer nachgeschärft; „Irgendein Modell“ ist schneller, der Stil aber Zufall.

AI Horde kann keine Vorlagenbilder verarbeiten; die Figuren werden nach ihrem Design-Datenblatt gezeichnet.

**Im Hintergrund weiterzeichnen:** Während gezeichnet wird, darf die App am Handy minimiert oder der Bildschirm aus sein. Damit der Browser die Seite nicht einfriert, spielt sie einen unhörbaren Ton ab (Medien-Benachrichtigung „Manga Studio“ mit Fortschritt) und meldet sich per Benachrichtigung, wenn alles fertig ist. Wird die App trotzdem beendet, holt sie offene Aufträge beim nächsten Öffnen ab. AI Horde löscht Aufträge, die 20 Minuten in der Warteschlange stehen, ohne dass ein Server sie übernimmt; die App reiht sie dann automatisch neu ein (bis zu 3-mal). Abschaltbar unter „Einstellungen & Stil“ → „AI Horde“.

## Daten und Schlüssel

- Projekte und Bilder liegen in **IndexedDB im Browser**. Mach regelmäßig unter „Export & Sicherung“ eine Sicherung.
- API-Schlüssel trägst du in der App unter „API-Schlüssel“ ein. Sie bleiben in diesem Browser (localStorage) und gehen nur direkt an den jeweiligen Anbieter (Google, AI Horde, OpenAI).

| Dienst | Wofür | Schlüssel |
|---|---|---|
| Google Gemini | Story-Planung, Charakteranalyse, Versionen, Universum, Cover-Motive | **kostenlos** auf aistudio.google.com/apikey, ohne Kreditkarte (Tageslimit) |
| KI-Chat zum Kopieren | wie Gemini, ganz ohne Schlüssel | ChatGPT, Gemini, Le Chat … im Browser |
| AI Horde | Panels zeichnen | **kostenlos** auf aihorde.net/register |
| OpenAI Bild-API (optional) | Panels zeichnen, mit Charakter-Referenzbildern | **kostenpflichtig**, platform.openai.com |
| Stable Diffusion lokal (optional) | Panels zeichnen, kostenlos auf eigener Grafikkarte | WebUI mit `--api --cors-allow-origins=<Seitenadresse>` |
| Platzhalter | Testen ohne Schlüssel | – |

### Ohne Text-KI-Schlüssel

Ohne Gemini-Schlüssel öffnet die App bei jedem KI-Schritt einen Dialog:
1. **Prompt kopieren**
2. In einem neuen Chat bei einer KI deiner Wahl einfügen (ChatGPT, Gemini, Le Chat …). Für die Charakteranalyse hängst du dort die Beispielbilder an.
3. Die Antwort kopieren und in der App einfügen.

Bei der Seitenplanung antwortet die KI mit JSON. Die App liest es tolerant ein, Text drumherum und Kommas am Ende sind kein Problem.

## Als App aufs Handy

Die Seite lässt sich wie eine App installieren:
- **iPhone (Safari):** Teilen-Symbol → „Zum Home-Bildschirm“.
- **Android (Chrome):** Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.

Die Daten liegen auf dem jeweiligen Gerät. Zum Übertragen zwischen PC und Handy nutzt du „Projekt sichern“ / „Sicherung laden“.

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
src/ai.js              Text-KI (Gemini oder Kopierweg): Charakteranalyse, Versionen, Universum, Kapitelplanung (JSON-Schema), Cover-Motive
src/cast.js            Figuren und ihre Versionen (Namen, Referenzbilder)
src/background.js      Hintergrund-Modus fürs Handy, Benachrichtigungen
src/lightbox.js        Bildbetrachter (Bilder groß ansehen, zoomen, blättern)
src/imageProviders.js  Bildgeneratoren (Platzhalter, AI Horde, OpenAI, Stable Diffusion)
src/comfy.js           ComfyUI: Workflow (Checkpoint, LoRAs, IP-Adapter), Abruf, Startdateien
src/generate.js        Generierungs-Pipeline
src/compose.js         Seiten/Cover als SVG: Panels, Rahmen, Sprechblasen, Titel
src/render.js          SVG → PNG im Browser, Bild-Hilfen
src/presets.js         Stile, Farbmodi, Seitenlayouts
src/store.js           IndexedDB-Speicher, Einstellungen, Sicherung
src/export.js          PDF-Export
```
