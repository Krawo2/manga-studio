import { describe, it, expect } from 'vitest';
import { hordeSize, isAnimeModel } from '../src/imageProviders.js';

describe('AI Horde', () => {
  it('rechnet Größen auf Vielfache von 64 um, passend zum Modell', () => {
    for (const model of ['', 'Anything Diffusion', 'Animagine XL']) {
      const s = hordeSize(1080, 760, model);
      expect(s.width % 64).toBe(0);
      expect(s.height % 64).toBe(0);
      expect(s.width).toBeGreaterThan(s.height);
    }
    const xl = hordeSize(724, 1024, 'AAM XL');
    expect(xl.width * xl.height).toBeLessThanOrEqual(1024 * 1024);
    expect(xl.width * xl.height).toBeGreaterThan(800 * 800);
    const sd = hordeSize(724, 1024, 'Anything Diffusion');
    expect(sd.width * sd.height).toBeLessThanOrEqual(640 * 640);
  });
  it('erkennt Anime-Modelle', () => {
    expect(isAnimeModel('Anything Diffusion')).toBe(true);
    expect(isAnimeModel('Animagine XL')).toBe(true);
    expect(isAnimeModel('Deliberate')).toBe(false);
  });
});

describe('Modellfilter', () => {
  it('blendet Erwachsenen-Modelle aus', async () => {
    const { isAdultModel } = await import('../src/imageProviders.js');
    expect(isAdultModel('WAI-NSFW-illustrious-SDXL')).toBe(true);
    expect(isAdultModel('NTR MIX IL-Noob XL')).toBe(true);
    expect(isAnimeModel('WAI-NSFW-illustrious-SDXL')).toBe(false);
    expect(isAnimeModel('Hassaku XL')).toBe(true);
    expect(isAdultModel('Animagine XL')).toBe(false);
  });
});
