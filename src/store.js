// Speicherung im Browser (IndexedDB): Projekte als Objekte, Bilder als Blobs.
const DB_NAME = 'manga-studio';
let dbPromise;

function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('projects', { keyPath: 'id' });
      req.result.createObjectStore('images');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(storeName, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(storeName, mode);
    const result = fn(t.objectStore(storeName));
    t.oncomplete = () => resolve(result?.result ?? result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Speichern abgebrochen (Speicher voll?)'));
  });
}

export const newId = () => crypto.randomUUID().slice(0, 8);

export async function listProjects() {
  const all = await tx('projects', 'readonly', (s) => s.getAll());
  return all.map((p) => ({ id: p.id, title: p.title, updatedAt: p.updatedAt }))
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

export async function loadProject(id) {
  const p = await tx('projects', 'readonly', (s) => s.get(id));
  if (!p) throw new Error('Projekt nicht gefunden');
  return p;
}

export async function saveProject(p) {
  p.updatedAt = new Date().toISOString();
  await tx('projects', 'readwrite', (s) => s.put(p));
  return p;
}

// Serialisiert Änderungen pro Projekt, damit parallele Bild-Jobs sich nicht überschreiben.
let chain = Promise.resolve();
export function updateProject(id, mutate) {
  const run = chain.then(async () => {
    const p = await loadProject(id);
    await mutate(p);
    return saveProject(p);
  });
  chain = run.catch(() => {});
  return run;
}

export function blankProject(title = 'Mein Manga') {
  return {
    id: newId(),
    title,
    author: '',
    volume: 1,
    language: 'Deutsch',
    style: 'shonen',
    colorMode: 'bw',
    readingDirection: 'rtl',
    imageProvider: 'comfyui',
    hordeModel: '',
    worldNotes: '',
    characters: [],
    chapters: [],
    covers: {
      front: { prompt: '', image: null },
      colorPage: { prompt: '', image: null },
      back: { prompt: '', image: null, blurb: '' },
    },
    createdAt: new Date().toISOString(),
  };
}

export async function createProject(title) {
  return saveProject(blankProject(title));
}

export async function deleteProject(id) {
  const p = await loadProject(id);
  for (const name of allImages(p)) await deleteImage(name);
  await tx('projects', 'readwrite', (s) => s.delete(id));
}

// --- Bilder ---------------------------------------------------------------

export async function saveImage(blob) {
  const name = `${Date.now()}-${newId()}`;
  await tx('images', 'readwrite', (s) => s.put(blob, name));
  return name;
}

export async function getImage(name) {
  if (!name) return null;
  return tx('images', 'readonly', (s) => s.get(name));
}

export async function deleteImage(name) {
  await tx('images', 'readwrite', (s) => s.delete(name));
}

export function allImages(p) {
  const names = [];
  for (const c of p.characters) {
    names.push(...c.images);
    for (const v of c.variants || []) names.push(...(v.images || []));
  }
  for (const ch of p.chapters) {
    if (ch.titleImage?.image) names.push(ch.titleImage.image);
    for (const pg of ch.pages) for (const pn of pg.panels) if (pn.image) names.push(pn.image);
  }
  for (const c of Object.values(p.covers)) if (c.image) names.push(c.image);
  names.push(...(p.styleRef?.images || []));
  return names;
}

export function findChapter(p, chapterId) {
  const ch = p.chapters.find((c) => c.id === chapterId);
  if (!ch) throw new Error('Kapitel nicht gefunden');
  return ch;
}

// --- Einstellungen (pro Gerät, nur in diesem Browser) ----------------------

const SETTINGS_KEY = 'manga-studio-settings';
// Früher gab es einen Claude-Schlüssel – der wird entfernt, die App nutzt Anthropic nicht mehr.
(() => {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    if ('anthropicKey' in raw) { delete raw.anthropicKey; localStorage.setItem(SETTINGS_KEY, JSON.stringify(raw)); }
  } catch { /* nichts zu tun */ }
})();

export function loadSettings() {
  try { return { openaiKey: '', openaiModel: 'gpt-image-1', openaiQuality: 'medium', a1111Url: '', comfyUrl: 'http://127.0.0.1:8188', hordeKey: '', geminiKey: '', geminiModel: '', concurrency: 2, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; }
  catch { return { openaiKey: '', openaiModel: 'gpt-image-1', openaiQuality: 'medium', a1111Url: '', comfyUrl: 'http://127.0.0.1:8188', hordeKey: '', geminiKey: '', geminiModel: '', concurrency: 2 }; }
}
export function saveSettings(s) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

// --- Sicherung: Projekt inkl. Bilder als eine JSON-Datei -------------------

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

export async function exportBackup(id) {
  const p = await loadProject(id);
  const images = {};
  for (const name of new Set(allImages(p))) {
    const blob = await getImage(name);
    if (blob) images[name] = await blobToDataUrl(blob);
  }
  return new Blob([JSON.stringify({ format: 'manga-studio-backup', version: 1, project: p, images })], { type: 'application/json' });
}

export async function importBackup(file) {
  const data = JSON.parse(await file.text());
  if (data.format !== 'manga-studio-backup') throw new Error('Das ist keine Manga-Studio-Sicherung.');
  const p = data.project;
  // Neue IDs für Bilder vergeben, damit nichts mit vorhandenen kollidiert
  const rename = {};
  for (const [name, url] of Object.entries(data.images || {})) {
    const blob = await (await fetch(url)).blob();
    rename[name] = await saveImage(blob);
  }
  const map = (n) => (n ? rename[n] || null : n);
  for (const c of p.characters) {
    c.images = c.images.map(map).filter(Boolean);
    for (const v of c.variants || []) v.images = (v.images || []).map(map).filter(Boolean);
  }
  for (const ch of p.chapters) {
    if (ch.titleImage) ch.titleImage.image = map(ch.titleImage.image);
    for (const pg of ch.pages) for (const pn of pg.panels) pn.image = map(pn.image);
  }
  for (const c of Object.values(p.covers)) c.image = map(c.image);
  p.aiImages = (p.aiImages || []).map(map).filter(Boolean);
  if (p.styleRef) p.styleRef.images = (p.styleRef.images || []).map(map).filter(Boolean);
  const existing = await listProjects();
  if (existing.some((e) => e.id === p.id)) p.id = newId();
  return saveProject(p);
}
