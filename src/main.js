// Manga Studio – Oberfläche. Läuft komplett im Browser; Daten liegen in IndexedDB.
import './style.css';
import * as store from './store.js';
import * as gen from './generate.js';
import * as ai from './ai.js';
import { STYLES, COLOR_MODES, LAYOUTS, SHOTS, defaultLayout } from './presets.js';
import { providerInfo, hordeModels, HORDE_AUTO_MODELS, HORDE_AUTO_MODELS_SMALL, isAnimeModel } from './imageProviders.js';
import { pageSvg, coverSvg, chapterTitleSvg } from './compose.js';
import { hrefResolver, svgToPngBlob, downscale, download } from './render.js';
import { exportPdf, pageNumber } from './export.js';
import { parsePlanAnswer, parseUniverseAnswer, normalizeUniverse, parseStyleAnswer } from './plan.js';
import { castList, renameInPanels, VARIANT_PRESETS } from './cast.js';
import { keepAlive, backgroundStatus, notify, registerServiceWorker } from './background.js';
import { initLightbox } from './lightbox.js';
import { comfyInfo, clearComfyInfo, comfyBase, comfyFamily, FAMILIES, COMFY_DEFAULT_URL, startBat, setupBat } from './comfy.js';

const state = { project: null, view: 'settings' };
const $ = (s) => document.querySelector(s);
const preview = hrefResolver('preview');
const embed = hrefResolver('embed');

// --- Helfer ---------------------------------------------------------------
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'value') node.value = v;
    else if (k === 'checked') node.checked = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) node.append(c instanceof Node ? c : String(c));
  return node;
}
const options = (obj, selected) => Object.entries(obj).map(([k, v]) => el('option', { value: k, selected: k === selected }, typeof v === 'string' ? v : v.label));
const labels = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, v.label]));
const safeName = (s) => String(s).replace(/[\\/:*?"<>|]/g, '').trim() || 'manga';

function toast(text, kind = 'error') {
  const t = el('div', { class: `job ${kind}` }, text);
  $('#jobs').append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 9000 : 3500);
}

async function guarded(btn, fn) {
  if (btn) btn.disabled = true;
  try { await fn(); } catch (e) { console.error(e); toast(e.message || String(e)); } finally { if (btn) btn.disabled = false; }
}

// Ändert das aktuelle Projekt, speichert und zeichnet neu.
async function mutate(fn, { rerender = true } = {}) {
  state.project = await store.updateProject(state.project.id, fn);
  if (rerender) render();
}

// Führt eine länger laufende Aufgabe aus und zeigt den Fortschritt unten rechts.
async function runTask(label, fn) {
  const bar = el('div', { class: 'indet' });
  const msg = el('div', {}, 'Startet…');
  const box = el('div', { class: 'job running' }, el('strong', {}, label), msg, el('div', { class: 'bar' }, bar));
  $('#jobs').append(box);
  // Hintergrund-Modus: App läuft weiter, auch wenn sie am Handy minimiert wird
  const release = keepAlive(label);
  let totals = '';
  const progress = ({ done, total, message }) => {
    if (message) msg.textContent = message;
    if (total) { bar.className = ''; bar.style.width = `${Math.round(((done || 0) / total) * 100)}%`; totals = `${done || 0}/${total}`; }
    backgroundStatus(`${totals ? `${totals} · ` : ''}${msg.textContent}`);
  };
  try {
    await fn(progress);
    box.className = 'job done';
    msg.textContent = 'Fertig';
    setTimeout(() => box.remove(), 3000);
    notify(`✅ ${label} – fertig`, 'Tippe hier, um es anzusehen.');
  } catch (e) {
    console.error(e);
    box.className = 'job error';
    msg.textContent = e.message || String(e);
    setTimeout(() => box.remove(), 12000);
    notify(`⚠️ ${label} – Problem`, msg.textContent);
  } finally {
    release();
  }
  await reloadProject();
}


// --- Ohne Schlüssel: Prompt kopieren → in einen KI-Chat einfügen → Antwort zurück
async function copyText(text, fallbackArea) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    fallbackArea.hidden = false;
    fallbackArea.value = text;
    fallbackArea.select();
    try { return document.execCommand('copy'); } catch { return false; }
  }
}

const chatLink = (href, text) => el('a', { href, target: '_blank', rel: 'noopener' }, text);

// Öffnet den Kopier-Dialog. Liefert das (geprüfte) Ergebnis oder null bei Abbruch.
function chatBridge({ title, intro, prompt, attachHint, answerLabel, validate = (t) => t.trim() }) {
  return new Promise((resolve) => {
    const fallback = el('textarea', { class: 'prompt-copy', readonly: true, hidden: true });
    const answer = el('textarea', { class: 'answer', placeholder: 'Antwort der KI hier einfügen …' });
    const error = el('p', { class: 'dialog-error', hidden: true });
    const copied = el('span', { class: 'copied' });
    const dlg = el('dialog', { class: 'bridge' },
      el('h2', {}, title),
      intro ? el('p', { class: 'hint' }, intro) : null,
      el('ol', { class: 'steps' },
        el('li', {},
          el('button', { class: 'primary', onclick: async () => { copied.textContent = (await copyText(prompt, fallback)) ? '✓ kopiert' : 'Bitte den Text unten markieren und kopieren'; } }, '📋 Prompt kopieren'),
          ' ', copied, fallback),
        el('li', {}, 'In einem neuen Chat bei einer KI deiner Wahl einfügen und absenden – kostenlos z. B. ', chatLink('https://chatgpt.com/', 'ChatGPT'), ', ', chatLink('https://gemini.google.com/app', 'Gemini'), ' oder ', chatLink('https://chat.mistral.ai/', 'Le Chat'), '.', attachHint ? el('strong', { class: 'attach' }, ` ${attachHint}`) : null),
        el('li', {}, 'Die komplette Antwort kopieren (Kopieren-Symbol unter der Antwort) und hier einfügen:', answer),
      ),
      error,
      el('div', { class: 'row end' },
        el('button', { class: 'secondary', onclick: () => { dlg.close(); resolve(null); } }, 'Abbrechen'),
        el('button', { class: 'primary', onclick: () => {
          try {
            const result = validate(answer.value);
            if (!result || (typeof result === 'string' && !result.trim())) throw new Error('Bitte zuerst die Antwort der KI einfügen.');
            dlg.close();
            resolve(result);
          } catch (e) {
            error.hidden = false;
            error.textContent = e.message;
          }
        } }, answerLabel || 'Übernehmen'),
      ),
    );
    dlg.addEventListener('cancel', () => resolve(null));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  });
}

// KI fragen: mit Gemini-Schlüssel automatisch, sonst über den Kopier-Dialog.
async function askAI({ title, intro, busy, api, manualPrompt, validate = cleanAnswer, answerLabel, attachHint }) {
  if (ai.isConfigured()) {
    const t = el('div', { class: 'job running' }, el('strong', {}, title), el('div', {}, busy || `${ai.providerName()} denkt nach…`), el('div', { class: 'bar' }, el('div', { class: 'indet' })));
    $('#jobs').append(t);
    try { return await api(); } finally { t.remove(); }
  }
  return chatBridge({ title, intro, prompt: manualPrompt(), validate, answerLabel, attachHint });
}

const cleanAnswer = (t) => t.trim().replace(/^```\w*\s*|\s*```$/g, '').replace(/^["„]|["“]$/g, '').trim();

// --- Projekte -------------------------------------------------------------
async function loadProjects(selectId) {
  const list = await store.listProjects();
  const sel = $('#projectSelect');
  sel.replaceChildren(...list.map((p) => el('option', { value: p.id, selected: p.id === selectId }, p.title)));
  if (!list.length) { state.project = null; render(); return; }
  await openProject(selectId || list[0].id);
}

async function openProject(id) {
  state.project = await store.loadProject(id);
  render();
}

async function reloadProject() {
  if (state.project) state.project = await store.loadProject(state.project.id);
  render();
}

// --- Navigation -----------------------------------------------------------
function renderNav() {
  const nav = $('#nav');
  const link = (view, text) => el('a', { class: state.view === view ? 'active' : '', onclick: () => { state.view = view; render(); } }, text);
  if (!state.project) return nav.replaceChildren(el('h4', {}, 'App'), link('keys', '🔑  API-Schlüssel'));
  nav.replaceChildren(...[
    el('h4', {}, 'Projekt'),
    link('settings', '⚙️  Einstellungen & Stil'),
    link('characters', `👤  Charaktere (${state.project.characters.length})`),
    link('covers', '📕  Cover & Farbseite'),
    el('h4', {}, 'Kapitel'),
    [...state.project.chapters].sort((a, b) => a.number - b.number).map((c) => link(`chapter:${c.id}`, `${c.number}. ${c.title}`)),
    el('a', { onclick: () => guarded(null, async () => {
      let id;
      await mutate((p) => {
        const number = Math.max(0, ...p.chapters.map((c) => c.number)) + 1;
        id = store.newId();
        p.chapters.push({ id, number, title: `Kapitel ${number}`, story: '', targetPages: 8, pages: [], titleImage: { prompt: '', image: null } });
      }, { rerender: false });
      state.view = `chapter:${id}`;
      render();
    }) }, '＋ Neues Kapitel'),
    el('h4', {}, 'Fertigstellen'),
    link('export', '📦  Export & Sicherung'),
    el('h4', {}, 'App'),
    link('keys', '🔑  API-Schlüssel'),
  ].flat());
}

function renderStatus() {
  const prov = state.project ? providerInfo()[state.project.imageProvider] : null;
  $('#status').replaceChildren(
    ai.isConfigured() ? `Text: ${ai.providerName()} ✓` : 'Text: KI-Chat (Kopieren)',
    prov ? ' · ' : '',
    prov ? (prov.available ? `Bilder: ${prov.label.split('(')[0]}` : el('a', { class: 'warn', onclick: () => { state.view = 'keys'; render(); } }, 'Bildgenerator nicht eingerichtet')) : '',
  );
}

