// Besetzung: Charaktere und ihre Versionen (z. B. „Aiko (Kind)“) als eine Liste.
// Panels verweisen per Name darauf; eine Version heißt „Name (Version)“.

export const VARIANT_PRESETS = ['Kind', 'Jugendlich', 'Erwachsen', 'Alt', 'Weibliche Version', 'Männliche Version'];

const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

export function castName(character, variant) {
  return variant ? `${character.name} (${variant.label})` : character.name;
}

// Alle wählbaren Einträge: erst der Charakter, dann seine Versionen.
export function castList(project) {
  const out = [];
  for (const c of project.characters || []) {
    out.push({ key: castName(c), character: c, variant: null, appearance: c.appearance || c.description || '', images: c.images || [] });
    for (const v of c.variants || []) {
      out.push({
        key: castName(c, v),
        character: c,
        variant: v,
        appearance: v.appearance || [c.appearance || c.description, `Variant: ${v.label}`].filter(Boolean).join('. '),
        // Ohne eigene Bilder dienen die Bilder des Grundcharakters als Referenz (Gesicht, Farben).
        images: v.images?.length ? v.images : c.images || [],
      });
    }
  }
  return out;
}

// Findet die Einträge zu den Namen eines Panels (Groß-/Kleinschreibung egal).
export function resolveCast(project, names) {
  const list = castList(project);
  const result = [];
  for (const name of names || []) {
    const n = norm(name);
    const hit = list.find((e) => norm(e.key) === n)
      // „Aiko(Kind)“ oder „Aiko – Kind“ tolerieren
      || list.find((e) => e.variant && norm(`${e.character.name} ${e.variant.label}`) === n.replace(/[()–-]/g, ' ').replace(/\s+/g, ' ').trim());
    if (hit && !result.includes(hit)) result.push(hit);
  }
  return result;
}

// Beim Umbenennen eines Charakters/einer Version die Verweise in allen Panels mitziehen.
export function renameInPanels(project, oldName, newName) {
  if (!oldName || oldName === newName) return;
  const o = norm(oldName);
  for (const ch of project.chapters || []) {
    for (const pg of ch.pages || []) {
      for (const pn of pg.panels || []) {
        pn.characters = (pn.characters || []).map((n) => {
          if (norm(n) === o) return newName;
          // Versionen des umbenannten Charakters: „Alt (Kind)“ → „Neu (Kind)“
          if (norm(n).startsWith(`${o} (`)) return newName + n.slice(oldName.length);
          return n;
        });
      }
    }
  }
}

// Stil-Vorbilder: je ein Beispielbild der ANDEREN Charaktere, damit neue KI-Bilder
// denselben Zeichenstil treffen. Hochgeladene Beispielbilder haben Vorrang vor KI-Bildern.
export function styleExampleIds(project, excludeCharacterIds = [], max = 3) {
  if (project.styleFromOthers === false) return [];
  const ai = new Set(project.aiImages || []);
  const others = project.characters.filter((c) => !excludeCharacterIds.includes(c.id));
  const pick = (allowAi) => others
    .map((c) => [...c.images, ...(c.variants || []).flatMap((v) => v.images || [])].find((img) => allowAi || !ai.has(img)))
    .filter(Boolean);
  const uploaded = pick(false);
  return (uploaded.length ? uploaded : pick(true)).slice(0, max);
}
