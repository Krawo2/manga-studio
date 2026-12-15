// Prüft und bereinigt eine Seitenplanung – egal ob sie von der API kommt
// oder als Chat-Antwort aus claude.ai eingefügt wurde.
import { SHOTS } from './presets.js';

const KINDS = ['speech', 'thought', 'shout', 'narration', 'sfx'];
const str = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());

export function normalizePages(pages) {
  if (!Array.isArray(pages)) throw new Error('In der Antwort fehlt die Seitenliste („pages“).');
  const out = pages
    .map((pg) => {
      const panels = (Array.isArray(pg?.panels) ? pg.panels : []).slice(0, 6).map((pn) => ({
        description: str(pn?.description),
        shot: SHOTS.includes(pn?.shot) ? pn.shot : 'medium',
        characters: (Array.isArray(pn?.characters) ? pn.characters : []).map(str).filter(Boolean),
        dialogue: (Array.isArray(pn?.dialogue) ? pn.dialogue : [])
          .map((d) => ({ speaker: str(d?.speaker), text: str(d?.text), kind: KINDS.includes(d?.kind) ? d.kind : 'speech' }))
          .filter((d) => d.text),
      }));
      return { panels };
    })
    .filter((pg) => pg.panels.length);
  if (!out.length) throw new Error('Die Antwort enthält keine Seiten mit Panels.');
  return out;
}

// Holt das JSON aus einer Chat-Antwort: Codeblock oder erstes {...}, mit
// Nachsicht bei typischen Fehlern (Anführungszeichen, Kommas am Ende).
export function parsePlanAnswer(text) {
  const raw = String(text || '').trim();
  if (!raw) throw new Error('Bitte zuerst Claudes Antwort einfügen.');
  const block = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  let json = block ? block[1] : raw;
  const start = json.indexOf('{');
  const end = json.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('In der Antwort wurde kein JSON gefunden. Hast du die ganze Antwort kopiert?');
  json = json.slice(start, end + 1);
  const attempts = [
    json,
    json.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, '$1'),
  ];
  for (const candidate of attempts) {
    try {
      const data = JSON.parse(candidate);
      return normalizePages(Array.isArray(data) ? data : data.pages);
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
    }
  }
  throw new Error('Die Antwort ist kein gültiges JSON – vermutlich wurde sie abgeschnitten. Bitte Claude im Chat „Bitte die komplette JSON-Antwort noch einmal“ schreiben, oder weniger Seiten anfordern.');
}
