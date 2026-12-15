// Setzt Seiten, Cover und Kapitelbilder als SVG zusammen (Panels, Rahmen,
// Sprechblasen, Titel). Reine Funktionen: Bilder kommen über `href(name)` herein.
import { PAGE, panelRects } from './presets.js';

const FONT = `'Comic Neue', 'Anime Ace', 'Comic Sans MS', 'DejaVu Sans', sans-serif`;
const TITLE_FONT = `'Bangers', 'Impact', 'DejaVu Sans', sans-serif`;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function wrap(text, maxChars) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    if (line && (line + ' ' + w).length > maxChars) {
      lines.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) lines.push(line);
  return lines;
}

// --- Sprechblasen ---------------------------------------------------------

// x, y, w, h = Außenmaße der Blase; die Form wird in diese Box gezeichnet.
function bubbleShape(kind, x, y, w, h, tailX, tailY) {
  const stroke = 'stroke="#000" stroke-width="3"';
  const cx = x + w / 2, cy = y + h / 2, rx = w / 2, ry = h / 2;
  if (kind === 'narration') {
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" ${stroke}/>`;
  }
  if (kind === 'shout') {
    const pts = [];
    const n = 24;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = i % 2 ? 0.8 : 1;
      pts.push(`${(cx + Math.cos(a) * rx * r).toFixed(1)},${(cy + Math.sin(a) * ry * r).toFixed(1)}`);
    }
    return `<polygon points="${pts.join(' ')}" fill="#fff" ${stroke} stroke-linejoin="miter"/>`;
  }
  if (kind === 'thought') {
    const puffs = [0, 1, 2].map((i) => {
      const f = 1.05 + i * 0.22;
      const px = cx + (tailX - cx) * (f - 0.5);
      const py = cy + ry * f;
      return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${10 - i * 3}" fill="#fff" ${stroke}/>`;
    });
    return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#fff" ${stroke} stroke-dasharray="14 5"/>${puffs.join('')}`;
  }
  // normale Sprechblase mit Schwänzchen
  const bx = cx + (tailX > cx ? rx * 0.2 : -rx * 0.2);
  const tail = `<path d="M ${bx - 14} ${cy + ry * 0.8} L ${tailX} ${tailY} L ${bx + 14} ${cy + ry * 0.8} Z" fill="#fff" ${stroke} stroke-linejoin="round"/>`;
  const body = `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#fff" ${stroke}/>`;
  const cover = `<ellipse cx="${cx}" cy="${cy}" rx="${rx - 1.5}" ry="${ry - 1.5}" fill="#fff"/>`;
  return tail + body + cover;
}

// Wie viel größer als der Textblock die Blase je nach Art ist (Faktor, Zusatz-px).
const BOX = {
  speech: [1.42, 1.42, 14, 12],
  thought: [1.45, 1.45, 18, 14],
  shout: [1.6, 1.75, 26, 22],
  narration: [1, 1, 28, 20],
};

