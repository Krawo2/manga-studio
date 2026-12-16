// Generierungs-Pipeline. Alle Funktionen melden Fortschritt über progress({done,total,message}).
import { STYLES, COLOR_MODES, PAGE, panelRects, defaultLayout } from './presets.js';
import { updateProject, loadProject, saveImage, getImage, deleteImage, findChapter, newId, loadSettings } from './store.js';
import { getProvider, orphanedHordeJobs, hordeWait, hordeRun } from './imageProviders.js';
import * as ai from './ai.js';
import { normalizePages } from './plan.js';
import { resolveCast, styleExampleIds } from './cast.js';

const noop = () => {};

// --- Prompt-Bau -----------------------------------------------------------

const NO_TEXT = 'no text, no letters, no speech bubbles, no captions, no watermark, no signature, no panel borders';

function negativePrompt(project) {
  const avoid = styleRefOn(project) && project.styleRef.description?.trim() ? project.styleRef.avoid?.trim() : '';
  const base = `text, letters, speech bubble, watermark, signature, logo, lowres, blurry, bad anatomy, extra fingers, deformed hands${avoid ? `, ${avoid}` : ''}`;
  return project.colorMode === 'bw' || project.colorMode === 'grayscale' ? `${base}, color, colorful` : base;
}

// Stil-Vorbild (Beispielbild nur für den Zeichenstil): Beschreibung geht bei jedem Bild mit.
const styleRefOn = (project) => project.styleRef && project.styleRef.enabled !== false;
export function styleLine(project) {
  const d = styleRefOn(project) ? project.styleRef.description?.trim() : '';
  return d ? `Art style: ${d}. ` : '';
}

// Mit Stil-Vorbild ersetzt dessen Beschreibung die Stil-Voreinstellung (sonst widersprechen sie sich).
function stylePrefix(project) {
  const line = styleLine(project);
  return line ? `${line}${COLOR_MODES[project.colorMode].short}. ` : `${STYLES[project.style].prompt}, ${COLOR_MODES[project.colorMode].prompt}. `;
}