function render() {
  renderNav();
  renderStatus();
  const main = $('#main');
  const [view, arg] = state.view.split(':');
  if (!state.project && view !== 'keys') {
    return main.replaceChildren(el('div', { class: 'card' },
      el('h1', {}, 'Willkommen bei Manga Studio'),
      el('p', {}, 'Lege oben mit „+ Neues Projekt“ deinen ersten Manga an – oder lade eine Sicherung.'),
      el('p', { class: 'hint' }, 'Alles geht kostenlos: Texte (Seiten planen, Figuren beschreiben) automatisch mit einem kostenlosen Gemini-Schlüssel oder über einen beliebigen KI-Chat zum Kopieren; Bilder mit AI Horde. Die Schlüssel trägst du unter „API-Schlüssel“ ein.'),
      el('button', { class: 'secondary', onclick: () => { state.view = 'keys'; render(); } }, '🔑 API-Schlüssel eintragen'),
    ));
  }
  const views = { settings: viewSettings, characters: viewCharacters, covers: viewCovers, chapter: viewChapter, export: viewExport, keys: viewKeys };
  const scroll = window.scrollY;
  main.replaceChildren(...[(views[view] || viewSettings)(arg)].flat(Infinity).filter(Boolean));
  window.scrollTo(0, scroll);
}

const field = (label, input) => el('div', {}, el('label', {}, label), input);

// --- API-Schlüssel ----------------------------------------------------------
function viewKeys() {
  const s = store.loadSettings();
  const input = (key, attrs = {}) => el('input', { value: s[key], onchange: (e) => { s[key] = e.target.value.trim(); store.saveSettings(s); renderStatus(); renderNav(); }, ...attrs });
  return [
    el('h1', {}, 'API-Schlüssel'),
    el('p', { class: 'hint' }, 'Die Schlüssel werden nur in diesem Browser gespeichert (localStorage) und direkt an den jeweiligen Anbieter geschickt – nie an GitHub oder einen anderen Server. Auf fremden oder geteilten Geräten solltest du sie nach der Nutzung wieder löschen.'),
    el('div', { class: 'card' },
      el('h2', { style: 'margin-top:0' }, 'Text-KI: Google Gemini – kostenlos (empfohlen)'),
      el('p', { class: 'hint' }, 'Plant die Seiten, beschreibt Figuren (auch aus deinen Beispielbildern), Versionen und Cover-Motive – automatisch, ohne Kopieren. Der Schlüssel ist kostenlos: keine Kreditkarte, kein Guthaben, es kostet nie etwas. Es gibt nur ein Tageslimit; ist es erreicht, geht es am nächsten Tag weiter.'),
      el('ol', { class: 'steps' },
        el('li', {}, 'Öffne ', chatLink('https://aistudio.google.com/apikey', 'aistudio.google.com/apikey'), ' und melde dich mit deinem Google-Konto an.'),
        el('li', {}, 'Tippe auf „API-Schlüssel erstellen“ (Create API key) und kopiere ihn.'),
        el('li', {}, 'Hier einfügen:'),
      ),
      field('Gemini-API-Schlüssel', input('geminiKey', { type: 'password', placeholder: 'AIza…', autocomplete: 'off' })),
      el('p', { class: 'hint small' }, 'Hinweis: Bei der kostenlosen Stufe darf Google die Eingaben zur Verbesserung seiner Dienste verwenden. Schreib also nichts sehr Privates in deine Story. Ohne Schlüssel funktioniert alles über „Prompt kopieren“ mit einem KI-Chat deiner Wahl.'),
    ),
    el('div', { class: 'card' },
      el('h2', { style: 'margin-top:0' }, 'Bildgenerator'),
      el('p', { class: 'hint' }, 'Text-KIs können Bilder verstehen, aber nicht zeichnen. Deshalb brauchst du für echte Panels einen Bildgenerator – am besten ComfyUI auf deinem eigenen PC, unterwegs kostenlos AI Horde. Welcher genutzt wird, stellst du pro Projekt unter „Einstellungen & Stil“ ein.'),
      el('div', { class: 'grid2' },
        field('AI-Horde-Schlüssel (optional, kostenlos auf aihorde.net/register) – ohne Schlüssel anonym', input('hordeKey', { type: 'password', placeholder: 'leer = anonym', autocomplete: 'off' })),
        field('OpenAI-API-Schlüssel (platform.openai.com) – nutzt Charakterbilder als Referenz', input('openaiKey', { type: 'password', placeholder: 'sk-…', autocomplete: 'off' })),
        field('OpenAI-Bildmodell', input('openaiModel')),
        field('OpenAI-Qualität', el('select', { onchange: (e) => { s.openaiQuality = e.target.value; store.saveSettings(s); } }, options({ low: 'niedrig (günstig)', medium: 'mittel', high: 'hoch (teuer)' }, s.openaiQuality))),
        field('ComfyUI – Adresse (auf diesem PC)', input('comfyUrl', { placeholder: COMFY_DEFAULT_URL })),
        field('Stable Diffusion lokal – Adresse (optional)', input('a1111Url', { placeholder: 'http://127.0.0.1:7860' })),
        field('Panels gleichzeitig zeichnen', input('concurrency', { type: 'number', min: 1, max: 6 })),
      ),
      el('p', { class: 'hint', style: 'margin-top:12px' }, `Stable Diffusion (AUTOMATIC1111/Forge) muss mit „--api --cors-allow-origins=${location.origin}“ gestartet werden.`),
    ),
  ];
}

// --- Einstellungen --------------------------------------------------------
function viewSettings() {
  const p = state.project;
  const setField = (key, num) => (e) => guarded(null, () => mutate((pp) => { pp[key] = num ? Number(e.target.value) : e.target.value; }));
  const bind = (key, tag = 'input', extra = {}) => el(tag, { value: p[key], onchange: setField(key, extra.type === 'number'), ...extra });
  const select = (key, opts) => el('select', { onchange: setField(key) }, options(opts, p[key]));
  const providers = Object.fromEntries(Object.entries(providerInfo()).map(([k, v]) => [k, `${v.label}${v.available ? '' : ' – nicht eingerichtet'}`]));
  return [
    el('h1', {}, 'Einstellungen & Stil'),
    el('p', { class: 'hint' }, 'Diese Einstellungen gelten für alle Seiten, Cover und Kapitelbilder des Bandes.'),
    el('div', { class: 'card grid2' },
      field('Titel', el('input', { value: p.title, onchange: (e) => guarded(null, async () => { await mutate((pp) => { pp.title = e.target.value; }); await loadProjects(p.id); }) })),
      field('Autor:in', bind('author')),
      field('Band-Nr.', bind('volume', 'input', { type: 'number', min: 1 })),
      field('Sprache der Texte', bind('language')),
    ),
    el('div', { class: 'card grid2' },
      field('Zeichenstil', select('style', labels(STYLES))),
      field('Kolorierung', select('colorMode', labels(COLOR_MODES))),
      field('Leserichtung', select('readingDirection', { rtl: 'Rechts → links (japanisch)', ltr: 'Links → rechts (westlich)' })),
      field('Bildgenerator', select('imageProvider', providers)),
    ),
    p.imageProvider === 'comfyui' ? comfyCard() : comfySwitchTip(),
    styleRefCard(),
    p.imageProvider === 'horde' ? hordeCard() : null,
    el('div', { class: 'card' },
      el('label', { class: 'pick' },
        el('input', { type: 'checkbox', checked: p.styleFromOthers !== false, onchange: (e) => guarded(null, () => mutate((pp) => { pp.styleFromOthers = e.target.checked; }, { rerender: false })) }),
        el('span', {}, el('strong', {}, 'Einheitlicher Zeichenstil: '), 'KI-Bilder nehmen sich ein Beispiel an den Beispielbildern der anderen Charaktere (Strich, Schattierung, Proportionen, Augen, Farben). Hochgeladene Bilder haben Vorrang vor KI-gezeichneten. Wirkt beim OpenAI-Bildgenerator.'),
      ),
    ),
    el('div', { class: 'card' }, field('Welt & Setting (optional) – Ort, Epoche, Stimmung, wiederkehrende Schauplätze', bind('worldNotes', 'textarea'))),
    universeCard(),
    el('div', { class: 'row' },
      el('button', { class: 'danger', onclick: () => guarded(null, async () => {
        if (!confirm(`Projekt „${p.title}“ wirklich löschen? Alle Bilder gehen verloren.`)) return;
        await store.deleteProject(p.id);
        state.view = 'settings';
        await loadProjects();
      }) }, 'Projekt löschen'),
    ),
  ];
}

