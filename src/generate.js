// Generierungs-Pipeline. Alle Funktionen melden Fortschritt über progress({done,total,message}).
import { STYLES, COLOR_MODES, PAGE, panelRects, defaultLayout } from './presets.js';
import { updateProject, loadProject, saveImage, getImage, deleteImage, findChapter, newId, loadSettings } from './store.js';
import { getProvider } from './imageProviders.js';
import * as claude from './claude.js';
import { normalizePages } from './plan.js';
import { resolveCast, styleExampleIds } from './cast.js';

const noop = () => {};

// --- Prompt-Bau -----------------------------------------------------------

const NO_TEXT = 'no text, no letters, no speech bubbles, no captions, no watermark, no signature, no panel borders';

function negativePrompt(project) {
  const base = 'text, letters, speech bubble, watermark, signature, logo, lowres, blurry, bad anatomy, extra fingers, deformed hands';
  return project.colorMode === 'bw' || project.colorMode === 'grayscale' ? `${base}, color, colorful` : base;
}

export function buildPrompt(project, description, characterNames, shot) {
  const cast = resolveCast(project, characterNames);
  const charText = cast.length
    ? ' Character designs (keep consistent): ' + cast.map((e) => `${e.key}: ${e.appearance}`).join(' | ')
    : '';
  const world = project.universe?.name ? ` Setting: the world of ${project.universe.name}${project.universe.notes ? ` (${project.universe.notes})` : ''}.` : '';
  return `${STYLES[project.style].prompt}, ${COLOR_MODES[project.colorMode].prompt}. ${shot ? `Camera: ${shot} shot. ` : ''}${description}.${charText}${world} ${NO_TEXT}.`;
}

async function referenceImages(project, characterNames) {
  const refs = [];
  for (const e of resolveCast(project, characterNames)) {
    for (const img of e.images.slice(0, 2)) {
      const blob = await getImage(img);
      if (blob) refs.push(blob);
    }
  }
  return refs.slice(0, 8);
}

async function blobs(ids) {
  const out = [];
  for (const id of ids) {
    const blob = await getImage(id);
    if (blob) out.push(blob);
  }
  return out;
}

function targetSize(w, h) {
  const s = 1024 / Math.max(w, h);
  return { width: Math.round(w * s), height: Math.round(h * s) };
}

async function renderImage(project, { prompt, characters, width, height, seedText, onStatus }) {
  const provider = getProvider(project.imageProvider);
  const openai = project.imageProvider === 'openai';
  const references = openai ? await referenceImages(project, characters) : [];
  const inPanel = resolveCast(project, characters).map((e) => e.character.id);
  const styleReferences = openai ? (await blobs(styleExampleIds(project, inPanel))).slice(0, Math.max(0, 8 - references.length)) : [];
  const blob = await provider.generate({
    prompt,
    negative: negativePrompt(project),
    width,
    height,
    references,
    styleReferences,
    model: project.hordeModel || '',
    onStatus,
    color: project.colorMode === 'color' || project.colorMode === 'watercolor',
    seedText,
  });
  return saveImage(blob);
}

// --- Kapitel planen -------------------------------------------------------

export async function planChapter(projectId, chapterId, progress = noop) {
  progress({ message: 'Claude plant Seiten und Panels…', total: 1 });
  const project = await loadProject(projectId);
  const chapter = findChapter(project, chapterId);
  if (!chapter.story?.trim()) throw new Error('Das Kapitel hat noch keinen Story-Text.');
  const plannedPages = await claude.planChapter(project, chapter);
  await applyPlan(projectId, chapterId, plannedPages);
  progress({ done: 1, message: `${plannedPages.length} Seiten geplant` });
}

// Übernimmt eine Planung (von der API oder aus dem claude.ai-Chat) ins Kapitel.
export async function applyPlan(projectId, chapterId, plannedPages) {
  const pages = normalizePages(plannedPages);
  await updateProject(projectId, (p) => {
    findChapter(p, chapterId).pages = pages.map((pg) => ({
      id: newId(),
      layout: defaultLayout(pg.panels.length),
      panels: pg.panels.map((pn) => ({ id: newId(), ...pn, image: null })),
    }));
  });
  return pages.length;
}

// --- Panel-Bilder ---------------------------------------------------------

export async function generatePanel(projectId, chapterId, pageId, panelId, onStatus) {
  const project = await loadProject(projectId);
  const chapter = findChapter(project, chapterId);
  const page = chapter.pages.find((p) => p.id === pageId);
  const idx = page.panels.findIndex((p) => p.id === panelId);
  const panel = page.panels[idx];
  const rect = panelRects(page.layout, project.readingDirection)[idx] || { w: PAGE.width, h: PAGE.height };
  const image = await renderImage(project, {
    prompt: buildPrompt(project, panel.description, panel.characters, panel.shot),
    characters: panel.characters,
    ...targetSize(rect.w, rect.h),
    seedText: panel.id,
    onStatus,
  });
  let old = null;
  await updateProject(projectId, (p) => {
    const pn = findChapter(p, chapterId).pages.find((x) => x.id === pageId)?.panels.find((x) => x.id === panelId);
    if (pn) { old = pn.image; pn.image = image; }
  });
  if (old && old !== image) await deleteImage(old);
  return image;
}

