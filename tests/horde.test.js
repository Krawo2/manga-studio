import { describe, it, expect } from 'vitest';
import { hordeSize, isAnimeModel, HORDE_FREE_AREA } from '../src/imageProviders.js';

describe('AI Horde', () => {
  it('rechnet Größen auf Vielfache von 64 um, passend zum Modell', () => {
    for (const model of ['', 'Anything Diffusion', 'Animagine XL']) {
      const s = hordeSize(1080, 760, model);
      expect(s.width % 64).toBe(0);
      expect(s.height % 64).toBe(0);
      expect(s.width).toBeGreaterThan(s.height);
    }
    const xl = hordeSize(724, 1024, 'AAM XL', { free: false });
    expect(xl.width * xl.height).toBeLessThanOrEqual(1024 * 1024);
    expect(xl.width * xl.height).toBeGreaterThan(800 * 800);
    const sd = hordeSize(724, 1024, 'Anything Diffusion', { free: false });
    expect(sd.width * sd.height).toBeLessThanOrEqual(640 * 640);
  });
  it('bleibt ohne Kudos in der kostenlosen Größe (max. 576×576 Fläche)', () => {
    for (const [w, h] of [[724, 1024], [1080, 760], [1200, 300], [300, 1700], [1000, 1000]]) {
      const s = hordeSize(w, h, 'AAM XL');
      expect(s.width * s.height).toBeLessThanOrEqual(HORDE_FREE_AREA);
      expect(s.width % 64 + s.height % 64).toBe(0);
    }
    expect(hordeSize(724, 1024, '')).toEqual({ width: 448, height: 640 });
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

describe('Modell-Feinschliff', () => {
  it('nimmt bei „Automatisch“ moderne Anime-XL-Modelle mit Qualitäts-Tags', async () => {
    const { hordeModelList, hordeTuning, HORDE_AUTO_MODELS } = await import('../src/imageProviders.js');
    expect(hordeModelList('')).toEqual(HORDE_AUTO_MODELS);
    expect(hordeModelList('*')).toEqual([]);
    expect(hordeModelList('', { free: true }).some((m) => /xl/i.test(m))).toBe(false);
    const t = hordeTuning(hordeModelList(''));
    expect(t.xl).toBe(true);
    expect(t.prefix).toContain('masterpiece');
    expect(t.upscaler).toBe('RealESRGAN_x4plus_anime_6B');
    expect(hordeTuning([]).prefix).toBe('');
    expect(hordeTuning(['Deliberate']).upscaler).toBe('RealESRGAN_x2plus');
  });
});
