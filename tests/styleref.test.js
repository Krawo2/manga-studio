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