export function buildPrompt(project, description, characterNames, shot) {
  const cast = resolveCast(project, characterNames);
  const charText = cast.length
    ? ' Character designs (keep consistent): ' + cast.map((e) => `${e.key}: ${e.appearance}`).join(' | ')
    : '';
  const world = project.universe?.name ? ` Setting: the world of ${project.universe.name}${project.universe.notes ? ` (${project.universe.notes})` : ''}.` : '';
  return `${stylePrefix(project)}${shot ? `Camera: ${shot} shot. ` : ''}${description}.${charText}${world} ${NO_TEXT}.`;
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

const styleRefIds = (project) => (styleRefOn(project) ? (project.styleRef.images || []).slice(0, 2) : []);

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

// ComfyUI: Checkpoint, LoRAs (Stil + Figuren im Bild mit Triggerwort) und Stil-Vorbild als Bild.
export function comfyLoras(project, entries) {
  const loras = (project.comfyLoras || []).filter((l) => l?.name).map((l) => ({ name: l.name, strength: l.strength ?? 0.8 }));
  const triggers = (project.comfyLoras || []).filter((l) => l?.name).map((l) => l.trigger?.trim()).filter(Boolean);
  const seen = new Set(loras.map((l) => l.name));
  for (const e of entries) {
    const l = e.character.lora;
    if (!l?.name) continue;
    if (l.trigger?.trim() && !triggers.includes(l.trigger.trim())) triggers.push(l.trigger.trim());
    if (seen.has(l.name)) continue;
    seen.add(l.name);
    loras.push({ name: l.name, strength: l.strength ?? 0.9 });
  }
  return { loras, triggers };
}

async function comfyOptions(project, entries) {
  if (project.imageProvider !== 'comfyui') return undefined;
  const [styleImage] = await blobs(styleRefIds(project).slice(0, 1));
  return {
    ckpt: project.comfyCheckpoint || '',
    family: project.comfyFamily || 'auto',
    size: project.comfySize || 0,
    steps: project.comfySteps || 0,
    cfg: project.comfyCfg || 0,
    ...comfyLoras(project, entries),
    styleImage,
    styleWeight: project.styleRef?.weight ?? 0.8,
    useStyleImage: project.styleRef?.useImage !== false,
  };
}

async function renderImage(project, { prompt, characters, width, height, seedText, onStatus, target }) {
  const provider = getProvider(project.imageProvider);
  const openai = project.imageProvider === 'openai';
  const references = openai ? await referenceImages(project, characters) : [];
  const inPanel = resolveCast(project, characters).map((e) => e.character.id);
  const styleReferences = openai ? (await blobs([...styleRefIds(project), ...styleExampleIds(project, inPanel)])).slice(0, Math.max(0, 8 - references.length)) : [];
  const blob = await provider.generate({
    prompt,
    negative: negativePrompt(project),
    width,
    height,
    references,
    styleReferences,
    model: project.hordeModel || '',
    comfy: await comfyOptions(project, resolveCast(project, characters)),
    onStatus,
    target,
    color: project.colorMode === 'color' || project.colorMode === 'watercolor',
    seedText,
  });
  return saveImage(blob);
}

// --- Kapitel planen -------------------------------------------------------

export async function planChapter(projectId, chapterId, progress = noop) {
  progress({ message: 'Die KI plant Seiten und Panels…', total: 1 });
  const project = await loadProject(projectId);
  const chapter = findChapter(project, chapterId);
  if (!chapter.story?.trim()) throw new Error('Das Kapitel hat noch keinen Story-Text.');
  const plannedPages = await ai.planChapter(project, chapter);
  await applyPlan(projectId, chapterId, plannedPages);
  progress({ done: 1, message: `${plannedPages.length} Seiten geplant` });
}

// Übernimmt eine Planung (von der API oder aus einem KI-Chat) ins Kapitel.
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
    target: { kind: 'panel', projectId, chapterId, pageId, panelId },
  });
  await applyImage({ kind: 'panel', projectId, chapterId, pageId, panelId }, image);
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
    progress({ message: 'Die KI entwirft das Motiv…' });
    prompt = await ai.coverPrompt(project, kind, null, idea);
  }
  progress({ message: 'Bild wird gezeichnet…' });
  const chars = project.characters.map((c) => c.name);
  const fullPrompt = buildPrompt(project, prompt, chars.filter((n) => prompt.includes(n)), null);
  const image = await renderImage(project, { prompt: fullPrompt, characters: chars.filter((n) => prompt.includes(n)), width: 724, height: 1024, seedText: kind + Date.now(), onStatus: (message) => progress({ message }), target: { kind: 'cover', projectId, cover: kind, prompt } });
  await applyImage({ kind: 'cover', projectId, cover: kind, prompt }, image);
}

