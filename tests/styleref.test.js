import { describe, it, expect } from 'vitest';
import { buildPrompt, styleLine } from '../src/generate.js';

const project = (styleRef) => ({ style: 'shonen', colorMode: 'bw', characters: [], styleRef });

describe('Stil-Vorbild', () => {
  it('stellt die Stilbeschreibung an den Anfang jedes Bild-Prompts', () => {
    const p = project({ images: ['x'], description: 'thick brush ink, coarse screentones', enabled: true });
    expect(styleLine(p)).toBe('Art style: thick brush ink, coarse screentones. ');
    expect(buildPrompt(p, 'Aiko runs', [], 'wide').startsWith('Art style: thick brush ink')).toBe(true);
  });
  it('wirkt nicht, wenn abgeschaltet oder leer', () => {
    expect(styleLine(project({ description: 'x', enabled: false }))).toBe('');
    expect(styleLine(project({ description: '  ' }))).toBe('');
    expect(styleLine(project(undefined))).toBe('');
  });
});

describe('Stil-Vorbild ersetzt die Stil-Voreinstellung', () => {
  it('lässt die Shōnen-Beschreibung weg, wenn ein Vorbild aktiv ist', () => {
    const p = { style: 'shonen', colorMode: 'color', characters: [], styleRef: { description: 'modern anime key visual, clean lineart', avoid: 'watercolor', enabled: true } };
    const prompt = buildPrompt(p, 'Aiko runs', [], null);
    expect(prompt).not.toContain('speed lines');
    expect(prompt).toContain('full color');
    p.styleRef.enabled = false;
    expect(buildPrompt(p, 'Aiko runs', [], null)).toContain('speed lines');
  });
});

describe('parseStyleAnswer', () => {
  it('liest STYLE und AVOID', async () => {
    const { parseStyleAnswer } = await import('../src/plan.js');
    expect(parseStyleAnswer('STYLE: clean lineart, cel shading\nAVOID: watercolor, blurry')).toEqual({ description: 'clean lineart, cel shading', avoid: 'watercolor, blurry' });
    expect(parseStyleAnswer('thin pastel lines')).toEqual({ description: 'thin pastel lines', avoid: '' });
  });
});
