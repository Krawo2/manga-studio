// Zeichenstile, Farbmodi und Seitenlayouts.

export const STYLES = {
  shonen: {
    label: 'Shōnen (Action, dynamisch)',
    prompt: 'shonen manga style, dynamic action poses, bold confident ink lines, speed lines, high energy, expressive faces',
  },
  shojo: {
    label: 'Shōjo (romantisch, zart)',
    prompt: 'shojo manga style, delicate thin linework, large sparkling expressive eyes, flowing hair, soft floral and sparkle backgrounds, elegant',
  },
  seinen: {
    label: 'Seinen (realistisch, detailliert)',
    prompt: 'seinen manga style, realistic anatomy and proportions, detailed cross-hatching, cinematic composition, mature atmosphere, detailed backgrounds',
  },
  gekiga: {
    label: 'Gekiga (dramatisch, düster)',
    prompt: 'gekiga style, gritty dramatic realism, heavy ink shadows, rough brush strokes, intense mood, 1970s alternative manga',
  },
  chibi: {
    label: 'Chibi / Kawaii',
    prompt: 'chibi kawaii manga style, super-deformed cute characters with big heads, rounded simple shapes, playful comedic expressions',
  },
  retro: {
    label: 'Retro 80er/90er',
    prompt: '1980s-1990s retro anime manga style, sharp angular faces, big shoulder pads era fashion, classic cel-shaded look',
  },
  sketch: {
    label: 'Bleistift-Skizze',
    prompt: 'rough pencil sketch manga style, visible construction lines, graphite shading, unfinished artistic storyboard look',
  },
  webtoon: {
    label: 'Webtoon (clean, digital)',
    prompt: 'modern korean webtoon style, clean digital lineart, smooth soft shading, attractive character designs',
  },
};

export const COLOR_MODES = {
  bw: {
    label: 'Schwarz-Weiß mit Rasterfolie',
    prompt: 'black and white manga page art, pure ink lineart, screentone halftone shading, high contrast, monochrome, no color',
    short: 'black and white, monochrome',
  },
  grayscale: {
    label: 'Graustufen (getuscht)',
    prompt: 'grayscale manga art, ink wash shading, soft gray gradients, monochrome, no color',
    short: 'grayscale, monochrome',
  },
  color: {
    label: 'Farbig',
    prompt: 'full color manga illustration, vibrant cel shading, rich harmonious colors',
    short: 'full color',
  },
  watercolor: {
    label: 'Aquarell-Farbe',
    prompt: 'full color manga illustration painted with soft watercolor, gentle color bleeding, paper texture',
    short: 'watercolor colors',
  },
};

export const SHOTS = ['establishing', 'wide', 'medium', 'close-up', 'extreme-close-up', 'over-the-shoulder', 'birds-eye', 'low-angle'];

// Seitenformat (ca. B5-Verhältnis) in Pixeln.
export const PAGE = { width: 1200, height: 1700, margin: 60, gutter: 22 };

// Layouts: Panel-Rechtecke als Bruchteile der Nutzfläche [x, y, w, h], in
// Leserichtung links→rechts definiert. Für Rechts-nach-links (japanisch)
// werden sie beim Rendern horizontal gespiegelt.
export const LAYOUTS = {
  '1-splash': { panels: 1, label: 'Ganzseite (Splash)', rects: [[0, 0, 1, 1]] },
  '2-rows': { panels: 2, label: '2 Reihen', rects: [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]] },
  '2-big-small': { panels: 2, label: 'Groß + schmal', rects: [[0, 0, 1, 0.68], [0, 0.68, 1, 0.32]] },
  '3-rows': { panels: 3, label: '3 Reihen', rects: [[0, 0, 1, 1 / 3], [0, 1 / 3, 1, 1 / 3], [0, 2 / 3, 1, 1 / 3]] },
  '3-top-split': { panels: 3, label: 'Oben geteilt, unten groß', rects: [[0, 0, 0.5, 0.4], [0.5, 0, 0.5, 0.4], [0, 0.4, 1, 0.6]] },
  '3-tall-left': { panels: 3, label: 'Hohes Panel + 2', rects: [[0, 0, 0.55, 1], [0.55, 0, 0.45, 0.5], [0.55, 0.5, 0.45, 0.5]] },
  '4-grid': { panels: 4, label: '2×2 Raster', rects: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]] },
  '4-classic': { panels: 4, label: 'Klassisch (4-koma-artig gemischt)', rects: [[0, 0, 1, 0.28], [0, 0.28, 0.6, 0.36], [0.6, 0.28, 0.4, 0.36], [0, 0.64, 1, 0.36]] },
  '4-strips': { panels: 4, label: '4 Streifen (Yonkoma)', rects: [[0, 0, 1, 0.25], [0, 0.25, 1, 0.25], [0, 0.5, 1, 0.25], [0, 0.75, 1, 0.25]] },
  '5-dynamic': { panels: 5, label: 'Dynamisch 5', rects: [[0, 0, 0.62, 0.3], [0.62, 0, 0.38, 0.3], [0, 0.3, 1, 0.38], [0, 0.68, 0.45, 0.32], [0.45, 0.68, 0.55, 0.32]] },
  '5-rows': { panels: 5, label: '2 + 1 + 2', rects: [[0, 0, 0.5, 0.33], [0.5, 0, 0.5, 0.33], [0, 0.33, 1, 0.34], [0, 0.67, 0.5, 0.33], [0.5, 0.67, 0.5, 0.33]] },
  '6-grid': { panels: 6, label: '2×3 Raster', rects: [[0, 0, 0.5, 1 / 3], [0.5, 0, 0.5, 1 / 3], [0, 1 / 3, 0.5, 1 / 3], [0.5, 1 / 3, 0.5, 1 / 3], [0, 2 / 3, 0.5, 1 / 3], [0.5, 2 / 3, 0.5, 1 / 3]] },
  '6-mixed': { panels: 6, label: 'Gemischt 6', rects: [[0, 0, 0.35, 0.3], [0.35, 0, 0.65, 0.3], [0, 0.3, 0.6, 0.35], [0.6, 0.3, 0.4, 0.35], [0, 0.65, 0.5, 0.35], [0.5, 0.65, 0.5, 0.35]] },
};

export function layoutsFor(count) {
  return Object.entries(LAYOUTS).filter(([, l]) => l.panels === count).map(([id]) => id);
}

export function defaultLayout(count) {
  const c = Math.max(1, Math.min(6, count));
  return layoutsFor(c)[0];
}

// Absolute Panel-Rechtecke (px) für eine Seite.
export function panelRects(layoutId, direction = 'rtl') {
  const layout = LAYOUTS[layoutId];
  const { width, height, margin, gutter } = PAGE;
  const iw = width - 2 * margin;
  const ih = height - 2 * margin;
  return layout.rects.map(([x, y, w, h]) => {
    const fx = direction === 'rtl' ? 1 - x - w : x;
    const half = gutter / 2;
    const left = margin + fx * iw + (fx > 0.001 ? half : 0);
    const top = margin + y * ih + (y > 0.001 ? half : 0);
    const right = margin + (fx + w) * iw - (fx + w < 0.999 ? half : 0);
    const bottom = margin + (y + h) * ih - (y + h < 0.999 ? half : 0);
    return { x: left, y: top, w: right - left, h: bottom - top };
  });
}
