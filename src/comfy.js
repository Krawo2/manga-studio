// ComfyUI auf dem eigenen PC (eigene Grafikkarte, kostenlos, keine Warteschlange).
// Die App baut einen Workflow (Checkpoint → LoRAs → optional IP-Adapter mit dem
// Stil-Vorbild → KSampler → Bild), schickt ihn an /prompt und holt das Bild ab.
// ComfyUI muss mit „--enable-cors-header <Adresse dieser Seite>“ laufen.
import { loadSettings } from './store.js';

export const COMFY_DEFAULT_URL = 'http://127.0.0.1:8188';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const comfyBase = () => (loadSettings().comfyUrl || COMFY_DEFAULT_URL).trim().replace(/\/+$/, '');

// Eine https-Seite darf nur „localhost“/127.0.0.1 per http ansprechen, keine anderen Geräte im Netz.
export function comfyBlockedReason(url = comfyBase(), pageProtocol = location.protocol) {
  let u;
  try { u = new URL(url); } catch { return `„${url}“ ist keine gültige Adresse (Beispiel: ${COMFY_DEFAULT_URL}).`; }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (pageProtocol === 'https:' && u.protocol === 'http:' && !local) {
    return 'Der Browser blockiert http-Adressen anderer Geräte auf einer https-Seite. Öffne die App direkt auf dem PC, auf dem ComfyUI läuft (Adresse 127.0.0.1), oder mach ComfyUI per https erreichbar (z. B. mit Tailscale).';
  }
  return '';
}

function notReachable() {
  return new Error(comfyBlockedReason() || `ComfyUI ist unter ${comfyBase()} nicht erreichbar. Läuft ComfyUI auf diesem PC und wurde es mit „--enable-cors-header ${location.origin}“ gestartet? (Einstellungen → ComfyUI → Anleitung.) Am Handy geht ComfyUI nicht direkt – dort „AI Horde“ als Bildgenerator wählen.`);
}

async function comfyFetch(path, init) {
  const blocked = comfyBlockedReason();
  if (blocked) throw new Error(blocked);
  let res;
  try { res = await fetch(comfyBase() + path, init); } catch { throw notReachable(); }
  return res;
}