// --- Stil-Vorbild: Beispielbild nur für den Zeichenstil -------------------------
function styleRefCard() {
  const p = state.project;
  const ref = { images: [], description: '', enabled: true, ...(p.styleRef || {}) };
  const setRef = (fn, rerender = true) => mutate((pp) => { pp.styleRef = { images: [], description: '', enabled: true, ...(pp.styleRef || {}) }; fn(pp.styleRef); }, { rerender });
  return el('div', { class: 'card' },
    el('h2', { style: 'margin-top:0' }, '🖼️ Stil-Vorbild'),
    el('p', { class: 'hint' }, 'Lade ein Beispielbild hoch, dessen Zeichenstil du magst, z. B. eine Mangaseite oder ein Fanart. Die KI beschreibt daraus nur den Stil: Strich, Schattierung, Raster, Proportionen, Augen, Farben. Figuren und Motiv des Bildes werden nicht übernommen. Die Stilbeschreibung geht dann bei jedem Bild mit, das die App zeichnet.'),
    thumbs(ref.images,
      (img) => setRef((r) => { r.images = r.images.filter((x) => x !== img); }),
      (names) => setRef((r) => { r.images = [...r.images, ...names].slice(-3); })),
    el('div', { class: 'row', style: 'margin:8px 0' },
      ref.images.length ? el('button', { class: 'secondary', onclick: (e) => describeStyleRef(e.target) }, '✨ Stil beschreiben lassen') : el('span', { class: 'hint small' }, 'Erst ein Bild hinzufügen (+ Bild).'),
    ),
    field('Stilbeschreibung (Englisch, für die Bild-KI) – kannst du auch selbst schreiben oder anpassen', el('textarea', { value: ref.description, placeholder: 'z. B. thick brush ink lines, heavy black shadows, coarse dot screentones, angular faces, small sharp eyes, gritty detailed backgrounds', onchange: (e) => guarded(null, () => setRef((r) => { r.description = e.target.value.trim(); }, false)) })),
    el('div', { style: 'margin-top:10px' }, field('Vermeiden (Englisch) – Looks, die nicht zum Vorbild passen', el('input', { value: ref.avoid || '', placeholder: 'z. B. watercolor, painterly, blurry, sketchy', onchange: (e) => guarded(null, () => setRef((r) => { r.avoid = e.target.value.trim(); }, false)) }))),
    el('label', { class: 'pick', style: 'margin-top:10px' },
      el('input', { type: 'checkbox', checked: ref.enabled !== false, onchange: (e) => guarded(null, () => setRef((r) => { r.enabled = e.target.checked; }, false)) }),
      el('span', {}, 'Stil-Vorbild beim Zeichnen verwenden – ersetzt dann die Auswahl bei „Zeichenstil“'),
    ),
    p.imageProvider === 'comfyui' ? el('div', { class: 'card tip', style: 'margin-top:12px' },
      el('label', { class: 'pick' },
        el('input', { type: 'checkbox', checked: ref.useImage !== false, onchange: (e) => guarded(null, () => setRef((r) => { r.useImage = e.target.checked; })) }),
        el('span', {}, el('strong', {}, 'Stil-Bild direkt nutzen (ComfyUI + IP-Adapter): '), 'Das erste Beispielbild geht als Bild mit, nicht nur als Beschreibung. Strich, Schattierung, Farben und Licht werden so viel genauer übernommen. Die Beschreibung oben hilft zusätzlich.'),
      ),
      ref.useImage !== false ? field(`Stärke des Stil-Bilds: ${(ref.weight ?? 0.8).toFixed(2)} (höher = näher am Vorbild; zu hoch übernimmt auch Farben und Motive)`,
        el('input', { type: 'range', min: 0.2, max: 1.5, step: 0.05, value: ref.weight ?? 0.8, onchange: (e) => guarded(null, () => setRef((r) => { r.weight = Number(e.target.value); })) })) : null,
    ) : null,
    modelHint(),
  );
}

// Passt das AI-Horde-Modell zu einem modernen Anime-Look?
function modelHint() {
  const p = state.project;
  if (p.imageProvider !== 'horde' || !p.hordeModel || [...HORDE_AUTO_MODELS, ...HORDE_AUTO_MODELS_SMALL].includes(p.hordeModel)) return null;
  const weak = p.hordeModel === '*' || !isAnimeModel(p.hordeModel);
  if (!weak) return null;
  return el('div', { class: 'card tip', style: 'margin-top:12px' },
    el('p', { style: 'margin:0 0 8px' }, `Eingestelltes Modell: „${p.hordeModel === '*' ? 'irgendein Modell' : p.hordeModel}“. Das ist kein Anime-Modell bzw. ein zufälliges und trifft Manga- und Anime-Stile meist nicht.`),
    el('button', { class: 'primary', onclick: () => guarded(null, () => mutate((pp) => { pp.hordeModel = ''; })) }, 'Auf „Automatisch – Anime“ umstellen'),
  );
}

async function describeStyleRef(btn) {
  await guarded(btn, async () => {
    const ref = state.project.styleRef;
    if (!ref?.images?.length) throw new Error('Bitte zuerst ein Beispielbild hinzufügen.');
    const description = await askAI({
      title: 'Zeichenstil beschreiben',
      intro: 'Die KI beschreibt nur den Zeichenstil des Bildes, nicht die Figuren oder das Motiv.',
      busy: 'Die KI schaut sich den Zeichenstil an…',
      api: async () => parseStyleAnswer(await ai.describeStyle(state.project, (await Promise.all(ref.images.map(store.getImage))).filter(Boolean))),
      manualPrompt: () => ai.manualStylePrompt(state.project),
      attachHint: 'Hänge im Chat das Stil-Vorbild an (📎 bzw. +).',
      validate: parseStyleAnswer,
      answerLabel: 'Übernehmen',
    });
    if (!description) return;
    await mutate((pp) => { pp.styleRef = { ...pp.styleRef, description: description.description, avoid: description.avoid, enabled: true }; });
    toast('Stil übernommen – er geht jetzt bei jedem Bild mit', 'done');
  });
}

// --- AI Horde: Modellwahl -----------------------------------------------------
let hordeModelCache = null;
function hordeKeyField() {
  const s = store.loadSettings();
  const has = Boolean(s.hordeKey);
  return el('div', { class: has ? '' : 'card tip', style: 'margin-top:12px' },
    field(has ? 'Dein AI-Horde-Schlüssel ✓' : 'Kostenloser AI-Horde-Schlüssel (empfohlen)', el('input', { type: 'password', value: s.hordeKey, placeholder: 'hier einfügen', autocomplete: 'off', onchange: (e) => { const t = store.loadSettings(); t.hordeKey = e.target.value.trim(); store.saveSettings(t); render(); } })),
    has ? null : el('ol', { class: 'steps' },
      el('li', {}, 'Öffne ', el('a', { href: 'https://aihorde.net/register', target: '_blank', rel: 'noopener' }, 'aihorde.net/register'), '. Ohne Kreditkarte, ohne Kosten.'),
      el('li', {}, 'Melde dich mit Google, Discord oder GitHub an, oder wähle einen Benutzernamen.'),
      el('li', {}, 'Kopiere den angezeigten Schlüssel (API Key) und füge ihn oben ein. Bewahre ihn gut auf; er wird nur einmal angezeigt.'),
    ),
    has ? null : el('p', { class: 'hint small' }, 'Ohne Schlüssel ist AI Horde für anonyme Nutzer oft voll. Mit Schlüssel kommst du rein und wirst mit der Zeit schneller bedient. Der Schlüssel bleibt nur in diesem Browser.'),
  );
}
function hordeCard() {
  const p = state.project;
  const sel = el('select', { onchange: (e) => guarded(null, () => mutate((pp) => { pp.hordeModel = e.target.value; }, { rerender: false })) },
    el('option', { value: '' }, 'Automatisch – Anime (empfohlen)'),
    el('option', { value: '*', selected: p.hordeModel === '*' }, 'Irgendein Modell (am schnellsten, Stil zufällig)'),
    p.hordeModel && p.hordeModel !== '*' ? el('option', { value: p.hordeModel, selected: true }, p.hordeModel) : null);
  const info = el('p', { class: 'hint small' }, 'Lade die Liste, um die Modelle zu sehen, die gerade laufen.');
  const fill = (models) => {
    const opt = (m) => el('option', { value: m.name, selected: m.name === p.hordeModel }, `${m.name} – ${m.workers} Server${m.eta ? `, ~${m.eta < 90 ? `${m.eta} s` : `${Math.round(m.eta / 60)} Min.`}` : ''}`);
    const anime = models.filter((m) => m.anime), rest = models.filter((m) => !m.anime);
    sel.replaceChildren(
      el('option', { value: '' }, 'Automatisch – Anime (empfohlen)'),
      el('option', { value: '*', selected: p.hordeModel === '*' }, 'Irgendein Modell (am schnellsten, Stil zufällig)'),
      anime.length ? el('optgroup', { label: 'Anime & Manga' }, anime.map(opt)) : null,
      el('optgroup', { label: 'Andere' }, rest.map(opt)),
      p.hordeModel && p.hordeModel !== '*' && !models.some((m) => m.name === p.hordeModel) ? el('option', { value: p.hordeModel, selected: true }, `${p.hordeModel} (gerade offline)`) : null,
    );
    info.textContent = `${models.length} Modelle online, davon ${anime.length} für Anime/Manga. Mehr Server = kürzere Wartezeit.`;
  };
  const load = (btn) => guarded(btn, async () => { hordeModelCache = await hordeModels(); fill(hordeModelCache); });
  if (hordeModelCache) fill(hordeModelCache); else setTimeout(() => load(null), 0);
  return el('div', { class: 'card' },
    el('h2', { style: 'margin-top:0' }, 'AI Horde – Modell'),
    el('p', { class: 'hint' }, 'AI Horde ist kostenlos: Freiwillige stellen ihre Grafikkarten zur Verfügung. Du stehst in einer Warteschlange, ein Bild dauert je nach Andrang ein paar Sekunden bis wenige Minuten. Für Manga eignen sich die Modelle unter „Anime & Manga“. „Automatisch – Anime“ nimmt mit Kudos moderne XL-Anime-Modelle in voller Größe, ohne Kudos Anime-Modelle, die für die kleine Gratis-Größe gemacht sind (XL-Modelle zerfallen bei so kleinen Bildern). „Irgendein Modell“ ist schneller, aber der Stil ist dann Zufall. Ohne Kudos (Punkte) zeichnet AI Horde kostenlos bis etwa 576×576 Pixel; die App hält sich automatisch daran.'),
    el('div', { class: 'row' }, el('div', { style: 'flex:1' }, sel), el('button', { class: 'secondary', onclick: (e) => load(e.target) }, '🔄 Liste neu laden')),
    info,
    hordeKeyField(),
    el('label', { class: 'pick', style: 'margin-top:12px' },
      el('input', { type: 'checkbox', checked: store.loadSettings().background !== false, onchange: (e) => { const t = store.loadSettings(); t.background = e.target.checked; store.saveSettings(t); } }),
      el('span', {}, el('strong', {}, 'Im Hintergrund weiterzeichnen: '), 'Du kannst die App am Handy minimieren oder den Bildschirm ausschalten. Sie bleibt in der Warteschlange und meldet sich, wenn alles fertig ist. Dafür spielt sie einen unhörbaren Ton ab, und in den Benachrichtigungen erscheint „Manga Studio“ mit dem Fortschritt.'),
    ),
    el('p', { class: 'hint small' }, 'Vorlagenbilder kann AI Horde nicht nutzen. Figuren werden nach ihrem Design-Datenblatt gezeichnet, also beschreib sie möglichst genau.'),
  );
}