function lettering(panel, rect, direction) {
  const items = (panel.dialogue || []).filter((d) => d.text?.trim());
  if (!items.length) return '';
  const out = [];
  const pad = 12;
  const startRight = direction === 'rtl';
  let cursorY = rect.y + pad;
  const baseFs = rect.w < 380 ? 21 : 25;

  items.forEach((d, i) => {
    if (d.kind === 'sfx') {
      const size = Math.min(90, Math.max(40, rect.w / 7));
      const sx = rect.x + rect.w * (i % 2 ? 0.15 : 0.5);
      const sy = rect.y + rect.h * 0.75;
      out.push(`<text x="${sx}" y="${sy}" font-family="${TITLE_FONT}" font-size="${size}" font-weight="900" fill="#000" stroke="#fff" stroke-width="6" paint-order="stroke" transform="rotate(-12 ${sx} ${sy})">${esc(d.text)}</text>`);
      return;
    }
    const kind = BOX[d.kind] ? d.kind : 'speech';
    const [fx, fy, ax, ay] = BOX[kind];
    const fs = kind === 'shout' ? baseFs + 2 : baseFs;
    const charW = fs * 0.62;
    const lh = fs * 1.2;
    // maximale Blasenbreite → daraus maximale Textbreite
    const maxBox = Math.min(rect.w * (kind === 'narration' ? 0.62 : 0.55), 420);
    const maxText = (maxBox - ax) / fx;
    const lines = wrap(d.text, Math.max(5, Math.floor(maxText / charW)));
    const tw = Math.max(...lines.map((l) => l.length)) * charW;
    const th = lines.length * lh;
    const w = tw * fx + ax;
    const h = th * fy + ay;
    // abwechselnd an Start- und Gegenseite der Leserichtung
    const right = startRight ? i % 2 === 0 : i % 2 === 1;
    let bx = right ? rect.x + rect.w - pad - w : rect.x + pad;
    let by = cursorY;
    if (kind === 'narration') {
      bx = startRight ? rect.x + rect.w - w - 3 : rect.x + 3;
      if (i === 0) by = rect.y + 3;
    }
    if (by + h > rect.y + rect.h - pad) by = Math.max(rect.y + pad, rect.y + rect.h - pad - h);
    const tailX = bx + w / 2 + (right ? -w * 0.2 : w * 0.2);
    const tailY = Math.min(by + h + 40, rect.y + rect.h - 8);
    out.push(bubbleShape(kind, bx, by, w, h, tailX, tailY));
    const italic = kind === 'thought' ? ' font-style="italic"' : '';
    const weight = kind === 'shout' ? '900' : '700';
    const textTop = by + h / 2 - th / 2;
    lines.forEach((l, li) => {
      out.push(`<text x="${bx + w / 2}" y="${(textTop + fs * 0.9 + li * lh).toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-size="${fs}" font-weight="${weight}"${italic} fill="#000">${esc(l)}</text>`);
    });
    cursorY = by + h + (kind === 'narration' ? 8 : kind === 'thought' ? 40 : 26);
  });
  return out.join('\n');
}

// --- Seite ----------------------------------------------------------------

export async function pageSvg(project, page, href, pageNumber) {
  const { width, height } = PAGE;
  const rects = panelRects(page.layout, project.readingDirection);
  const parts = [`<rect width="${width}" height="${height}" fill="#fff"/>`];
  const defs = [];
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    const panel = page.panels[i];
    const clip = `clip-${page.id}-${i}`;
    defs.push(`<clipPath id="${clip}"><rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/></clipPath>`);
    const src = panel ? await href(panel.image) : null;
    if (src) {
      parts.push(`<image href="${src}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clip})"/>`);
    } else {
      parts.push(`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="#ececec"/>`);
      parts.push(`<text x="${r.x + r.w / 2}" y="${r.y + r.h / 2}" text-anchor="middle" font-family="${FONT}" font-size="24" fill="#999">${panel ? 'Bild noch nicht erzeugt' : 'leeres Panel'}</text>`);
    }
    if (panel) parts.push(`<g clip-path="url(#${clip})">${lettering(panel, r, project.readingDirection)}</g>`);
    parts.push(`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="none" stroke="#000" stroke-width="5"/>`);
  }
  if (pageNumber) {
    parts.push(`<text x="${width / 2}" y="${height - 22}" text-anchor="middle" font-family="${FONT}" font-size="20" fill="#444">${pageNumber}</text>`);
  }
  return wrapSvg(defs, parts);
}

function wrapSvg(defs, parts) {
  const { width, height } = PAGE;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${defs.join('')}</defs>${parts.join('\n')}</svg>`;
}

function fullBleed(src) {
  const { width, height } = PAGE;
  return src
    ? `<image href="${src}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/>`
    : `<rect width="${width}" height="${height}" fill="#ddd"/><text x="${width / 2}" y="${height / 2}" text-anchor="middle" font-family="${FONT}" font-size="34" fill="#888">Bild noch nicht erzeugt</text>`;
}

