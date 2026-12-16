// Austauschbare Bildgeneratoren. Jeder bekommt
//   { prompt, negative, width, height, references: Blob[], styleReferences: Blob[], color, seedText }
//   references = Charakter-Vorlagen, styleReferences = nur Zeichenstil (andere Figuren)
//   model = gewähltes Modell (AI Horde), onStatus(text) = Zwischenstand (Warteschlange …)
//   target = wohin das Bild gehört (für das Fortsetzen nach einem Neustart der App)
// und liefert einen Bild-Blob zurück. Alle laufen direkt aus dem Browser.
import { loadSettings } from './store.js';
import { svgToPngBlob } from './render.js';
import { comfyui } from './comfy.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function wrap(text, maxChars) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars) {
      if (line) lines.push(line);
      line = w;
    } else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  return lines;
}

const base64ToBlob = (b64, type = 'image/png') => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
};

// --- Platzhalter: funktioniert ohne Schlüssel, zeigt den Prompt als Skizze --
const placeholder = {
  label: 'Platzhalter-Skizzen (offline, kostenlos)',
  available: () => true,
  async generate({ prompt, width, height, color, seedText }) {
    let h = 0;
    for (const c of seedText || prompt) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const hue = h % 360;
    const bg = color ? `hsl(${hue},45%,82%)` : '#f2f2f2';
    const fg = color ? `hsl(${(hue + 180) % 360},35%,35%)` : '#555';
    const lines = wrap(prompt, Math.floor(width / 15)).slice(0, Math.floor((height - 80) / 26));
    const shapes = Array.from({ length: 7 }, (_, i) => {
      const x = (h >> i) % width;
      const y = (h >> (i + 3)) % height;
      const r = 40 + ((h >> (i + 5)) % 160);
      return `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${fg}" stroke-opacity="0.18" stroke-width="6"/>`;
    }).join('');
    const rays = Array.from({ length: 30 }, (_, i) => `<line x1="${width / 2}" y1="${height / 2}" x2="${Math.cos(i / 4.77) * width * 2 + width / 2}" y2="${Math.sin(i / 4.77) * height * 2 + height / 2}" stroke-width="3"/>`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <rect width="100%" height="100%" fill="${bg}"/>${shapes}
      <g stroke="${fg}" stroke-opacity="0.12">${rays}</g>
      <text x="24" y="44" font-family="sans-serif" font-size="22" font-weight="bold" fill="${fg}">[Platzhalter – Bild-KI nicht aktiv]</text>
      ${lines.map((l, i) => `<text x="24" y="${84 + i * 26}" font-family="sans-serif" font-size="19" fill="#222">${esc(l)}</text>`).join('')}
    </svg>`;
    return svgToPngBlob(svg, width, height);
  },
};

// --- OpenAI Bild-API (gpt-image): nutzt Charakter-Referenzbilder ----------
function openaiSize(width, height) {
  const r = width / height;
  if (r > 1.2) return '1536x1024';
  if (r < 0.83) return '1024x1536';
  return '1024x1024';
}

function referenceInstructions(nChars, nStyles) {
  const parts = [];
  if (nChars) parts.push(`Image${nChars > 1 ? `s 1-${nChars}` : ' 1'}: character design references. Keep these characters' face, hair, colors and outfit.`);
  if (nStyles) {
    const a = nChars + 1, b = nChars + nStyles;
    parts.push(`Image${nStyles > 1 ? `s ${a}-${b}` : ` ${a}`}: art style examples from the same manga showing OTHER characters. Match their drawing style exactly (line work, shading, proportions, eye style, coloring), but do NOT draw those characters unless the prompt names them.`);
  }
  return `${parts.join('\n')}\nDraw a completely new image:\n`;
}

const openai = {
  label: 'OpenAI Bild-API (kostenpflichtig)',
  available: () => Boolean(loadSettings().openaiKey),
  async generate({ prompt, width, height, references = [], styleReferences = [] }) {
    const s = loadSettings();
    const size = openaiSize(width, height);
    const headers = { Authorization: `Bearer ${s.openaiKey}` };
    let res;
    const chars = references.slice(0, 8);
    const styles = styleReferences.slice(0, 8 - chars.length);
    if (chars.length || styles.length) {
      // Edit-Endpunkt mit mehreren Referenzbildern → konsistente Charaktere und einheitlicher Stil.
      const form = new FormData();
      form.append('model', s.openaiModel);
      form.append('prompt', referenceInstructions(chars.length, styles.length) + prompt);
      form.append('size', size);
      form.append('quality', s.openaiQuality);
      [...chars, ...styles].forEach((blob, i) => {
        const type = blob.type || 'image/png';
        form.append('image[]', blob, `ref${i}.${type.split('/')[1]}`);
      });
      res = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers, body: form });
    } else {
      res = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: s.openaiModel, prompt, size, quality: s.openaiQuality, n: 1 }),
      });
    }
    const json = await res.json();
    if (!res.ok) throw new Error(`OpenAI-Bildfehler: ${json.error?.message || res.status}`);
    return base64ToBlob(json.data[0].b64_json);
  },
};