// --- ComfyUI: eigener PC ---------------------------------------------------------
const comfyUi = { info: null, error: '', loading: false };
function loadComfy({ fresh = false, rerender = true } = {}) {
  if (comfyUi.loading) return;
  comfyUi.loading = true;
  if (fresh) clearComfyInfo();
  comfyInfo({ fresh })
    .then((info) => { comfyUi.info = info; comfyUi.error = ''; })
    .catch((e) => { comfyUi.info = null; comfyUi.error = e.message; })
    .finally(() => { comfyUi.loading = false; if (rerender) render(); });
}
const comfyNeeded = () => { if (!comfyUi.info && !comfyUi.error && !comfyUi.loading) setTimeout(() => loadComfy(), 0); };
const shortName = (f) => String(f).replace(/\.(safetensors|ckpt|pt)$/i, '');

function comfySwitchTip() {
  const p = state.project;
  if (p.imageProvider === 'comfyui') return null;
  return el('div', { class: 'card tip' },
    el('p', { style: 'margin:0 0 8px' }, 'Hast du ComfyUI auf dem PC? Dann zeichnet deine eigene Grafikkarte: in Sekunden, in voller Größe, mit deinen LoRAs und dem Stil-Vorbild als echtem Bild.'),
    el('button', { class: 'primary', onclick: () => guarded(null, () => mutate((pp) => { pp.imageProvider = 'comfyui'; })) }, 'Auf ComfyUI umstellen'),
  );
}

function comfySetupSteps() {
  const dl = (name, text) => download(new Blob([text], { type: 'application/octet-stream' }), name);
  return el('details', { style: 'margin-top:12px' },
    el('summary', {}, el('strong', {}, '📋 Anleitung: ComfyUI einrichten')),
    el('ol', { class: 'steps' },
      el('li', {}, 'ComfyUI für Windows mit NVIDIA laden (', el('a', { href: 'https://github.com/comfyanonymous/ComfyUI/releases', target: '_blank', rel: 'noopener' }, 'github.com/comfyanonymous/ComfyUI/releases'), ', Datei „ComfyUI_windows_portable_nvidia….7z“) und entpacken. Hast du ComfyUI schon, nimm deins.'),
      el('li', {}, 'Einen Checkpoint (Grundmodell) nach ', el('code', {}, 'ComfyUI\\models\\checkpoints'), ' legen, deine LoRAs nach ', el('code', {}, 'ComfyUI\\models\\loras'), '. Wichtig: LoRA und Checkpoint müssen zur selben Familie gehören (z. B. beide Illustrious, beide Pony oder beide SD 1.5). Welche Familie dein LoRA hat, steht meist auf der Download-Seite.'),
      el('li', {}, 'Startdatei laden und in den Ordner ', el('code', {}, 'ComfyUI_windows_portable'), ' legen (neben run_nvidia_gpu.bat). Ab jetzt ComfyUI immer damit starten: ',
        el('button', { class: 'small', onclick: () => dl('ComfyUI_fuer_Manga_Studio.bat', startBat()) }, '⬇ ComfyUI_fuer_Manga_Studio.bat')),
      el('li', {}, `Eigenes Start-Skript oder ComfyUI-Desktop-App? Dann diese Startoption ergänzen: `, el('code', {}, `--enable-cors-header ${location.origin}`), '. In der Desktop-App: Einstellungen → Server-Config → „Enable CORS header“ auf ', el('code', {}, location.origin), '; die Adresse ist dort meist ', el('code', {}, 'http://127.0.0.1:8000'), '.'),
      el('li', {}, 'Manga Studio auf dem PC in Chrome oder Edge öffnen. Fragt der Browser nach Zugriff auf Geräte im lokalen Netzwerk, „Zulassen“ wählen. Dann unten „Verbindung testen“.'),
    ),
    el('p', { class: 'hint small' }, el('strong', {}, 'Stil-Vorbild als Bild (IP-Adapter, empfohlen): '), 'Diese Datei lädt die Erweiterung und die Modelldateien (ca. 3,5 GB) in die richtigen Ordner. In den Ordner ComfyUI_windows_portable legen, doppelklicken, danach ComfyUI neu starten: ',
      el('button', { class: 'small', onclick: () => dl('Stil_Vorbild_einrichten.bat', setupBat()) }, '⬇ Stil_Vorbild_einrichten.bat')),
    el('p', { class: 'hint small' }, 'Am Handy erreicht die App ComfyUI nicht (der Browser blockiert das). Dort AI Horde als Bildgenerator wählen, oder die App auf dem PC nutzen.'),
  );
}

function comfyCard() {
  const p = state.project;
  comfyNeeded();
  const info = comfyUi.info;
  const set = (key, num) => (e) => guarded(null, () => mutate((pp) => { pp[key] = num ? Number(e.target.value) || 0 : e.target.value; }));
  const status = comfyUi.loading ? el('p', { class: 'hint' }, `Verbinde mit ${comfyBase()}…`)
    : comfyUi.error ? el('p', { class: 'warn' }, '⚠️ ', comfyUi.error)
    : info ? el('p', { class: 'hint' }, `✓ Verbunden mit ${comfyBase()} · ${info.checkpoints.length} Checkpoint(s), ${info.loras.length} LoRA(s) · Stil-Bild (IP-Adapter): ${info.ipadapter ? (info.ipadapterFiles.length && info.clipVision.length ? '✓' : 'Erweiterung da, Modelldateien fehlen') : 'nicht installiert'}`)
    : null;
  const ckpt = p.comfyCheckpoint || info?.checkpoints[0] || '';
  const famAuto = comfyFamily(ckpt);
  const fam = FAMILIES[comfyFamily(ckpt, p.comfyFamily)] || FAMILIES.sdxl;
  const loras = p.comfyLoras || [];
  const setLora = (i, key, num) => (e) => guarded(null, () => mutate((pp) => { const l = [...(pp.comfyLoras || [])]; l[i] = { ...l[i], [key]: num ? Number(e.target.value) : e.target.value.trim() }; pp.comfyLoras = l; }, { rerender: key === 'name' }));
  const addSel = el('select', {}, el('option', { value: '' }, '– LoRA wählen –'), (info?.loras || []).filter((n) => !loras.some((l) => l.name === n)).map((n) => el('option', { value: n }, shortName(n))));
  return el('div', { class: 'card' },
    el('h2', { style: 'margin-top:0' }, '🖥️ ComfyUI auf deinem PC'),
    el('p', { class: 'hint' }, 'Deine Grafikkarte zeichnet: kostenlos, ohne Warteschlange, in voller Größe. Funktioniert, wenn du die App auf dem PC öffnest, auf dem ComfyUI läuft.'),
    el('div', { class: 'row' },
      el('div', { style: 'flex:1' }, field('Adresse', el('input', { value: store.loadSettings().comfyUrl || COMFY_DEFAULT_URL, onchange: (e) => { const t = store.loadSettings(); t.comfyUrl = e.target.value.trim() || COMFY_DEFAULT_URL; store.saveSettings(t); loadComfy({ fresh: true }); } }))),
      el('button', { class: 'secondary', style: 'align-self:flex-end', onclick: () => loadComfy({ fresh: true }) }, '🔄 Verbindung testen'),
    ),
    status,
    info ? el('div', { class: 'grid2', style: 'margin-top:10px' },
      field('Checkpoint (Grundmodell)', el('select', { onchange: set('comfyCheckpoint') },
        info.checkpoints.map((c) => el('option', { value: c, selected: c === ckpt }, shortName(c))),
        p.comfyCheckpoint && !info.checkpoints.includes(p.comfyCheckpoint) ? el('option', { value: p.comfyCheckpoint, selected: true }, `${shortName(p.comfyCheckpoint)} (fehlt)`) : null)),
      field('Modellfamilie (für Qualitäts-Stichworte)', el('select', { onchange: set('comfyFamily') },
        el('option', { value: 'auto' }, `Automatisch: ${FAMILIES[famAuto]?.label || famAuto}`),
        Object.entries(FAMILIES).map(([k, f]) => el('option', { value: k, selected: p.comfyFamily === k }, f.label)))),
      field('Bildgröße', el('select', { onchange: set('comfySize', true) },
        el('option', { value: 0 }, `Passend zum Modell (${fam.size} px)`),
        [640, 768, 1024, 1152, 1280].map((n) => el('option', { value: n, selected: p.comfySize === n }, `${n} px (~${(n * n / 1e6).toFixed(1)} MP)`)))),
      el('div', { class: 'grid2' },
        field(`Schritte (Standard ${fam.steps})`, el('input', { type: 'number', min: 4, max: 80, value: p.comfySteps || '', placeholder: String(fam.steps), onchange: set('comfySteps', true) })),
        field(`CFG (Standard ${fam.cfg})`, el('input', { type: 'number', min: 1, max: 15, step: 0.5, value: p.comfyCfg || '', placeholder: String(fam.cfg), onchange: set('comfyCfg', true) })),
      ),
    ) : null,
    info ? el('div', { style: 'margin-top:14px' },
      el('h3', { class: 'sub' }, 'Stil-LoRAs (gelten für jedes Bild)'),
      el('p', { class: 'hint small' }, 'Z. B. ein LoRA für einen bestimmten Zeichenstil. LoRAs für einzelne Figuren trägst du unter „Charaktere“ bei der Figur ein; die werden nur benutzt, wenn die Figur im Bild vorkommt.'),
      loras.map((l, i) => el('div', { class: 'row', style: 'margin-bottom:6px' },
        el('strong', { style: 'flex:1' }, shortName(l.name), info.loras.includes(l.name) ? '' : ' (fehlt in ComfyUI)'),
        el('input', { style: 'width:150px', placeholder: 'Triggerwort', value: l.trigger || '', onchange: setLora(i, 'trigger') }),
        el('input', { style: 'width:80px', type: 'number', min: -2, max: 2, step: 0.05, title: 'Stärke', value: l.strength ?? 0.8, onchange: setLora(i, 'strength', true) }),
        el('button', { class: 'small danger', onclick: () => guarded(null, () => mutate((pp) => { pp.comfyLoras = (pp.comfyLoras || []).filter((_, j) => j !== i); })) }, '✕'),
      )),
      el('div', { class: 'row' }, el('div', { style: 'flex:1' }, addSel),
        el('button', { class: 'secondary', onclick: () => guarded(null, async () => { if (!addSel.value) throw new Error('Bitte erst ein LoRA wählen.'); await mutate((pp) => { pp.comfyLoras = [...(pp.comfyLoras || []), { name: addSel.value, strength: 0.8, trigger: '' }]; }); }) }, '+ Stil-LoRA')),
    ) : null,
    comfySetupSteps(),
  );
}