function bigTitle(text, x, y, size, anchor = 'middle', fill = '#fff') {
  const lines = wrap(text, Math.max(8, Math.floor(1050 / (size * 0.58))));
  return lines
    .map((l, i) => `<text x="${x}" y="${y + i * size * 1.05}" text-anchor="${anchor}" font-family="${TITLE_FONT}" font-size="${size}" font-weight="900" fill="${fill}" stroke="#000" stroke-width="${size / 9}" stroke-linejoin="round" paint-order="stroke" letter-spacing="2">${esc(l)}</text>`)
    .join('');
}

// --- Cover, Farbseite, Rückseite ------------------------------------------

export async function coverSvg(project, kind, href) {
  const { width, height } = PAGE;
  const c = project.covers[kind] || {};
  const parts = [fullBleed(await href(c.image))];
  if (kind === 'front') {
    parts.push(`<rect width="${width}" height="420" fill="url(#topfade)"/>`);
    parts.push(bigTitle(project.title, width / 2, 170, 130));
    parts.push(`<circle cx="${width - 110}" cy="${height - 130}" r="70" fill="#d62828" stroke="#fff" stroke-width="6"/><text x="${width - 110}" y="${height - 108}" text-anchor="middle" font-family="${TITLE_FONT}" font-size="70" font-weight="900" fill="#fff">${esc(project.volume)}</text>`);
    if (project.author) parts.push(`<text x="60" y="${height - 70}" font-family="${FONT}" font-size="44" font-weight="700" fill="#fff" stroke="#000" stroke-width="5" paint-order="stroke">${esc(project.author)}</text>`);
  } else if (kind === 'colorPage') {
    parts.push(`<rect y="${height - 330}" width="${width}" height="330" fill="url(#botfade)"/>`);
    parts.push(bigTitle(project.title, width / 2, height - 190, 100));
    if (project.author) parts.push(`<text x="${width / 2}" y="${height - 70}" text-anchor="middle" font-family="${FONT}" font-size="38" fill="#fff">${esc(project.author)}</text>`);
  } else if (kind === 'back') {
    const blurb = wrap(c.blurb || '', 42);
    const boxH = Math.max(160, blurb.length * 46 + 90);
    const by = height / 2 - boxH / 2;
    parts.push(`<rect x="110" y="${by}" width="${width - 220}" height="${boxH}" rx="24" fill="#fff" fill-opacity="0.88" stroke="#000" stroke-width="4"/>`);
    blurb.forEach((l, i) => parts.push(`<text x="${width / 2}" y="${by + 70 + i * 46}" text-anchor="middle" font-family="${FONT}" font-size="34" fill="#111">${esc(l)}</text>`));
    parts.push(`<text x="${width / 2}" y="${height - 60}" text-anchor="middle" font-family="${TITLE_FONT}" font-size="48" fill="#fff" stroke="#000" stroke-width="5" paint-order="stroke">${esc(project.title)} · Band ${esc(project.volume)}</text>`);
  }
  const defs = [
    `<linearGradient id="topfade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>`,
    `<linearGradient id="botfade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.7"/></linearGradient>`,
  ];
  return wrapSvg(defs, parts);
}

export async function chapterTitleSvg(project, chapter, href) {
  const { width } = PAGE;
  const parts = [fullBleed(await href(chapter.titleImage?.image))];
  parts.push(`<rect width="${width}" height="430" fill="url(#topfade)"/>`);
  parts.push(`<text x="${width / 2}" y="110" text-anchor="middle" font-family="${FONT}" font-size="46" font-weight="700" fill="#fff" stroke="#000" stroke-width="5" paint-order="stroke" letter-spacing="8">KAPITEL ${esc(chapter.number)}</text>`);
  parts.push(bigTitle(chapter.title, width / 2, 220, 96));
  const defs = [`<linearGradient id="topfade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.6"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>`];
  return wrapSvg(defs, parts);
}
