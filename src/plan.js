// Prüft und bereinigt eine Seitenplanung – egal ob sie von der API kommt
// oder als Chat-Antwort aus einem KI-Chat eingefügt wurde.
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
export function extractJson(text) {
  const raw = String(text || '').trim();
  if (!raw) throw new Error('Bitte zuerst die Antwort der KI einfügen.');
  const block = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  let json = block ? block[1] : raw;
  const start = json.indexOf('{');
  const end = json.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('In der Antwort wurde kein JSON gefunden. Hast du die ganze Antwort kopiert?');
  json = json.slice(start, end + 1);
  for (const candidate of [json, json.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, '$1')]) {
    try {
      return JSON.parse(candidate);
    } catch { /* nächste Variante */ }
  }
  throw new Error('Die Antwort ist kein gültiges JSON – vermutlich wurde sie abgeschnitten. Bitte im Chat „Bitte die komplette JSON-Antwort noch einmal“ schreiben, oder weniger Seiten anfordern.');
}

export function parsePlanAnswer(text) {
  const data = extractJson(text);
  return normalizePages(Array.isArray(data) ? data : data.pages);
}

// Ergebnis der Universum-Erkennung bereinigen.
export function normalizeUniverse(data) {
  if (!data || typeof data !== 'object') throw new Error('Unerwartete Antwort.');
  const universe = str(data.universe);
  return {
    universe,
    confidence: ['high', 'medium', 'low', 'none'].includes(data.confidence) ? data.confidence : universe ? 'medium' : 'none',
    summary: str(data.summary),
    notes: str(data.notes),
    characters: (Array.isArray(data.characters) ? data.characters : [])
      .map((c) => ({ name: str(c?.name), description: str(c?.description), appearance: str(c?.appearance) }))
      .filter((c) => c.name)
      .slice(0, 10),
  };
}

export const parseUniverseAnswer = (text) => normalizeUniverse(extractJson(text));

// Antwort der Stilanalyse: „STYLE: …“ und „AVOID: …“ (tolerant: auch nur eine Zeile ohne Präfix)
export function parseStyleAnswer(text) {
  const clean = String(text || '').replace(/```\w*/g, '').replace(/[*_"„“]/g, '').trim();
  if (!clean) throw new Error('Bitte zuerst die Antwort der KI einfügen.');
  const grab = (key) => (clean.match(new RegExp(`${key}\\s*:\\s*([^\\n]+)`, 'i')) || [])[1]?.trim() || '';
  const description = grab('STYLE') || clean.split('\n').find((l) => !/^\s*AVOID\s*:/i.test(l))?.trim() || '';
  if (!description) throw new Error('In der Antwort wurde keine Stilbeschreibung gefunden.');
  return { description: description.replace(/[.\s]+$/, ''), avoid: grab('AVOID').replace(/[.\s]+$/, '') };
}