function characterLora(c) {
  comfyNeeded();
  const info = comfyUi.info;
  const l = c.lora || {};
  const save = (key, num) => (e) => guarded(null, () => mutate((pp) => { const cc = findChar(pp, c.id); cc.lora = { strength: 0.9, trigger: '', ...(cc.lora || {}), [key]: num ? Number(e.target.value) : e.target.value.trim() }; }, { rerender: key === 'name' }));
  const names = info?.loras || [];
  return el('div', { class: 'card tip', style: 'margin-top:10px' },
    el('strong', {}, 'LoRA dieser Figur (ComfyUI)'),
    el('p', { class: 'hint small', style: 'margin:4px 0 8px' }, 'Hast du ein LoRA für diese Figur trainiert, wähle es hier. Es wird immer benutzt, wenn die Figur im Bild ist, auch für ihre Versionen. Das Triggerwort steht meist dort, wo du das LoRA erstellt oder geladen hast.'),
    el('div', { class: 'grid2' },
      field('LoRA', info ? el('select', { onchange: save('name') },
        el('option', { value: '' }, '– keins –'),
        names.map((n) => el('option', { value: n, selected: n === l.name }, shortName(n))),
        l.name && !names.includes(l.name) ? el('option', { value: l.name, selected: true }, `${shortName(l.name)} (fehlt)`) : null)
        : el('input', { value: l.name || '', placeholder: comfyUi.error ? 'ComfyUI nicht verbunden – Dateiname eintragen' : 'lädt…', onchange: save('name') })),
      el('div', { class: 'grid2' },
        field('Triggerwort', el('input', { value: l.trigger || '', placeholder: 'z. B. draco_oc', onchange: save('trigger') })),
        field('Stärke', el('input', { type: 'number', min: -2, max: 2, step: 0.05, value: l.strength ?? 0.9, onchange: save('strength', true) })),
      ),
    ),
  );
}

const showUniverseTip = (ch) => Boolean(!state.project.universe?.name && ch.story?.trim() && !state.project.universeChecked);

// --- Universum (z. B. Undertale) ---------------------------------------------
function universeCard() {
  const p = state.project;
  const u = p.universe || { name: '', notes: '' };
  const setU = (key) => (e) => guarded(null, () => mutate((pp) => { pp.universe = { name: '', notes: '', ...pp.universe, [key]: e.target.value.trim() }; }, { rerender: false }));
  return el('div', { class: 'card' },
    el('h2', { style: 'margin-top:0' }, 'Universum'),
    el('p', { class: 'hint' }, 'Spielt deine Story in einer bekannten Welt – z. B. Undertale, Pokémon oder Naruto? Die KI erkennt das an Namen, Orten und Begriffen, hält sich dann an deren Look und schlägt bekannte Figuren mit Beschreibung vor.'),
    el('div', { class: 'grid2' },
      field('Universum (leer = eigene Welt)', el('input', { value: u.name, placeholder: 'z. B. Undertale', onchange: setU('name') })),
    ),
    el('div', { style: 'margin-top:10px' }, field('Hinweise zum Look dieser Welt (Englisch, für die Bild-KI)', el('textarea', { value: u.notes, onchange: setU('notes') }))),
    el('div', { class: 'row', style: 'margin-top:10px' },
      el('button', { class: 'primary', onclick: (e) => detectUniverse(e.target) }, '🔍 Universum aus der Story erkennen'),
    ),
  );
}

async function detectUniverse(btn) {
  await guarded(btn, async () => {
    const p = state.project;
    if (!p.chapters.some((c) => c.story?.trim()) && !p.worldNotes?.trim()) {
      throw new Error('Schreib zuerst etwas Story (in einem Kapitel) oder Notizen zur Welt – daran erkennt die KI das Universum.');
    }
    const result = await askAI({
      title: 'Universum erkennen',
      intro: 'Die KI prüft, ob deine Story in einer bekannten Welt spielt.',
      busy: 'Die KI liest deine Story…',
      api: async () => normalizeUniverse(await ai.detectUniverse(p)),
      manualPrompt: () => ai.manualUniversePrompt(p),
      validate: parseUniverseAnswer,
      answerLabel: 'Ergebnis ansehen',
    });
    if (result) await universeResultDialog(result);
  });
}

