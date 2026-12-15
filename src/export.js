// Export des ganzen Bandes als PDF (Cover → Farbseite → Kapitel → Rückseite).
import { PAGE } from './presets.js';
import { pageSvg, coverSvg, chapterTitleSvg } from './compose.js';
import { hrefResolver, svgToPngBlob } from './render.js';

export function pageNumber(project, pageId) {
  let n = 0;
  for (const c of [...project.chapters].sort((a, b) => a.number - b.number)) {
    for (const pg of c.pages) { n++; if (pg.id === pageId) return n; }
  }
  return null;
}

export async function exportPdf(project, progress = () => {}) {
  const href = hrefResolver('embed');
  const builders = [];
  if (project.covers.front?.image) builders.push(() => coverSvg(project, 'front', href));
  if (project.covers.colorPage?.image) builders.push(() => coverSvg(project, 'colorPage', href));
  let n = 1;
  for (const ch of [...project.chapters].sort((a, b) => a.number - b.number)) {
    if (ch.titleImage?.image) builders.push(() => chapterTitleSvg(project, ch, href));
    for (const page of ch.pages || []) {
      const num = n++;
      builders.push(() => pageSvg(project, page, href, num));
    }
  }
  if (project.covers.back?.image) builders.push(() => coverSvg(project, 'back', href));
  if (!builders.length) throw new Error('Noch nichts zum Exportieren vorhanden.');

  const { PDFDocument } = await import('pdf-lib'); // erst bei Bedarf laden
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${project.title} – Band ${project.volume}`);
  if (project.author) pdf.setAuthor(project.author);
  // PDF-Seite im B5-Format (176 mm breit) in Punkten
  const w = 498.9;
  const h = (w * PAGE.height) / PAGE.width;
  for (let i = 0; i < builders.length; i++) {
    progress({ done: i, total: builders.length, message: `Seite ${i + 1} von ${builders.length}` });
    const png = await svgToPngBlob(await builders[i]());
    const img = await pdf.embedPng(await png.arrayBuffer());
    pdf.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
  }
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}
