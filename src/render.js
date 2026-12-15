// Browser-Rendering: SVG → PNG (über <canvas>) und Bild-Blobs → URLs.
import { PAGE } from './presets.js';
import { getImage } from './store.js';

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

// Cache für Vorschau-URLs (Object-URLs), damit Bilder nicht ständig neu geladen werden.
const objectUrls = new Map();

// mode 'preview' → schnelle Object-URLs für die Inline-Vorschau,
// mode 'embed'   → data-URIs (nötig, wenn das SVG als Bild auf ein Canvas gezeichnet wird).
export function hrefResolver(mode) {
  return async (name) => {
    if (!name) return null;
    if (mode === 'preview' && objectUrls.has(name)) return objectUrls.get(name);
    const blob = await getImage(name);
    if (!blob) return null;
    if (mode === 'preview') {
      const url = URL.createObjectURL(blob);
      objectUrls.set(name, url);
      return url;
    }
    return blobToDataUrl(blob);
  };
}

export async function svgToPngBlob(svg, width = PAGE.width, height = PAGE.height) {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(img, 0, 0, width, height);
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Verkleinert hochgeladene Fotos (spart Speicher und API-Kosten).
export async function downscale(file, maxSide = 1280) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * s);
  canvas.height = Math.round(bmp.height * s);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
}

export async function blobToBase64(blob) {
  const url = await blobToDataUrl(blob);
  return url.slice(url.indexOf(',') + 1);
}

export function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
