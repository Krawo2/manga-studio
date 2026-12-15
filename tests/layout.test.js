import { describe, it, expect } from 'vitest';
import { LAYOUTS, PAGE, panelRects, defaultLayout, layoutsFor } from '../src/presets.js';
import { pageSvg, coverSvg } from '../src/compose.js';

const noImage = async () => null;

describe('Layouts', () => {
  it('jede Vorlage hat so viele Rechtecke wie Panels', () => {
    for (const [id, l] of Object.entries(LAYOUTS)) expect(l.rects.length, id).toBe(l.panels);
  });

  it('für 1–6 Panels gibt es immer ein Standardlayout', () => {
    for (let n = 1; n <= 6; n++) expect(LAYOUTS[defaultLayout(n)].panels).toBe(n);
    expect(layoutsFor(4).length).toBeGreaterThan(1);
  });

  it('Panels liegen innerhalb des Seitenrands und überlappen nicht', () => {
    for (const id of Object.keys(LAYOUTS)) {
      const rects = panelRects(id, 'ltr');
      for (const r of rects) {
        expect(r.x).toBeGreaterThanOrEqual(PAGE.margin - 0.01);
        expect(r.x + r.w).toBeLessThanOrEqual(PAGE.width - PAGE.margin + 0.01);
        expect(r.y + r.h).toBeLessThanOrEqual(PAGE.height - PAGE.margin + 0.01);
      }
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        const overlap = a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
        expect(overlap, `${id}: ${i}/${j}`).toBe(false);
      }
    }
  });

  it('Rechts-nach-links spiegelt die Anordnung', () => {
    const ltr = panelRects('4-grid', 'ltr');
    const rtl = panelRects('4-grid', 'rtl');
    expect(rtl[0].x).toBeCloseTo(ltr[1].x);
  });
});

describe('Seitensatz', () => {
  const project = { title: 'Test <&>', author: 'A', volume: 2, readingDirection: 'rtl', covers: { front: {} }, chapters: [] };

  it('setzt Sprechblasen und maskiert Sonderzeichen', async () => {
    const page = { id: 'p1', layout: '2-rows', panels: [
      { id: 'a', image: null, dialogue: [{ speaker: 'X', text: 'Hallo <Welt> & so', kind: 'speech' }] },
      { id: 'b', image: null, dialogue: [{ speaker: 'SFX', text: 'BUMM', kind: 'sfx' }] },
    ] };
    const svg = await pageSvg(project, page, noImage, 3);
    expect(svg).toContain('&lt;Welt&gt; &amp; so');
    expect(svg).toContain('BUMM');
    expect(svg).toContain('<ellipse');
    expect(svg).toMatch(/>3<\/text>/);
  });

  it('Cover enthält Titel und Bandnummer', async () => {
    const svg = await coverSvg(project, 'front', noImage);
    expect(svg).toContain('Test &lt;&amp;&gt;');
    expect(svg).toMatch(/>2<\/text>/);
  });
});
