import { describe, it, expect } from 'vitest';
import { parsePlanAnswer } from '../src/plan.js';

const plan = { pages: [{ panels: [{ description: 'A', shot: 'wide', characters: ['Aiko'], dialogue: [{ speaker: 'Aiko', text: 'Hallo „Welt“', kind: 'speech' }] }] }] };

describe('Chat-Antwort einlesen', () => {
  it('liest JSON aus einem Codeblock mit Text drumherum', () => {
    const pages = parsePlanAnswer(`Hier ist der Plan:\n\`\`\`json\n${JSON.stringify(plan, null, 2)}\n\`\`\`\nViel Spaß!`);
    expect(pages[0].panels[0].dialogue[0].text).toBe('Hallo „Welt“');
  });

  it('verzeiht Kommas am Ende und unbekannte Werte', () => {
    const txt = '{"pages":[{"panels":[{"description":"B","shot":"zoom","characters":[],"dialogue":[{"speaker":"X","text":"Hi","kind":"yell"},],},],},]}';
    const pages = parsePlanAnswer(txt);
    expect(pages[0].panels[0].shot).toBe('medium');
    expect(pages[0].panels[0].dialogue[0].kind).toBe('speech');
  });

  it('begrenzt auf 6 Panels und entfernt leere Seiten', () => {
    const many = { pages: [{ panels: Array.from({ length: 9 }, () => ({ description: 'x' })) }, { panels: [] }] };
    const pages = parsePlanAnswer(JSON.stringify(many));
    expect(pages).toHaveLength(1);
    expect(pages[0].panels).toHaveLength(6);
  });

  it('meldet abgeschnittene Antworten verständlich', () => {
    expect(() => parsePlanAnswer('```json\n{"pages":[{"panels":[{"description":"A"')).toThrow(/kein JSON|abgeschnitten/);
    expect(() => parsePlanAnswer('')).toThrow(/einfügen/);
  });
});
