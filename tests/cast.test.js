import { describe, it, expect } from 'vitest';
import { castList, resolveCast, renameInPanels } from '../src/cast.js';
import { parseUniverseAnswer } from '../src/plan.js';

const project = {
  characters: [
    { id: 'a', name: 'Aiko', appearance: 'black hair, red scarf', images: ['base.png'], variants: [
      { id: 'v1', label: 'Kind', appearance: 'small girl, black hair', images: [] },
      { id: 'v2', label: 'Erwachsen', appearance: '', images: ['adult.png'] },
    ] },
    { id: 'b', name: 'Sans', appearance: 'short skeleton, blue hoodie', images: [] },
  ],
  chapters: [{ pages: [{ panels: [{ characters: ['Aiko', 'Aiko (Kind)', 'Sans'] }] }] }],
};

describe('Besetzung mit Versionen', () => {
  it('listet Charaktere und Versionen', () => {
    expect(castList(project).map((e) => e.key)).toEqual(['Aiko', 'Aiko (Kind)', 'Aiko (Erwachsen)', 'Sans']);
  });

  it('Versionen ohne eigene Bilder nutzen die des Grundcharakters', () => {
    const [kid, adult] = resolveCast(project, ['aiko (kind)', 'Aiko (Erwachsen)']);
    expect(kid.images).toEqual(['base.png']);
    expect(adult.images).toEqual(['adult.png']);
    expect(adult.appearance).toContain('Erwachsen');
  });

  it('erkennt auch leicht abweichende Schreibweisen', () => {
    expect(resolveCast(project, ['Aiko – Kind'])[0].key).toBe('Aiko (Kind)');
    expect(resolveCast(project, ['Unbekannt'])).toHaveLength(0);
  });

  it('Umbenennen zieht Panel-Verweise mit', () => {
    const p = structuredClone(project);
    renameInPanels(p, 'Aiko', 'Akiko');
    expect(p.chapters[0].pages[0].panels[0].characters).toEqual(['Akiko', 'Akiko (Kind)', 'Sans']);
  });
});

describe('Universum-Antwort', () => {
  it('liest eine Chat-Antwort ein', () => {
    const u = parseUniverseAnswer('```json\n{"universe":"Undertale","confidence":"high","summary":"Sans und Papyrus kommen vor.","notes":"Snowdin...","characters":[{"name":"Sans","description":"Skelett","appearance":"short skeleton"},{"name":""}]}\n```');
    expect(u.universe).toBe('Undertale');
    expect(u.characters).toHaveLength(1);
  });
  it('originale Welt ohne Universum', () => {
    const u = parseUniverseAnswer('{"universe":"","summary":"Eigene Welt","notes":"x","characters":[]}');
    expect(u.confidence).toBe('none');
  });
});