// --- AI Horde: kostenlos, Grafikkarten von Freiwilligen (aihorde.net) --------
// Ohne Konto mit dem anonymen Schlüssel; ein kostenloser eigener Schlüssel bringt
// Vorrang in der Warteschlange. Ablauf: Auftrag abschicken → Status abfragen → Bild holen.
export const HORDE_API = 'https://aihorde.net/api/v2';
const HORDE_ANON = '0000000000';
const hordeHeaders = () => ({ apikey: loadSettings().hordeKey || HORDE_ANON, 'Client-Agent': 'manga-web-app:1.0:anonymous' });
const waitText = (sec) => (sec < 90 ? `${sec} s` : `${Math.round(sec / 60)} Min.`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Modelle mit eindeutig erotischem Schwerpunkt blenden wir in der Auswahl ganz aus.
export const isAdultModel = (name) => /nsfw|hentai|ntr\b|porn|furry/i.test(name);
export const isAnimeModel = (name) => !isAdultModel(name) && /anim|anything|counterfeit|meina|waifu|manga|aam|toon|cartoon|kawai|niji|illustrious|noob|hassaku/i.test(name);
const isXL = (name) => /xl|pony|illustrious|noob|flux|sd3/i.test(name);
const isFast = (name) => /turbo|lightning|hyper|schnell/i.test(name);

// „Automatisch“: mit Kudos (volle Größe ~1 MP) moderne SDXL-Anime-Modelle. Ohne Kudos gibt es nur
// ~0,3 MP – daran zerfallen XL-Modelle zu abstraktem Brei (echter Test), deshalb dann SD-1.5-Anime-Modelle,
// die genau für diese Größe gebaut sind. „*“ = irgendein freies Modell (am schnellsten, Stil zufällig).
export const HORDE_AUTO_MODELS = ['Hassaku XL', 'Nova Anime XL', 'Animagine XL'];
export const HORDE_AUTO_MODELS_SMALL = ['MeinaMix', 'Anything v5', 'Counterfeit', 'Anything Diffusion'];
export const hordeModelList = (model, { free = false } = {}) => (model === '*' ? [] : model ? [model] : free ? HORDE_AUTO_MODELS_SMALL : HORDE_AUTO_MODELS);

// Feinschliff je nach Modellfamilie: Qualitäts-Tags, Negativ-Prompt, Hochskalierer.
export function hordeTuning(models) {
  const names = models.join(' ');
  const anime = models.length > 0 && models.every(isAnimeModel);
  const xl = models.length > 0 && models.every(isXL);
  const pony = /pony/i.test(names);
  const prefix = pony ? 'score_9, score_8_up, score_7_up, source_anime, '
    : anime && xl ? 'masterpiece, best quality, very aesthetic, absurdres, '
    : anime ? 'masterpiece, best quality, ' : '';
  const negative = 'worst quality, low quality, lowres, blurry, jpeg artifacts, bad hands, extra digits, deformed';
  return { prefix, negative, xl, upscaler: anime ? 'RealESRGAN_x4plus_anime_6B' : 'RealESRGAN_x2plus' };
}

// Größe passend zum Modell: SDXL ~1 Megapixel, ältere Modelle ~0,6 MP, immer Vielfache von 64.
// Ohne Kudos (Punkte) zeichnet AI Horde bei Andrang nur bis 576×576 Pixel Fläche kostenlos.
export const HORDE_FREE_AREA = 576 * 576;
export function hordeSize(width, height, model, { free = true } = {}) {
  const target = free ? HORDE_FREE_AREA : (isXL(model || '') ? 1024 * 1024 : 640 * 640);
  const scale = Math.sqrt(target / (width * height));
  const round = (v) => Math.max(320, Math.floor((v * scale) / 64) * 64);
  let size = { width: round(width), height: round(height) };
  // nie über die Zielfläche (wegen der Untergrenze bei sehr schmalen Panels)
  while (size.width * size.height > target) size = size.width >= size.height ? { ...size, width: size.width - 64 } : { ...size, height: size.height - 64 };
  return size;
}

// Kudos des eigenen Kontos (5 Minuten zwischengespeichert). Ohne Schlüssel: 0.
let kudosCache = { key: null, at: 0, kudos: 0 };
async function hordeKudos() {
  const key = loadSettings().hordeKey;
  if (!key) return 0;
  if (kudosCache.key === key && Date.now() - kudosCache.at < 5 * 60e3) return kudosCache.kudos;
  try {
    const res = await fetch(`${HORDE_API}/find_user`, { headers: hordeHeaders() });
    const json = await res.json();
    kudosCache = { key, at: Date.now(), kudos: res.ok ? Number(json.kudos) || 0 : 0 };
  } catch {
    kudosCache = { key, at: Date.now(), kudos: 0 };
  }
  return kudosCache.kudos;
}

export async function hordeModels() {
  const res = await fetch(`${HORDE_API}/status/models?type=image`, { headers: { 'Client-Agent': hordeHeaders()['Client-Agent'] } });
  if (!res.ok) throw new Error(`AI Horde nicht erreichbar (HTTP ${res.status})`);
  const list = await res.json();
  return list.filter((m) => m.count > 0 && !isAdultModel(m.name)).map((m) => ({ name: m.name, workers: m.count, queued: m.queued || 0, eta: m.eta || 0, anime: isAnimeModel(m.name) }))
    .sort((a, b) => b.anime - a.anime || b.workers - a.workers);
}

async function hordeJson(res, what) {
  let json = {};
  try { json = await res.json(); } catch { /* leer */ }
  if (!res.ok) {
    if (/anonymous/i.test(json.message || '') && !loadSettings().hordeKey) {
      throw new Error('AI Horde ist für anonyme Nutzer gerade voll. Hol dir einen kostenlosen Schlüssel auf aihorde.net/register und trag ihn unter „Einstellungen & Stil“ → „AI Horde“ ein. Dann geht es sofort und schneller.');
    }
    const hint = { KudosUpfront: ' (Bild zu groß für die kostenlose Nutzung)', TooManyPrompts: ' (zu viele Aufträge gleichzeitig – stell „Panels gleichzeitig“ niedriger)', InvalidAPIKey: ' (Horde-Schlüssel prüfen)' }[json.rc] || '';
    const err = new Error(`AI Horde ${what}: ${json.message || `HTTP ${res.status}`}${hint}`);
    err.rc = json.rc;
    err.status = res.status;
    throw err;
  }
  return json;
}

// Offene Aufträge merken (localStorage), damit sie einen Neustart der App überleben.
// AI Horde löscht Aufträge, nach denen 10 Minuten niemand fragt.
const PENDING_KEY = 'manga-studio-horde-jobs';
const activeIds = new Set();
const readPending = () => { try { return JSON.parse(localStorage.getItem(PENDING_KEY) || '[]'); } catch { return []; } };
const writePending = (list) => localStorage.setItem(PENDING_KEY, JSON.stringify(list));
const addPending = (job) => writePending([...readPending().filter((j) => j.id !== job.id), job]);
const removePending = (id) => writePending(readPending().filter((j) => j.id !== id));

// Aufträge, die gerade niemand in dieser Sitzung abfragt (z. B. nach einem Neustart).
export function orphanedHordeJobs() {
  const fresh = readPending().filter((j) => Date.now() - j.submittedAt < 70 * 60e3);
  writePending(fresh);
  return fresh.filter((j) => !activeIds.has(j.id));
}

// Wartet auf einen Auftrag und liefert das Bild. Fragt alle paar Sekunden nach,
// damit der Auftrag auf dem Server nicht verfällt.
export async function hordeWait(id, { onStatus = () => {}, startedAt = Date.now() } = {}) {
  activeIds.add(id);
  try {
    let delay = 2500;
    for (;;) {
      await sleep(delay);
      delay = Math.min(delay + 1000, 6000);
      let check;
      try {
        check = await hordeJson(await fetch(`${HORDE_API}/generate/check/${id}`, { headers: hordeHeaders() }), 'Statusfehler');
      } catch (e) {
        if (e.status === 404) {
          // AI Horde löscht Aufträge, die 20 Minuten warten, ohne dass ein Server sie übernimmt.
          const err = new Error('AI Horde: Der Auftrag stand über 20 Minuten in der Warteschlange und wurde von AI Horde gelöscht. Bitte später noch einmal zeichnen – mit eigenem Horde-Schlüssel geht es meist schneller.');
          err.expired = true;
          throw err;
        }
        if (Date.now() - startedAt > 60 * 60e3) throw e;
        continue; // kurzer Netzaussetzer → weiter warten
      }
      if (check.faulted) throw new Error('AI Horde: Der Server ist beim Zeichnen abgestürzt – bitte noch einmal versuchen.');
      if (check.is_possible === false) {
        fetch(`${HORDE_API}/generate/status/${id}`, { method: 'DELETE', headers: hordeHeaders() }).catch(() => {});
        throw new Error('AI Horde: Gerade kann kein Server dieses Modell zeichnen. Wähle unter „Einstellungen & Stil“ ein anderes Modell oder „Irgendein Modell“.');
      }
      if (check.done) break;
      if (Date.now() - startedAt > 60 * 60e3) {
        fetch(`${HORDE_API}/generate/status/${id}`, { method: 'DELETE', headers: hordeHeaders() }).catch(() => {});
        throw new Error('AI Horde: Nach 60 Minuten noch nicht fertig – abgebrochen. Probier ein Modell mit mehr Servern oder „Irgendein Modell“.');
      }
      onStatus(check.processing ? 'Wird gerade gezeichnet…' : `In der Warteschlange${check.queue_position ? ` (Platz ${check.queue_position})` : ''}${check.wait_time ? `, noch ca. ${waitText(check.wait_time)}` : ''}…`);
    }
    const status = await hordeJson(await fetch(`${HORDE_API}/generate/status/${id}`, { headers: hordeHeaders() }), 'Ergebnisfehler');
    const gen = status.generations?.[0];
    if (!gen?.img) throw new Error('AI Horde hat kein Bild geliefert – bitte noch einmal versuchen.');
    if (gen.censored) throw new Error('AI Horde: Das Bild wurde vom Sicherheitsfilter blockiert. Formuliere die Beschreibung etwas anders.');
    if (/^https?:/.test(gen.img)) {
      const img = await fetch(gen.img);
      if (!img.ok) throw new Error(`AI Horde: Bild konnte nicht geladen werden (HTTP ${img.status})`);
      return await img.blob();
    }
    return base64ToBlob(gen.img, 'image/webp');
  } finally {
    activeIds.delete(id);
    removePending(id);
  }
}

async function hordeSubmit(body) {
  let res;
  try {
    res = await fetch(`${HORDE_API}/generate/async`, { method: 'POST', headers: { ...hordeHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('AI Horde nicht erreichbar. Bist du online?');
  }
  return hordeJson(res, 'hat den Auftrag abgelehnt');
}

// Abschicken und warten. Verfällt der Auftrag nach 20 Minuten in der Warteschlange,
// wird er automatisch neu eingereiht (bis zu 3-mal).
const MAX_RESUBMITS = 3;
export async function hordeRun(body, { onStatus = () => {}, target = null, existingId = null, startedAt = Date.now(), resubmits = 0 } = {}) {
  let id = existingId;
  let since = startedAt;
  for (let round = resubmits; ; round++) {
    if (!id) {
      ({ id } = await hordeSubmit(body));
      since = Date.now();
      activeIds.add(id);
      if (target) addPending({ id, target, body, submittedAt: since, resubmits: round });
    }
    try {
      return await hordeWait(id, { onStatus, startedAt: since });
    } catch (e) {
      if (!e.expired || round >= MAX_RESUBMITS) throw e;
      onStatus(`Nach 20 Min. Warteschlange von AI Horde gelöscht – wird neu eingereiht (${round + 1}/${MAX_RESUBMITS})…`);
      id = null;
    }
  }
}

const horde = {
  label: 'AI Horde (kostenlos, Freiwilligen-Netzwerk)',
  available: () => true,
  async generate({ prompt, negative, width, height, model, onStatus = () => {}, target = null }) {
    // Große Bilder nur, wenn das Konto genug Kudos hat – sonst kostenlose Größe.
    let free = (await hordeKudos()) < 50;
    let upscale = true; // kleines Gratis-Bild per Hochskalierer nachschärfen
    const body = (isFree) => {
      const models = hordeModelList(model, { free: isFree });
      const tune = hordeTuning(models);
      const fast = models.length > 0 && models.every(isFast);
      return {
      prompt: `${tune.prefix}${prompt} ### ${[negative, tune.negative].filter(Boolean).join(', ')}`,
      params: {
        sampler_name: 'k_euler_a', cfg_scale: fast ? 2 : (tune.xl ? 6 : 7), steps: fast ? 8 : (isFree ? 24 : 28), karras: true, n: 1,
        ...hordeSize(width, height, tune.xl ? 'xl' : (models[0] || ''), { free: isFree }),
        ...(isFree && upscale ? { post_processing: [tune.upscaler] } : {}),
      },
      models,
      nsfw: false,
      censor_nsfw: true,
      replacement_filter: true,
      trusted_workers: false,
      slow_workers: true,
      r2: true,
      };
    };
    onStatus('Auftrag wird an AI Horde geschickt…');
    let accepted = null;
    let id = null;
    for (let attempt = 0; ; attempt++) {
      const candidate = body(free);
      try {
        ({ id } = await hordeSubmit(candidate));
        accepted = candidate;
        break;
      } catch (e) {
        if (attempt > 2) throw e;
        if (e.rc === 'KudosUpfront' && !free) {
          free = true; // Kudos reichen doch nicht → kostenlose Größe
          kudosCache = { ...kudosCache, at: Date.now(), kudos: 0 }; // für die nächsten Minuten merken
        } else if (upscale && free && (e.rc === 'KudosUpfront' || /post.?process|upscal/i.test(e.message))) {
          upscale = false; // Hochskalieren gerade nicht kostenlos → ohne
        } else throw e;
      }
    }
    const startedAt = Date.now();
    activeIds.add(id);
    if (target) addPending({ id, target, body: accepted, submittedAt: startedAt, resubmits: 0 });
    return hordeRun(accepted, { onStatus, target, existingId: id, startedAt });
  },
};

// --- Lokales Stable Diffusion (AUTOMATIC1111 / Forge) ----------------------
// Start mit: --api --cors-allow-origins=<Adresse dieser Seite>
const automatic1111 = {
  label: 'Stable Diffusion lokal (AUTOMATIC1111/Forge)',
  available: () => Boolean(loadSettings().a1111Url),
  async generate({ prompt, negative, width, height }) {
    const s = loadSettings();
    const scale = 1024 / Math.max(width, height);
    const round = (v) => Math.max(256, Math.round((v * scale) / 64) * 64);
    let res;
    try {
      res = await fetch(`${s.a1111Url.replace(/\/$/, '')}/sdapi/v1/txt2img`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, negative_prompt: negative, width: round(width), height: round(height), steps: 28, cfg_scale: 6.5, sampler_name: 'DPM++ 2M' }),
      });
    } catch {
      throw new Error('Stable Diffusion nicht erreichbar. Läuft die WebUI mit --api und --cors-allow-origins?');
    }
    if (!res.ok) throw new Error(`Stable-Diffusion-Fehler: HTTP ${res.status}`);
    const json = await res.json();
    return base64ToBlob(json.images[0]);
  },
};

export const PROVIDERS = { comfyui, horde, placeholder, openai, automatic1111 };

export function providerInfo() {
  return Object.fromEntries(Object.entries(PROVIDERS).map(([id, p]) => [id, { label: p.label, available: p.available() }]));
}

export function getProvider(id) {
  const p = PROVIDERS[id] || placeholder;
  if (!p.available()) throw new Error(`Bildgenerator „${p.label}“ ist nicht eingerichtet (Einstellungen → Schlüssel).`);
  return p;
}