export async function generateChapterImages(projectId, chapterId, { onlyMissing = true } = {}, progress = noop) {
  const project = await loadProject(projectId);
  const chapter = findChapter(project, chapterId);
  const todo = [];
  for (const page of chapter.pages) for (const panel of page.panels) if (!onlyMissing || !panel.image) todo.push([page.id, panel.id]);
  progress({ total: todo.length, done: 0, message: `${todo.length} Panels werden gezeichnet…` });
  // AI Horde: anonym nicht zu viele Aufträge gleichzeitig, sonst „TooManyPrompts“
  const max = project.imageProvider === 'horde' ? 3 : 6;
  const concurrency = Math.min(max, Math.max(1, Number(loadSettings().concurrency) || 2));
  let next = 0;
  let finished = 0;
  const failures = [];
  async function worker() {
    while (next < todo.length) {
      const n = next + 1;
      const [pageId, panelId] = todo[next++];
      try {
        await generatePanel(projectId, chapterId, pageId, panelId, (msg) => progress({ message: `Panel ${n}/${todo.length}: ${msg}` }));
      } catch (e) {
        failures.push(e.message);
      }
      finished++;
      progress({ done: finished, message: `Panel ${finished} von ${todo.length} fertig` });
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));
  if (failures.length) throw new Error(`${failures.length} Panel(s) fehlgeschlagen: ${failures[0]}`);
}

// --- Cover & Kapitelbilder ------------------------------------------------

export async function generateCover(projectId, kind, { idea, prompt: givenPrompt } = {}, progress = noop) {
  const project = await loadProject(projectId);
  let prompt = givenPrompt?.trim();
  if (!prompt) {
    progress({ message: 'Claude entwirft das Motiv…' });
    prompt = await claude.coverPrompt(project, kind, null, idea);
  }
  progress({ message: 'Bild wird gezeichnet…' });
  const chars = project.characters.map((c) => c.name);
  const fullPrompt = buildPrompt(project, prompt, chars.filter((n) => prompt.includes(n)), null);
  const image = await renderImage(project, { prompt: fullPrompt, characters: chars.filter((n) => prompt.includes(n)), width: 724, height: 1024, seedText: kind + Date.now(), onStatus: (message) => progress({ message }) });
  const old = project.covers[kind]?.image;
  await updateProject(projectId, (p) => {
    p.covers[kind] = { ...p.covers[kind], prompt, image };
  });
  if (old) await deleteImage(old);
}

export async function generateChapterTitle(projectId, chapterId, { idea, prompt: givenPrompt } = {}, progress = noop) {
  const project = await loadProject(projectId);
  const chapter = findChapter(project, chapterId);
  let prompt = givenPrompt?.trim();
  if (!prompt) {
    progress({ message: 'Claude entwirft das Kapitelbild…' });
    prompt = await claude.coverPrompt(project, 'chapter', chapter, idea);
  }
  progress({ message: 'Bild wird gezeichnet…' });
  const chars = project.characters.map((c) => c.name).filter((n) => prompt.includes(n));
  const image = await renderImage(project, { prompt: buildPrompt(project, prompt, chars, null), characters: chars, width: 724, height: 1024, seedText: chapterId + Date.now(), onStatus: (message) => progress({ message }) });
  const old = chapter.titleImage?.image;
  await updateProject(projectId, (p) => {
    findChapter(p, chapterId).titleImage = { prompt, image };
  });
  if (old) await deleteImage(old);
}

// --- Charakterbild aus der Beschreibung --------------------------------------
// Zeichnet ein Referenzbild (ganze Figur, neutraler Hintergrund) und hängt es
// an den Charakter bzw. an die Version an. Es dient danach als Bildreferenz.
export async function generateCharacterImage(projectId, characterId, variantId = null, progress = noop) {
  const project = await loadProject(projectId);
  const c = project.characters.find((x) => x.id === characterId);
  if (!c) throw new Error('Charakter nicht gefunden');
  const v = variantId ? (c.variants || []).find((x) => x.id === variantId) : null;
  const [entry] = resolveCast(project, [v ? `${c.name} (${v.label})` : c.name]);
  if (!entry?.appearance?.trim()) throw new Error('Bitte zuerst eine Beschreibung (Design-Datenblatt) eintragen oder erzeugen lassen.');
  progress({ message: 'Charakterbild wird gezeichnet…' });
  const prompt = `${STYLES[project.style].prompt}, ${COLOR_MODES[project.colorMode].prompt}. Character reference sheet of ${entry.key}: ${entry.appearance}. Full body, standing, front view, neutral expression, plain light background, single character only.${project.universe?.name ? ` Character from the world of ${project.universe.name}.` : ''} ${NO_TEXT}.`;
  // Versionen bekommen die Bilder des Grundcharakters als Referenz → gleiches Gesicht/Farben
  const provider = getProvider(project.imageProvider);
  // Stil-Vorbilder: Beispielbilder der anderen Charaktere → gleicher Zeichenstil im ganzen Band
  const openai = project.imageProvider === 'openai';
  const refs = openai && v ? await blobs(c.images.slice(0, 2)) : [];
  const styleRefs = openai ? await blobs(styleExampleIds(project, [c.id])) : [];
  if (styleRefs.length) progress({ message: `Charakterbild wird gezeichnet (Stil nach ${styleRefs.length} anderen Figur(en))…` });
  const blob = await provider.generate({
    prompt,
    negative: negativePrompt(project),
    width: 724,
    height: 1024,
    references: refs,
    styleReferences: styleRefs,
    model: project.hordeModel || '',
    onStatus: (message) => progress({ message }),
    color: project.colorMode === 'color' || project.colorMode === 'watercolor',
    seedText: `${entry.key}${Date.now()}`,
  });
  const image = await saveImage(blob);
  await updateProject(projectId, (p) => {
    const cc = p.characters.find((x) => x.id === characterId);
    const target = variantId ? (cc.variants || []).find((x) => x.id === variantId) : cc;
    target.images = [...(target.images || []), image];
    p.aiImages = [...(p.aiImages || []), image];
  });
  return image;
}