function universeResultDialog(r) {
  const existing = new Set(state.project.characters.map((c) => c.name.toLowerCase()));
  const conf = { high: 'ziemlich sicher', medium: 'wahrscheinlich', low: 'unsicher', none: '' }[r.confidence];
  const notes = el('textarea', { value: r.notes });
  const picks = r.characters.map((c) => ({ c, box: el('input', { type: 'checkbox', checked: !existing.has(c.name.toLowerCase()), disabled: existing.has(c.name.toLowerCase()) }) }));
  return new Promise((resolve) => {
    const dlg = el('dialog', { class: 'bridge' },
      el('h2', {}, r.universe ? `Erkannt: ${r.universe}` : 'Eigene Welt erkannt'),
      conf ? el('p', { class: 'hint' }, `Die KI ist sich ${conf}.`) : null,
      r.summary ? el('p', {}, r.summary) : null,
      field('Hinweise zum Look (werden bei jedem Bild mitgeschickt)', notes),
      picks.length ? el('div', { style: 'margin-top:14px' },
        el('label', {}, 'Bekannte Figuren als Charaktere übernehmen:'),
        picks.map(({ c, box }) => el('label', { class: 'pick' }, box, el('span', {}, el('strong', {}, c.name), existing.has(c.name.toLowerCase()) ? ' (schon vorhanden)' : '', c.description ? ` – ${c.description}` : ''))),
        el('p', { class: 'hint small' }, 'Sie bekommen gleich ein Design-Datenblatt. Mit „🎨 Bild aus Beschreibung“ zeichnest du danach ein Referenzbild.'),
      ) : null,
      el('div', { class: 'row end' },
        el('button', { class: 'secondary', onclick: () => dlg.close() }, 'Abbrechen'),
        el('button', { class: 'primary', onclick: () => guarded(null, async () => {
          const chosen = picks.filter((x) => x.box.checked && !x.box.disabled).map((x) => x.c);
          await mutate((pp) => {
            pp.universe = { name: r.universe, notes: notes.value.trim() };
            for (const c of chosen) pp.characters.push({ id: store.newId(), name: c.name, description: c.description, appearance: c.appearance, images: [], variants: [] });
          });
          dlg.close();
          toast(chosen.length ? `Übernommen – ${chosen.length} Figur(en) unter „Charaktere“` : 'Universum übernommen', 'done');
        }) }, 'Übernehmen'),
      ),
    );
    dlg.addEventListener('close', () => { dlg.remove(); resolve(); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

// --- Charaktere -----------------------------------------------------------
async function saveUploads(files) {
  const names = [];
  for (const f of files) {
    if (!f.type.startsWith('image/')) throw new Error(`Keine Bilddatei: ${f.name}`);
    names.push(await store.saveImage(await downscale(f)));
  }
  return names;
}

function styleHint(p) {
  if (p.styleFromOthers === false || !p.characters.some((c) => c.images.length)) return null;
  const ai = new Set(p.aiImages || []);
  const uploaded = p.characters.filter((c) => c.images.some((i) => !ai.has(i))).map((c) => c.name);
  const names = uploaded.length ? uploaded : p.characters.filter((c) => c.images.length).map((c) => c.name);
  const text = p.imageProvider === 'openai'
    ? `🎨 Neue KI-Bilder übernehmen den Zeichenstil von: ${names.slice(0, 3).join(', ')}. (Abschalten unter „Einstellungen & Stil“.)`
    : p.imageProvider === 'comfyui'
      ? '🎨 Mit ComfyUI sorgen das Stil-Vorbild (unter „Einstellungen & Stil“) und LoRAs für einen einheitlichen Stil. Hat eine Figur ein eigenes LoRA, trag es unten bei ihr ein.'
      : '🎨 Mit dem OpenAI-Bildgenerator übernehmen neue KI-Bilder den Zeichenstil der Beispielbilder der anderen Charaktere.';
  return el('p', { class: 'hint small' }, text);
}

function viewCharacters() {
  const p = state.project;
  const nameIn = el('input', { placeholder: 'Name, z. B. Aiko' });
  const descIn = el('textarea', { placeholder: 'Rolle, Persönlichkeit, Besonderheiten (optional)' });
  const fileIn = el('input', { type: 'file', accept: 'image/*', multiple: true });
  return [
    el('h1', {}, 'Charaktere'),
    el('p', { class: 'hint' }, 'Lade pro Figur ein oder mehrere Beispielbilder hoch (Skizze, Referenzfoto, Fanart …). Die KI erstellt daraus ein Design-Datenblatt, das bei jedem Panel mitgegeben wird. Beim OpenAI-Bildgenerator werden die Bilder zusätzlich direkt als Referenz genutzt.'),
    styleHint(p),
    p.styleRef?.description && p.styleRef.enabled !== false ? el('p', { class: 'hint small' }, '🖼️ Stil-Vorbild aktiv: Neue Bilder werden im Stil deines Beispielbilds gezeichnet (änderbar unter „Einstellungen & Stil“).') : null,
    el('div', { class: 'card' },
      el('h2', { style: 'margin-top:0' }, 'Neuer Charakter'),
      el('div', { class: 'grid2' }, field('Name', nameIn), field('Beispielbilder', fileIn)),
      el('div', { style: 'margin:12px 0' }, field('Beschreibung', descIn)),
      el('button', { class: 'primary', onclick: (e) => guarded(e.target, async () => {
        if (!nameIn.value.trim()) throw new Error('Bitte einen Namen eingeben.');
        const images = await saveUploads(fileIn.files);
        const id = store.newId();
        await mutate((pp) => { pp.characters.push({ id, name: nameIn.value.trim(), description: descIn.value, appearance: '', images }); });
        if (images.length) await analyze(id);
      }) }, 'Charakter anlegen'),
    ),
    el('div', { class: 'chars' }, p.characters.map(characterCard)),
  ];
}

async function analyze(cid, btn) {
  await guarded(btn, async () => {
    const c = state.project.characters.find((x) => x.id === cid);
    if (!c.images.length) throw new Error('Bitte zuerst ein Beispielbild hochladen.');
    let appearance;
    if (ai.isConfigured()) {
      toast(`${ai.providerName()} analysiert die Beispielbilder…`, 'running');
      const blobs = (await Promise.all(c.images.slice(0, 4).map(store.getImage))).filter(Boolean);
      appearance = await ai.analyzeCharacter(state.project, c, blobs);
    } else {
      appearance = await chatBridge({
        title: `${c.name} mit KI analysieren`,
        intro: 'Die KI beschreibt das Aussehen so genau, dass die Bild-KI die Figur in jedem Panel gleich zeichnen kann.',
        prompt: ai.manualCharacterPrompt(state.project, c),
        attachHint: `Hänge im Chat die Beispielbilder von ${c.name} an (📎 bzw. +).`,
        validate: cleanAnswer,
      });
      if (!appearance) return;
    }
    await mutate((pp) => { pp.characters.find((x) => x.id === cid).appearance = appearance; });
  });
}

function imgTag(name, alt) {
  const img = el('img', { alt });
  preview(name).then((url) => { if (url) img.src = url; });
  return img;
}

const findChar = (pp, id) => pp.characters.find((x) => x.id === id);

function thumbs(images, onRemove, onAdd) {
  const fileIn = el('input', { type: 'file', accept: 'image/*', multiple: true, style: 'display:none', onchange: (e) => guarded(null, async () => onAdd(await saveUploads(e.target.files))) });
  return el('div', { class: 'thumbs' },
    images.map((img) => el('div', { class: 'thumb' },
      imgTag(img, ''),
      el('button', { class: 'danger', title: 'Bild entfernen', onclick: () => guarded(null, async () => { await onRemove(img); await store.deleteImage(img); }) }, '×'),
    )),
    fileIn,
    el('button', { class: 'secondary small', onclick: () => fileIn.click() }, '+ Bild'),
  );
}

async function drawCharacter(btn, cid, vid = null) {
  await guarded(btn, () => runTask('Charakterbild', (pr) => gen.generateCharacterImage(state.project.id, cid, vid, pr)));
}

async function describeVariant(cid, vid, btn) {
  await guarded(btn, async () => {
    const c = state.project.characters.find((x) => x.id === cid);
    const v = c.variants.find((x) => x.id === vid);
    if (!c.appearance && !c.description) throw new Error(`Bitte zuerst ${c.name} beschreiben oder analysieren lassen.`);
    const appearance = await askAI({
      title: `${c.name} (${v.label}) beschreiben`,
      intro: 'Die KI leitet aus dem Grund-Design die neue Version ab – erkennbar dieselbe Figur, aber angepasst.',
      api: () => ai.describeVariant(state.project, c, v.label),
      manualPrompt: () => ai.manualVariantPrompt(state.project, c, v.label),
    });
    if (appearance) await mutate((pp) => { findChar(pp, cid).variants.find((x) => x.id === vid).appearance = appearance; });
  });
}

function variantCard(c, v) {
  const upd = (fn) => mutate((pp) => fn(findChar(pp, c.id).variants.find((x) => x.id === v.id), pp));
  return el('div', { class: 'variant' },
    el('div', { class: 'row' },
      el('strong', {}, `${c.name} (`),
      el('input', { value: v.label, class: 'variant-label', onchange: (e) => guarded(null, () => upd((vv, pp) => {
        const label = e.target.value.trim() || vv.label;
        renameInPanels(pp, `${c.name} (${vv.label})`, `${c.name} (${label})`);
        vv.label = label;
      })) }),
      el('strong', {}, ')'),
      el('span', { class: 'spacer' }),
      el('button', { class: 'small danger', title: 'Version löschen', onclick: () => guarded(null, async () => {
        if (!confirm(`Version „${v.label}“ löschen?`)) return;
        await mutate((pp) => { const cc = findChar(pp, c.id); cc.variants = cc.variants.filter((x) => x.id !== v.id); });
        for (const img of v.images || []) await store.deleteImage(img);
      }) }, '×'),
    ),
    thumbs(v.images || [], (img) => upd((vv) => { vv.images = vv.images.filter((i) => i !== img); }), (imgs) => upd((vv) => { vv.images = [...(vv.images || []), ...imgs]; })),
    el('textarea', { value: v.appearance, placeholder: 'Design dieser Version (Englisch) – „✨ Beschreiben“ lässt die KI sie aus dem Grund-Design ableiten.', onchange: (e) => guarded(null, () => mutate((pp) => { findChar(pp, c.id).variants.find((x) => x.id === v.id).appearance = e.target.value; }, { rerender: false })) }),
    el('div', { class: 'row', style: 'margin-top:6px' },
      el('button', { class: 'small secondary', onclick: (e) => describeVariant(c.id, v.id, e.target) }, '✨ Beschreiben'),
      el('button', { class: 'small', onclick: (e) => drawCharacter(e.target, c.id, v.id) }, '🎨 Bild zeichnen'),
    ),
  );
}

function characterCard(c) {
  const save = (key) => (e) => guarded(null, () => mutate((pp) => { findChar(pp, c.id)[key] = e.target.value; }, { rerender: false }));
  const custom = el('input', { placeholder: 'eigene, z. B. „als Krieger“', class: 'variant-new' });
  const preset = el('select', { class: 'variant-new', onchange: () => { custom.hidden = preset.value !== ''; } },
    VARIANT_PRESETS.map((l) => el('option', { value: l }, l)), el('option', { value: '' }, 'Eigene …'));
  custom.hidden = true;
  return el('div', { class: 'card' },
    el('div', { class: 'row' }, el('input', { value: c.name, style: 'font-weight:700;font-size:16px;flex:1', onchange: (e) => guarded(null, () => mutate((pp) => {
      const name = e.target.value.trim() || c.name;
      renameInPanels(pp, c.name, name);
      findChar(pp, c.id).name = name;
    })) })),
    thumbs(c.images, (img) => mutate((pp) => { const cc = findChar(pp, c.id); cc.images = cc.images.filter((i) => i !== img); }), (imgs) => mutate((pp) => { findChar(pp, c.id).images.push(...imgs); })),
    el('label', {}, 'Beschreibung (deine Notizen)'),
    el('textarea', { value: c.description, onchange: save('description') }),
    el('label', { style: 'margin-top:10px' }, 'Visuelles Design-Datenblatt (für die Bild-KI, Englisch)'),
    el('textarea', { value: c.appearance, onchange: save('appearance'), placeholder: 'Von der KI aus den Beispielbildern erzeugen lassen – oder selbst schreiben. Daraus kann die App auch ein Bild zeichnen.' }),
    state.project.imageProvider === 'comfyui' ? characterLora(c) : null,
    el('div', { class: 'row', style: 'margin-top:10px' },
      c.images.length ? el('button', { class: 'secondary', onclick: (e) => analyze(c.id, e.target) }, '✨ Aus Bildern analysieren') : null,
      el('button', { onclick: (e) => drawCharacter(e.target, c.id) }, '🎨 Bild aus Beschreibung'),
      el('span', { class: 'spacer' }),
      el('button', { class: 'danger', onclick: () => guarded(null, async () => {
        if (!confirm(`${c.name} löschen?`)) return;
        await mutate((pp) => { pp.characters = pp.characters.filter((x) => x.id !== c.id); });
        for (const img of [...c.images, ...(c.variants || []).flatMap((v) => v.images || [])]) await store.deleteImage(img);
      }) }, 'Löschen'),
    ),
    el('h3', { class: 'sub' }, 'Versionen'),
    el('p', { class: 'hint small' }, 'z. B. als Kind und als Erwachsene:r, oder eine weibliche/männliche Version. In den Panels wählst du dann die passende Version.'),
    (c.variants || []).map((v) => variantCard(c, v)),
    el('div', { class: 'row' }, preset, custom,
      el('button', { class: 'secondary', onclick: (e) => guarded(e.target, async () => {
        const label = (preset.value || custom.value).trim();
        if (!label) throw new Error('Bitte einen Namen für die Version eingeben.');
        if ((c.variants || []).some((v) => v.label.toLowerCase() === label.toLowerCase())) throw new Error(`Die Version „${label}“ gibt es schon.`);
        const vid = store.newId();
        await mutate((pp) => { const cc = findChar(pp, c.id); cc.variants = [...(cc.variants || []), { id: vid, label, appearance: '', images: [] }]; });
        if (c.appearance || c.description) await describeVariant(c.id, vid);
      }) }, '+ Version'),
    ),
  );
}

// --- Vorschau & PNG ---------------------------------------------------------
function svgPreview(build) {
  const box = el('div', { class: 'preview' }, el('div', { style: 'padding:40px;text-align:center;color:#777' }, 'lädt…'));
  build(preview).then((svg) => { box.innerHTML = svg; }).catch((e) => { box.textContent = e.message; });
  return box;
}

async function downloadPng(build, filename) {
  const blob = await svgToPngBlob(await build(embed));
  download(blob, `${safeName(filename)}.png`);
}

async function manualImagePrompt(title, prompt) {
  const answer = await chatBridge({ title, intro: 'Die KI entwirft das Motiv, danach zeichnet der Bildgenerator es.', prompt, answerLabel: 'Bild zeichnen', validate: cleanAnswer });
  return answer ? { prompt: answer } : null;
}

// --- Kapitel --------------------------------------------------------------
function viewChapter(cid) {
  const ch = state.project.chapters.find((c) => c.id === cid);
  if (!ch) { state.view = 'settings'; return viewSettings(); }
  const pid = state.project.id;
  const save = (key, num) => (e) => guarded(null, async () => {
    const tipBefore = Boolean(document.querySelector('.card.tip'));
    await mutate((pp) => { store.findChapter(pp, cid)[key] = num ? Number(e.target.value) : e.target.value; }, { rerender: false });
    // Hinweis „bekanntes Universum?“ erscheinen/verschwinden lassen, sobald sich die Story ändert
    if (key === 'story' && tipBefore !== showUniverseTip(store.findChapter(state.project, cid))) render();
    else renderNav();
  });
  const story = el('textarea', { class: 'story', value: ch.story, placeholder: 'Schreibe hier die Handlung des Kapitels – als Fließtext, Stichpunkte oder Drehbuch mit Dialogen. Die KI teilt sie in Seiten und Panels auf.', onchange: save('story') });
  const missing = ch.pages.reduce((n, pg) => n + pg.panels.filter((x) => !x.image).length, 0);

  return [
    el('h1', {}, `Kapitel ${ch.number}: ${ch.title}`),
    el('div', { class: 'card' },
      el('div', { class: 'grid2' },
        field('Kapiteltitel', el('input', { value: ch.title, onchange: save('title') })),
        field('Kapitelnummer', el('input', { type: 'number', value: ch.number, onchange: save('number', true) })),
        field('Ziel-Seitenzahl', el('input', { type: 'number', min: 1, max: 60, value: ch.targetPages, onchange: save('targetPages', true) })),
      ),
      el('div', { style: 'margin-top:14px' }, field('Story', story)),
      el('div', { class: 'row', style: 'margin-top:12px' },
        el('button', { class: 'primary', onclick: (e) => guarded(e.target, async () => {
          await mutate((pp) => { store.findChapter(pp, cid).story = story.value; }, { rerender: false });
          if (ch.pages.length && !confirm('Die bestehenden Seiten werden durch eine neue Planung ersetzt. Fortfahren?')) return;
          const oldImages = ch.pages.flatMap((pg) => pg.panels.map((x) => x.image)).filter(Boolean);
          if (ai.isConfigured()) {
            await runTask('Kapitel planen', (progress) => gen.planChapter(pid, cid, progress));
          } else {
            const project = await store.loadProject(pid);
            const pages = await chatBridge({
              title: 'Seiten mit KI planen',
              intro: 'Die KI teilt deine Story in Seiten und Panels auf und schreibt die Sprechblasentexte.',
              prompt: ai.manualPlanPrompt(project, store.findChapter(project, cid)),
              answerLabel: 'Seiten übernehmen',
              validate: parsePlanAnswer,
            });
            if (!pages) return;
            const n = await gen.applyPlan(pid, cid, pages);
            await reloadProject();
            toast(`${n} Seiten übernommen – jetzt „Fehlende Panels zeichnen“`, 'done');
          }
          if (state.project.chapters.find((c) => c.id === cid)?.pages.every((pg) => pg.panels.every((x) => !x.image))) {
            for (const img of oldImages) await store.deleteImage(img);
          }
        }) }, ch.pages.length ? '🔁 Seiten neu planen' : '✨ Seiten mit KI planen'),
        ch.pages.length ? el('button', { onclick: (e) => guarded(e.target, () => runTask('Panels zeichnen', (progress) => gen.generateChapterImages(pid, cid, { onlyMissing: true }, progress))) }, `🎨 Fehlende Panels zeichnen (${missing})`) : null,
        ch.pages.length ? el('button', { class: 'secondary', onclick: (e) => guarded(e.target, async () => {
          if (confirm('Wirklich ALLE Panels dieses Kapitels neu zeichnen?')) await runTask('Panels zeichnen', (progress) => gen.generateChapterImages(pid, cid, { onlyMissing: false }, progress));
        }) }, 'Alle neu zeichnen') : null,
        el('span', { class: 'spacer' }),
        el('button', { class: 'danger', onclick: () => guarded(null, async () => {
          if (!confirm(`Kapitel „${ch.title}“ löschen?`)) return;
          state.view = 'settings';
          await mutate((pp) => { pp.chapters = pp.chapters.filter((c) => c.id !== cid); });
          const imgs = [ch.titleImage?.image, ...ch.pages.flatMap((pg) => pg.panels.map((x) => x.image))].filter(Boolean);
          for (const img of imgs) await store.deleteImage(img);
        }) }, 'Kapitel löschen'),
      ),
    ),
    showUniverseTip(ch) ? el('div', { class: 'card tip' },
      'Spielt deine Story in einer bekannten Welt (z. B. Undertale)? ',
      el('button', { class: 'small', onclick: (e) => detectUniverse(e.target) }, '🔍 Universum erkennen'),
      el('button', { class: 'small secondary', onclick: () => guarded(null, () => mutate((pp) => { pp.universeChecked = true; })) }, 'Nein, eigene Welt'),
    ) : null,
    chapterTitleCard(ch),
    el('h2', {}, `Seiten (${ch.pages.length})`),
    ch.pages.length ? null : el('p', { class: 'hint' }, 'Noch keine Seiten. Schreibe die Story und klicke auf „Seiten mit KI planen“ – oder lege Seiten manuell an.'),
    ch.pages.map((pg, i) => pageEditor(ch, pg, i)),
    el('button', { class: 'secondary', onclick: () => guarded(null, () => mutate((pp) => {
      const panel = { id: store.newId(), description: '', shot: 'medium', characters: [], dialogue: [], image: null };
      store.findChapter(pp, cid).pages.push({ id: store.newId(), layout: defaultLayout(1), panels: [panel] });
    })) }, '+ Leere Seite hinzufügen'),
  ];
}

function chapterTitleCard(ch) {
  const pid = state.project.id;
  const idea = el('textarea', { placeholder: 'Idee für das Kapitelbild (optional) – sonst entwirft die KI ein Motiv aus der Story.' });
  const prompt = el('textarea', { value: ch.titleImage?.prompt || '', placeholder: 'Bild-Prompt (Englisch) – wird von der KI erzeugt, kann angepasst werden.' });
  const build = (href) => chapterTitleSvg(state.project, ch, href);
  return el('div', { class: 'card title-card' },
    ch.titleImage?.image ? svgPreview(build) : el('div', { class: 'preview placeholder' }, 'Kein Kapitelbild'),
    el('div', {},
      el('h2', { style: 'margin-top:0' }, 'Kapitel-Titelbild'),
      field('Idee', idea),
      el('div', { style: 'margin-top:8px' }, field('Prompt', prompt)),
      el('div', { class: 'row', style: 'margin-top:10px' },
        el('button', { class: 'primary', onclick: (e) => guarded(e.target, async () => {
          const opts = ai.isConfigured() ? { idea: idea.value } : await manualImagePrompt('Kapitelbild entwerfen', ai.manualCoverPrompt(state.project, 'chapter', ch, idea.value));
          if (opts) await runTask('Kapitelbild', (pr) => gen.generateChapterTitle(pid, ch.id, opts, pr));
        }) }, '✨ Motiv entwerfen & zeichnen'),
        el('button', { class: 'secondary', onclick: (e) => guarded(e.target, () => runTask('Kapitelbild', (pr) => gen.generateChapterTitle(pid, ch.id, { prompt: prompt.value }, pr))) }, 'Mit diesem Prompt zeichnen'),
        ch.titleImage?.image ? el('button', { class: 'secondary', onclick: (e) => guarded(e.target, () => downloadPng(build, `${state.project.title} - Kapitel ${ch.number}`)) }, 'PNG') : null,
      ),
    ),
  );
}

function pageEditor(ch, page, index) {
  const pid = state.project.id;
  const draft = structuredClone(page);
  const chars = castList(state.project).map((e) => e.key);
  const layouts = Object.fromEntries(Object.entries(LAYOUTS).filter(([, l]) => l.panels === draft.panels.length));
  const save = () => mutate((pp) => {
    const pg = store.findChapter(pp, ch.id).pages.find((x) => x.id === page.id);
    pg.panels = draft.panels.slice(0, 6).map((pn) => ({ ...pn, id: pn.id || store.newId(), shot: SHOTS.includes(pn.shot) ? pn.shot : 'medium' }));
    const ok = (l) => LAYOUTS[l]?.panels === pg.panels.length;
    pg.layout = ok(draft.layout) ? draft.layout : defaultLayout(pg.panels.length);
  });
  const move = (delta) => guarded(null, () => mutate((pp) => {
    const pages = store.findChapter(pp, ch.id).pages;
    const i = pages.findIndex((x) => x.id === page.id);
    const j = Math.max(0, Math.min(pages.length - 1, i + delta));
    pages.splice(j, 0, ...pages.splice(i, 1));
  }));
  const build = (href) => pageSvg(state.project, page, href, pageNumber(state.project, page.id));

  const panelEditor = (pn, i) => el('div', { class: 'panel-ed' },
    el('div', { class: 'panel-head' },
      `Panel ${i + 1}`,
      pn.image ? '' : el('span', { style: 'color:#b55;font-weight:500' }, '· ohne Bild'),
      el('span', { class: 'spacer' }),
      el('select', { style: 'width:auto', onchange: (e) => { pn.shot = e.target.value; } }, SHOTS.map((s) => el('option', { value: s, selected: s === pn.shot }, s))),
      pn.id ? el('button', { class: 'small', title: 'Panel neu zeichnen', onclick: (e) => guarded(e.target, async () => {
        await save();
        await runTask('Panel zeichnen', async (progress) => { progress({ total: 1, message: 'Panel wird gezeichnet…' }); await gen.generatePanel(pid, ch.id, page.id, pn.id, (message) => progress({ message })); });
      }) }, '🎨 zeichnen') : null,
      draft.panels.length > 1 ? el('button', { class: 'small danger', title: 'Panel entfernen', onclick: () => guarded(null, async () => {
        const [removed] = draft.panels.splice(i, 1);
        await save();
        if (removed.image) await store.deleteImage(removed.image);
      }) }, '×') : null,
    ),
    el('textarea', { value: pn.description, placeholder: 'Bildbeschreibung (Englisch empfohlen): Ort, Aktion, Pose, Mimik, Licht …', oninput: (e) => { pn.description = e.target.value; } }),
    el('div', { style: 'margin:6px 0' }, chars.map((n) => el('label', { class: 'chk' },
      el('input', { type: 'checkbox', checked: pn.characters.includes(n), onchange: (e) => { pn.characters = e.target.checked ? [...pn.characters, n] : pn.characters.filter((x) => x !== n); } }), n))),
    pn.dialogue.map((d, di) => el('div', { class: 'dlg' },
      el('input', { value: d.speaker, placeholder: 'Sprecher', oninput: (e) => { d.speaker = e.target.value; } }),
      el('select', { onchange: (e) => { d.kind = e.target.value; } }, options({ speech: 'Sprechblase', thought: 'Gedanke', shout: 'Schrei', narration: 'Erzähltext', sfx: 'Soundeffekt' }, d.kind)),
      el('input', { value: d.text, placeholder: 'Text', oninput: (e) => { d.text = e.target.value; } }),
      el('button', { class: 'small danger', onclick: (e) => { pn.dialogue.splice(di, 1); e.target.parentElement.remove(); } }, '×'),
    )),
    el('button', { class: 'small secondary', onclick: () => guarded(null, async () => { pn.dialogue.push({ speaker: chars[0] || '', text: '', kind: 'speech' }); await save(); }) }, '+ Text'),
  );

  return el('div', { class: 'page' },
    svgPreview(build),
    el('div', {},
      el('div', { class: 'row', style: 'margin-bottom:10px' },
        el('strong', {}, `Seite ${index + 1}`),
        el('select', { style: 'width:auto', onchange: (e) => { draft.layout = e.target.value; guarded(null, save); } }, options(layouts, draft.layout)),
        el('span', { class: 'spacer' }),
        el('button', { class: 'small secondary', title: 'nach oben', onclick: () => move(-1) }, '↑'),
        el('button', { class: 'small secondary', title: 'nach unten', onclick: () => move(1) }, '↓'),
        el('button', { class: 'small secondary', onclick: (e) => guarded(e.target, () => downloadPng(build, `${state.project.title} - Seite ${pageNumber(state.project, page.id)}`)) }, 'PNG'),
        el('button', { class: 'small danger', onclick: () => guarded(null, async () => {
          if (!confirm(`Seite ${index + 1} löschen?`)) return;
          await mutate((pp) => { const c = store.findChapter(pp, ch.id); c.pages = c.pages.filter((x) => x.id !== page.id); });
          for (const pn of page.panels) if (pn.image) await store.deleteImage(pn.image);
        }) }, 'Seite löschen'),
      ),
      draft.panels.map(panelEditor),
      el('div', { class: 'row end' },
        draft.panels.length < 6 ? el('button', { class: 'secondary', onclick: () => guarded(null, async () => {
          draft.panels.push({ id: store.newId(), description: '', shot: 'medium', characters: [], dialogue: [], image: null });
          await save();
        }) }, '+ Panel') : null,
        el('button', { class: 'primary', onclick: (e) => guarded(e.target, save) }, 'Änderungen speichern'),
      ),
    ),
  );
}

// --- Cover ----------------------------------------------------------------
function viewCovers() {
  const p = state.project;
  const kinds = {
    front: ['Frontcover', 'Das Titelbild des Bandes mit Titel, Bandnummer und Autor:in.'],
    colorPage: ['Farbseite / Coverpage', 'Die illustrierte Titelseite am Anfang des Bandes.'],
    back: ['Rückseite', 'Rückcover mit Klappentext.'],
  };
  return [
    el('h1', {}, 'Cover & Farbseite'),
    el('p', { class: 'hint' }, 'Titel und Texte werden automatisch über das Bild gesetzt – die Bild-KI zeichnet nur die Illustration. Kapitel-Titelbilder findest du in den jeweiligen Kapiteln.'),
    el('div', { class: 'covers' }, Object.entries(kinds).map(([kind, [title, hint]]) => {
      const c = p.covers[kind];
      const idea = el('textarea', { placeholder: 'Deine Idee (optional)' });
      const prompt = el('textarea', { value: c.prompt, placeholder: 'Bild-Prompt (Englisch)', onchange: (e) => guarded(null, () => mutate((pp) => { pp.covers[kind].prompt = e.target.value; }, { rerender: false })) });
      const build = (href) => coverSvg(state.project, kind, href);
      return el('div', { class: 'card' },
        el('h2', { style: 'margin-top:0' }, title),
        el('p', { class: 'hint' }, hint),
        svgPreview(build),
        kind === 'back' ? field('Klappentext', el('textarea', { value: c.blurb, onchange: (e) => guarded(null, () => mutate((pp) => { pp.covers.back.blurb = e.target.value; })) })) : null,
        el('div', { style: 'margin-top:8px' }, field('Idee', idea)),
        el('div', { style: 'margin-top:8px' }, field('Prompt', prompt)),
        el('div', { class: 'row', style: 'margin-top:10px' },
          el('button', { class: 'primary', onclick: (e) => guarded(e.target, async () => {
            const opts = ai.isConfigured() ? { idea: idea.value } : await manualImagePrompt(`${title} entwerfen`, ai.manualCoverPrompt(state.project, kind, null, idea.value));
            if (opts) await runTask('Cover', (pr) => gen.generateCover(p.id, kind, opts, pr));
          }) }, '✨ Entwerfen & zeichnen'),
          el('button', { class: 'secondary', onclick: (e) => guarded(e.target, () => runTask('Cover', (pr) => gen.generateCover(p.id, kind, { prompt: prompt.value }, pr))) }, 'Prompt zeichnen'),
          c.image ? el('button', { class: 'secondary', onclick: (e) => guarded(e.target, () => downloadPng(build, `${p.title} - ${title}`)) }, 'PNG') : null,
        ),
      );
    })),
  ];
}

// --- Export & Sicherung ----------------------------------------------------
function viewExport() {
  const p = state.project;
  const pages = p.chapters.reduce((n, c) => n + c.pages.length, 0);
  const missing = p.chapters.reduce((n, c) => n + c.pages.reduce((m, pg) => m + pg.panels.filter((x) => !x.image).length, 0), 0);
  const check = (ok, text) => el('li', {}, ok ? '✅ ' : '⬜ ', text);
  return [
    el('h1', {}, 'Export & Sicherung'),
    el('div', { class: 'card' },
      el('h2', { style: 'margin-top:0' }, 'Band als PDF'),
      el('ul', {},
        check(p.covers.front.image, 'Frontcover'),
        check(p.covers.colorPage.image, 'Farbseite'),
        p.chapters.map((c) => check(c.titleImage?.image, `Kapitelbild „${c.title}“`)),
        check(pages > 0 && missing === 0, `${pages} Manga-Seiten${missing ? ` (${missing} Panels ohne Bild)` : ''}`),
        check(p.covers.back.image, 'Rückseite'),
      ),
      el('p', { class: 'hint' }, 'Fehlende Cover werden übersprungen, Panels ohne Bild erscheinen als graue Fläche.'),
      el('button', { class: 'primary', onclick: (e) => guarded(e.target, () => runTask('PDF-Export', async (progress) => {
        const pdf = await exportPdf(p, progress);
        download(pdf, `${safeName(p.title)} - Band ${p.volume}.pdf`);
      })) }, '📥 Band als PDF herunterladen'),
    ),
    el('div', { class: 'card' },
      el('h2', { style: 'margin-top:0' }, 'Sicherung'),
      el('p', { class: 'hint' }, 'Deine Projekte liegen nur in diesem Browser. Lade regelmäßig eine Sicherung herunter – damit kannst du das Projekt auch auf einem anderen Gerät öffnen. Wenn du die Browserdaten löschst, ist das Projekt sonst weg.'),
      el('button', { class: 'secondary', onclick: (e) => guarded(e.target, async () => download(await store.exportBackup(p.id), `${safeName(p.title)}.manga.json`)) }, '💾 Projekt sichern'),
    ),
  ];
}

// --- Start ----------------------------------------------------------------
$('#projectSelect').addEventListener('change', (e) => { state.view = 'settings'; openProject(e.target.value); });
$('#newProject').addEventListener('click', () => guarded(null, async () => {
  const title = prompt('Titel des neuen Manga:', 'Mein Manga');
  if (!title) return;
  const p = store.blankProject(title);
  await store.saveProject(p);
  state.view = 'settings';
  await loadProjects(p.id);
}));
$('#importFile').addEventListener('change', (e) => guarded(null, async () => {
  const file = e.target.files[0];
  if (!file) return;
  const p = await store.importBackup(file);
  e.target.value = '';
  state.view = 'settings';
  await loadProjects(p.id);
  toast(`„${p.title}“ geladen`, 'done');
}));
$('#importBtn').addEventListener('click', () => $('#importFile').click());

navigator.storage?.persist?.(); // Browser bitten, die Daten nicht automatisch zu löschen
registerServiceWorker();
initLightbox();
await loadProjects();

// Hat Android die App zwischendurch beendet? Dann offene AI-Horde-Aufträge abholen.
let resuming = false;
async function resumeJobs() {
  if (resuming || !gen.hasOrphanedJobs()) return;
  resuming = true;
  try { await runTask('Offene Bilder abholen', (progress) => gen.resumeOrphanedJobs(progress)); } finally { resuming = false; }
}
resumeJobs();
document.addEventListener('visibilitychange', () => { if (!document.hidden) resumeJobs(); });