async function comfyJson(path, init) {
  const res = await comfyFetch(path, init);
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* kein JSON */ }
  if (!res.ok) {
    const e = new Error(comfyErrorText(json) || `ComfyUI-Fehler: HTTP ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return json;
}

// Fehlermeldungen von /prompt verständlich machen.
export function comfyErrorText(json) {
  if (!json) return '';
  const parts = [];
  for (const ne of Object.values(json.node_errors || {})) {
    for (const er of ne.errors || []) parts.push(`${ne.class_type}: ${er.details || er.message}`);
  }
  const all = [json.error?.message, ...parts].filter(Boolean).join(' – ');
  if (!all) return '';
  if (/ipadapter|clip.?vision/i.test(all)) return `ComfyUI: Für das Stil-Vorbild fehlen IP-Adapter-Dateien (${all}). Siehe Einstellungen → ComfyUI → „Stil-Vorbild einrichten“, oder dort „Stil-Bild direkt nutzen“ ausschalten.`;
  if (/ckpt_name|checkpoint/i.test(all)) return `ComfyUI: Checkpoint nicht gefunden (${all}). Wähle unter „Einstellungen & Stil“ einen vorhandenen Checkpoint.`;
  if (/lora_name/i.test(all)) return `ComfyUI: LoRA nicht gefunden (${all}). Prüfe die LoRA-Auswahl.`;
  return `ComfyUI: ${all}`;
}

// --- Was ist installiert? ---------------------------------------------------
const comboList = (spec) => {
  if (!Array.isArray(spec)) return [];
  if (Array.isArray(spec[0])) return spec[0];
  if (spec[0] === 'COMBO') return spec[1]?.options || [];
  return [];
};

async function nodeInfo(name) {
  const json = await comfyJson(`/object_info/${encodeURIComponent(name)}`);
  return json?.[name] || null;
}

async function modelFolder(folder, node, input) {
  try {
    const list = await comfyJson(`/models/${folder}`);
    if (Array.isArray(list)) return list;
  } catch (e) { if (!e.status) throw e; }
  const info = await nodeInfo(node);
  return comboList(info?.input?.required?.[input]);
}

let infoCache = null;
export async function comfyInfo({ fresh = false } = {}) {
  if (infoCache && !fresh && Date.now() - infoCache.at < 60e3) return infoCache;
  const [checkpoints, loras, ipa, ipLoader] = await Promise.all([
    modelFolder('checkpoints', 'CheckpointLoaderSimple', 'ckpt_name'),
    modelFolder('loras', 'LoraLoader', 'lora_name'),
    nodeInfo('IPAdapterAdvanced'),
    nodeInfo('IPAdapterUnifiedLoader'),
  ]);
  const weightTypes = comboList(ipa?.input?.required?.weight_type);
  const ipadapterFiles = ipa ? await modelFolder('ipadapter', 'IPAdapterModelLoader', 'ipadapter_file').catch(() => []) : [];
  const clipVision = ipa ? await modelFolder('clip_vision', 'CLIPVisionLoader', 'clip_name').catch(() => []) : [];
  infoCache = {
    at: Date.now(),
    checkpoints,
    loras,
    ipadapter: Boolean(ipa && ipLoader),
    ipadapterFiles,
    clipVision,
    weightType: ['style transfer precise', 'style transfer', 'strong style transfer'].find((w) => weightTypes.includes(w)) || 'style transfer',
  };
  return infoCache;
}
export const clearComfyInfo = () => { infoCache = null; };

// --- Modellfamilie am Dateinamen erkennen -------------------------------------
export function comfyFamily(ckpt = '', override = 'auto') {
  if (override && override !== 'auto') return override;
  const n = ckpt.toLowerCase();
  if (/pony/.test(n)) return 'pony';
  if (/illustrious|noob|ilxl|wai|hassaku|animagine|ntrmix|obsession|nova.?anime/.test(n)) return 'illustrious';
  if (/flux/.test(n)) return 'flux';
  if (/xl|sdxl/.test(n)) return 'sdxl';
  if (/sd.?1\.?5|v1-5|anything|counterfeit|meina|aom|dreamshaper(?!.*xl)/.test(n)) return 'sd15';
  return 'sdxl';
}

// Qualitäts-Stichworte und Standardwerte je Familie.
export const FAMILIES = {
  illustrious: { label: 'Illustrious / NoobAI (Anime)', prefix: 'masterpiece, best quality, very aesthetic, absurdres, ', negative: 'worst quality, low quality, lowres, blurry, jpeg artifacts, bad hands, extra digits, deformed', size: 1024, cfg: 5.5, steps: 28, sampler: 'euler_ancestral', scheduler: 'normal' },
  pony: { label: 'Pony', prefix: 'score_9, score_8_up, score_7_up, source_anime, ', negative: 'score_4, score_5, score_6, worst quality, low quality, blurry, bad hands', size: 1024, cfg: 6.5, steps: 28, sampler: 'euler_ancestral', scheduler: 'normal' },
  sdxl: { label: 'SDXL (allgemein)', prefix: 'masterpiece, best quality, ', negative: 'worst quality, low quality, lowres, blurry, jpeg artifacts, bad hands, deformed', size: 1024, cfg: 6, steps: 28, sampler: 'dpmpp_2m', scheduler: 'karras' },
  sd15: { label: 'SD 1.5', prefix: 'masterpiece, best quality, ', negative: 'worst quality, low quality, lowres, blurry, jpeg artifacts, bad hands, extra digits, deformed', size: 640, cfg: 7, steps: 28, sampler: 'dpmpp_2m', scheduler: 'karras' },
  flux: { label: 'Flux', prefix: '', negative: '', size: 1024, cfg: 1, steps: 24, sampler: 'euler', scheduler: 'simple' },
};

// Größe: gewünschte Fläche (size²), Seitenverhältnis wie das Panel, Vielfache von 64.
export function comfySize(width, height, size = 1024) {
  const scale = Math.sqrt((size * size) / (width * height));
  const round = (v) => Math.max(384, Math.round((v * scale) / 64) * 64);
  return { width: round(width), height: round(height) };
}

// --- Workflow im API-Format -------------------------------------------------------
export function comfyWorkflow({ ckpt, prompt, negative, width, height, seed, steps, cfg, sampler, scheduler, loras = [], style = null }) {
  const wf = { 1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt } } };
  let model = ['1', 0], clip = ['1', 1];
  loras.filter((l) => l?.name).forEach((l, i) => {
    const id = String(10 + i);
    const s = Number.isFinite(Number(l.strength)) ? Number(l.strength) : 1;
    wf[id] = { class_type: 'LoraLoader', inputs: { model, clip, lora_name: l.name, strength_model: s, strength_clip: s } };
    model = [id, 0]; clip = [id, 1];
  });
  if (style?.image) {
    wf[30] = { class_type: 'IPAdapterUnifiedLoader', inputs: { model, preset: 'PLUS (high strength)' } };
    wf[31] = { class_type: 'LoadImage', inputs: { image: style.image } };
    wf[32] = { class_type: 'IPAdapterAdvanced', inputs: { model: ['30', 0], ipadapter: ['30', 1], image: ['31', 0], weight: style.weight ?? 1, weight_type: style.weightType || 'style transfer', combine_embeds: 'concat', start_at: 0, end_at: 1, embeds_scaling: 'V only' } };
    model = ['32', 0];
  }
  wf[2] = { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip } };
  wf[3] = { class_type: 'CLIPTextEncode', inputs: { text: negative || '', clip } };
  wf[4] = { class_type: 'EmptyLatentImage', inputs: { width, height, batch_size: 1 } };
  wf[5] = { class_type: 'KSampler', inputs: { seed, steps, cfg, sampler_name: sampler, scheduler, denoise: 1, model, positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0] } };
  wf[6] = { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } };
  wf[7] = { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'manga-studio/bild' } };
  return wf;
}

// --- Stil-Bild hochladen (gleicher Inhalt → gleicher Name, kein doppeltes Hochladen) -------------
const uploaded = new Map();
async function uploadImage(blob) {
  const buf = await blob.arrayBuffer();
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-1', buf))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
  const name = `manga-studio-stil-${hash}.png`;
  if (uploaded.has(name)) return uploaded.get(name);
  const form = new FormData();
  form.append('image', new Blob([buf], { type: blob.type || 'image/png' }), name);
  form.append('overwrite', 'true');
  form.append('type', 'input');
  const json = await comfyJson('/upload/image', { method: 'POST', body: form });
  const ref = json.subfolder ? `${json.subfolder}/${json.name}` : json.name;
  uploaded.set(name, ref);
  return ref;
}

// --- Auftrag abschicken und auf das Bild warten -----------------------------------
const clientId = `manga-studio-${Math.random().toString(36).slice(2, 10)}`;

async function queuePosition(promptId) {
  try {
    const q = await comfyJson('/queue');
    if ((q.queue_running || []).some((x) => x[1] === promptId)) return 0;
    const idx = (q.queue_pending || []).map((x) => x[1]).indexOf(promptId);
    return idx >= 0 ? idx + 1 : null;
  } catch { return null; }
}

export async function comfyRun(workflow, { onStatus, timeoutMs = 20 * 60e3 } = {}) {
  const { prompt_id: id } = await comfyJson('/prompt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow, client_id: clientId }),
  });
  const started = Date.now();
  let lastPos;
  for (let i = 0; ; i++) {
    await sleep(i < 10 ? 700 : 1500);
    const hist = await comfyJson(`/history/${id}`);
    const entry = hist?.[id];
    if (entry) {
      const st = entry.status || {};
      if (st.status_str === 'error') {
        const msg = (st.messages || []).find((m) => m[0] === 'execution_error')?.[1];
        throw new Error(comfyErrorText({ error: { message: msg ? `${msg.node_type}: ${msg.exception_message}` : 'Fehler beim Zeichnen' } }));
      }
      const images = Object.values(entry.outputs || {}).flatMap((o) => o.images || []);
      if (images.length) {
        const img = images[0];
        const res = await comfyFetch(`/view?${new URLSearchParams({ filename: img.filename, subfolder: img.subfolder || '', type: img.type || 'output' })}`);
        if (!res.ok) throw new Error(`ComfyUI: Bild konnte nicht geladen werden (HTTP ${res.status}).`);
        return res.blob();
      }
      if (st.completed) throw new Error('ComfyUI hat kein Bild geliefert. Ist im Workflow ein Fehler aufgetreten? (Siehe ComfyUI-Fenster.)');
    }
    if (onStatus && i % 3 === 0) {
      const pos = await queuePosition(id);
      if (pos !== lastPos) {
        lastPos = pos;
        if (pos === 0) onStatus('ComfyUI zeichnet…');
        else if (pos) onStatus(`ComfyUI: Platz ${pos} in der Warteschlange…`);
      }
    }
    if (Date.now() - started > timeoutMs) throw new Error('ComfyUI hat nach 20 Minuten kein Bild geliefert. Hängt ComfyUI?');
  }
}

// --- Provider ----------------------------------------------------------------------
// Erwartet zusätzlich comfy: { ckpt, family, size, steps, cfg, loras, triggers, styleImage, styleWeight, useStyleImage }
export const comfyui = {
  label: 'ComfyUI auf deinem PC (eigene Grafikkarte, kostenlos)',
  available: () => true,
  async generate({ prompt, negative, width, height, onStatus, comfy = {} }) {
    const info = await comfyInfo();
    if (!info.checkpoints.length) throw new Error('In ComfyUI ist kein Checkpoint installiert (Ordner models/checkpoints).');
    const ckpt = comfy.ckpt && info.checkpoints.includes(comfy.ckpt) ? comfy.ckpt : info.checkpoints[0];
    if (comfy.ckpt && ckpt !== comfy.ckpt) onStatus?.(`Checkpoint „${comfy.ckpt}“ fehlt – nehme „${ckpt}“…`);
    const fam = FAMILIES[comfyFamily(ckpt, comfy.family)] || FAMILIES.sdxl;
    const loras = (comfy.loras || []).filter((l) => l?.name && info.loras.includes(l.name));
    const missing = (comfy.loras || []).filter((l) => l?.name && !info.loras.includes(l.name)).map((l) => l.name);
    if (missing.length) onStatus?.(`LoRA fehlt in ComfyUI: ${missing.join(', ')} – zeichne ohne…`);
    let style = null;
    if (comfy.styleImage && comfy.useStyleImage !== false) {
      if (info.ipadapter) style = { image: await uploadImage(comfy.styleImage), weight: comfy.styleWeight ?? 0.8, weightType: info.weightType };
      else onStatus?.('IP-Adapter fehlt in ComfyUI – Stil-Vorbild nur als Text…');
    }
    const triggers = (comfy.triggers || []).filter(Boolean).join(', ');
    const size = comfySize(width, height, Number(comfy.size) || fam.size);
    const wf = comfyWorkflow({
      ckpt,
      prompt: `${fam.prefix}${triggers ? `${triggers}, ` : ''}${prompt}`,
      negative: [negative, fam.negative].filter(Boolean).join(', '),
      ...size,
      seed: Math.floor(Math.random() * 2 ** 31),
      steps: Number(comfy.steps) || fam.steps,
      cfg: Number(comfy.cfg) || fam.cfg,
      sampler: fam.sampler,
      scheduler: fam.scheduler,
      loras,
      style,
    });
    onStatus?.('An ComfyUI geschickt…');
    return comfyRun(wf, { onStatus });
  },
};

// --- Startdatei & Einrichtung für die Windows-Portable-Version -------------------------
export function startBat(origin = location.origin) {
  return [
    '@echo off',
    'rem Manga Studio: startet ComfyUI so, dass die Web-App darauf zugreifen darf.',
    'rem Diese Datei in den Ordner ComfyUI_windows_portable legen (neben run_nvidia_gpu.bat) und doppelklicken.',
    'cd /d "%~dp0"',
    `.\\python_embeded\\python.exe -s ComfyUI\\main.py --windows-standalone-build --enable-cors-header ${origin}`,
    'pause',
    '',
  ].join('\r\n');
}

export function setupBat() {
  const hf = 'https://huggingface.co/h94/IP-Adapter/resolve/main';
  return [
    '@echo off',
    'rem Manga Studio: richtet das Stil-Vorbild (IP-Adapter) in ComfyUI ein.',
    'rem Diese Datei in den Ordner ComfyUI_windows_portable legen und doppelklicken. Download ca. 3,5 GB.',
    'cd /d "%~dp0"',
    'if not exist ComfyUI\\custom_nodes ( echo Bitte in den Ordner ComfyUI_windows_portable legen. & pause & exit /b 1 )',
    'mkdir ComfyUI\\models\\clip_vision 2>nul',
    'mkdir ComfyUI\\models\\ipadapter 2>nul',
    'if not exist ComfyUI\\custom_nodes\\ComfyUI_IPAdapter_plus (',
    '  echo Lade IP-Adapter-Erweiterung...',
    '  curl -L -o ipadapter_plus.zip https://github.com/cubiq/ComfyUI_IPAdapter_plus/archive/refs/heads/main.zip',
    '  tar -xf ipadapter_plus.zip -C ComfyUI\\custom_nodes',
    '  ren ComfyUI\\custom_nodes\\ComfyUI_IPAdapter_plus-main ComfyUI_IPAdapter_plus',
    '  del ipadapter_plus.zip',
    ')',
    'echo Lade Bild-Encoder (2,5 GB)...',
    `if not exist ComfyUI\\models\\clip_vision\\CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors curl -L -o ComfyUI\\models\\clip_vision\\CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors ${hf}/models/image_encoder/model.safetensors`,
    'echo Lade IP-Adapter fuer SDXL / Illustrious / Pony...',
    `if not exist ComfyUI\\models\\ipadapter\\ip-adapter-plus_sdxl_vit-h.safetensors curl -L -o ComfyUI\\models\\ipadapter\\ip-adapter-plus_sdxl_vit-h.safetensors ${hf}/sdxl_models/ip-adapter-plus_sdxl_vit-h.safetensors`,
    'echo Lade IP-Adapter fuer SD 1.5...',
    `if not exist ComfyUI\\models\\ipadapter\\ip-adapter-plus_sd15.safetensors curl -L -o ComfyUI\\models\\ipadapter\\ip-adapter-plus_sd15.safetensors ${hf}/models/ip-adapter-plus_sd15.safetensors`,
    'echo Fertig. ComfyUI jetzt (neu) starten.',
    'pause',
    '',
  ].join('\r\n');
}