export async function generateChapterTitle(projectId, chapterId, { idea, prompt: givenPrompt } = {}, progress = noop) {
  const project = await loadProject(projectId);
  const chapter = findChapter(project, chapterId);
  let prompt = givenPrompt?.trim();
  if (!prompt) {
    progress({ message: 'Die KI entwirft das Kapitelbild…' });
    prompt = await ai.coverPrompt(project, 'chapter', chapter, idea);
  }
  progress({ message: 'Bild wird gezeichnet…' });
  const chars = project.characters.map((c) => c.name).filter((n) => prompt.includes(n));
  const image = await renderImage(project, { prompt: buildPrompt(project, prompt, chars, null), characters: chars, width: 724, height: 1024, seedText: chapterId + Date.now(), onStatus: (message) => progress({ message }), target: { kind: 'chapterTitle', projectId, chapterId, prompt } });
  await applyImage({ kind: 'chapterTitle', projectId, chapterId, prompt }, image);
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
  const prompt = `${stylePrefix(project)}Character reference sheet of ${entry.key}: ${entry.appearance}. Full body, standing, front view, neutral expression, plain light background, single character only.${project.universe?.name ? ` Character from the world of ${project.universe.name}.` : ''} ${NO_TEXT}.`;
  // Versionen bekommen die Bilder des Grundcharakters als Referenz → gleiches Gesicht/Farben
  const provider = getProvider(project.imageProvider);
  // Stil-Vorbilder: Beispielbilder der anderen Charaktere → gleicher Zeichenstil im ganzen Band
  const openai = project.imageProvider === 'openai';
  const refs = openai && v ? await blobs(c.images.slice(0, 2)) : [];
  const styleRefs = openai ? (await blobs([...styleRefIds(project), ...styleExampleIds(project, [c.id])])).slice(0, 8 - refs.length) : [];
  if (styleRefs.length) progress({ message: `Charakterbild wird gezeichnet (Stil nach ${styleRefs.length} anderen Figur(en))…` });
  const blob = await provider.generate({
    prompt,
    negative: negativePrompt(project),
    width: 724,
    height: 1024,
    references: refs,
    styleReferences: styleRefs,
    model: project.hordeModel || '',
    comfy: await comfyOptions(project, [entry]),
    onStatus: (message) => progress({ message }),
    target: { kind: 'character', projectId, characterId, variantId },
    color: project.colorMode === 'color' || project.colorMode === 'watercolor',
    seedText: `${entry.key}${Date.now()}`,
  });
  const image = await saveImage(blob);
  await applyImage({ kind: 'character', projectId, characterId, variantId }, image);
  return image;
}

// --- Bild an seinen Platz legen ------------------------------------------------
// Gemeinsam für den normalen Ablauf und das Fortsetzen nach einem Neustart.
async function applyImage(target, image) {
  let old = null;
  let placed = false;
  await updateProject(target.projectId, (p) => {
    if (target.kind === 'panel') {
      const pn = p.chapters.find((c) => c.id === target.chapterId)?.pages.find((x) => x.id === target.pageId)?.panels.find((x) => x.id === target.panelId);
      if (pn) { old = pn.image; pn.image = image; placed = true; }
    } else if (target.kind === 'cover') {
      old = p.covers[target.cover]?.image;
      p.covers[target.cover] = { ...p.covers[target.cover], prompt: target.prompt, image };
      placed = true;
    } else if (target.kind === 'chapterTitle') {
      const ch = p.chapters.find((c) => c.id === target.chapterId);
      if (ch) { old = ch.titleImage?.image; ch.titleImage = { prompt: target.prompt, image }; placed = true; }
    } else if (target.kind === 'character') {
      const cc = p.characters.find((x) => x.id === target.characterId);
      const t = target.variantId ? (cc?.variants || []).find((x) => x.id === target.variantId) : cc;
      if (t) { t.images = [...(t.images || []), image]; p.aiImages = [...(p.aiImages || []), image]; placed = true; }
    }
  });
  if (old && old !== image) await deleteImage(old);
  if (!placed) await deleteImage(image); // Ziel wurde inzwischen gelöscht
  return placed;
}

// --- Aufträge nach einem Neustart der App fortsetzen ------------------------------
export function hasOrphanedJobs() {
  return orphanedHordeJobs().length > 0;
}

export async function resumeOrphanedJobs(progress = noop) {
  const jobs = orphanedHordeJobs();
  if (!jobs.length) return 0;
  let done = 0;
  const failures = [];
  progress({ total: jobs.length, done: 0, message: `${jobs.length} offene(r) Auftrag/Aufträge werden abgeholt…` });
  await Promise.all(jobs.map(async (job) => {
    try {
      const onStatus = (msg) => progress({ message: msg });
      const blob = job.body
        ? await hordeRun(job.body, { onStatus, target: job.target, existingId: job.id, startedAt: job.submittedAt, resubmits: job.resubmits || 0 })
        : await hordeWait(job.id, { startedAt: job.submittedAt, onStatus });
      await applyImage(job.target, await saveImage(blob));
    } catch (e) {
      failures.push(e.message);
    }
    done++;
    progress({ done, message: `${done} von ${jobs.length} abgeholt` });
  }));
  if (failures.length) throw new Error(`${failures.length} Auftrag/Aufträge verloren: ${failures[0]}`);
  return jobs.length;
}
