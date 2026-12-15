// Austauschbare Bildgeneratoren. Jeder bekommt
//   { prompt, negative, width, height, references: Blob[], styleReferences: Blob[], color, seedText }
//   references = Charakter-Vorlagen, styleReferences = nur Zeichenstil (andere Figuren)
// und liefert einen Bild-Blob zurück. Alle laufen direkt aus dem Browser.
import { loadSettings } from './store.js';
import { svgToPngBlob } from './render.js';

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
  label: 'OpenAI Bild-API (gpt-image, mit Referenzbildern)',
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

export const PROVIDERS = { placeholder, openai, automatic1111 };

export function providerInfo() {
  return Object.fromEntries(Object.entries(PROVIDERS).map(([id, p]) => [id, { label: p.label, available: p.available() }]));
}

export function getProvider(id) {
  const p = PROVIDERS[id] || placeholder;
  if (!p.available()) throw new Error(`Bildgenerator „${p.label}“ ist nicht eingerichtet (Einstellungen → Schlüssel).`);
  return p;
}
