import { describe, it, expect } from 'vitest';
import { comfyWorkflow, comfySize, comfyFamily, comfyErrorText, comfyBlockedReason, startBat, setupBat } from '../src/comfy.js';
import { comfyLoras } from '../src/generate.js';

describe('ComfyUI', () => {
  it('baut den Workflow mit LoRA-Kette und IP-Adapter', () => {
    const wf = comfyWorkflow({ ckpt: 'a.safetensors', prompt: 'p', negative: 'n', width: 832, height: 1216, seed: 1, steps: 28, cfg: 5.5, sampler: 'euler_ancestral', scheduler: 'normal',
      loras: [{ name: 'style.safetensors', strength: 0.7 }, { name: 'draco.safetensors', strength: 1 }], style: { image: 'x.png', weight: 0.8, weightType: 'style transfer precise' } });
    expect(wf[10].inputs.model).toEqual(['1', 0]);
    expect(wf[11].inputs.model).toEqual(['10', 0]);
    expect(wf[11].inputs.lora_name).toBe('draco.safetensors');
    expect(wf[30].inputs.model).toEqual(['11', 0]);
    expect(wf[32].inputs.weight_type).toBe('style transfer precise');
    expect(wf[5].inputs.model).toEqual(['32', 0]);
    expect(wf[2].inputs.clip).toEqual(['11', 1]);
    expect(wf[6].inputs.vae).toEqual(['1', 2]);
  });
  it('ohne LoRA und Stil direkt vom Checkpoint', () => {
    const wf = comfyWorkflow({ ckpt: 'a', prompt: 'p', width: 512, height: 512, seed: 1, steps: 20, cfg: 7, sampler: 'euler', scheduler: 'normal' });
    expect(wf[5].inputs.model).toEqual(['1', 0]);
    expect(wf[30]).toBeUndefined();
  });
  it('Größe ~1 MP, Vielfache von 64, Seitenverhältnis bleibt', () => {
    const s = comfySize(724, 1024, 1024);
    expect(s.width % 64).toBe(0);
    expect(s.height % 64).toBe(0);
    expect(Math.abs(s.width * s.height - 1024 * 1024) / (1024 * 1024)).toBeLessThan(0.1);
    expect(s.height).toBeGreaterThan(s.width);
  });
  it('erkennt Modellfamilien', () => {
    expect(comfyFamily('ponyDiffusionV6XL.safetensors')).toBe('pony');
    expect(comfyFamily('waiIllustriousSDXL_v140.safetensors')).toBe('illustrious');
    expect(comfyFamily('noobaiXLNAIXL_vPred10.safetensors')).toBe('illustrious');
    expect(comfyFamily('anything-v5.safetensors')).toBe('sd15');
    expect(comfyFamily('x.safetensors', 'pony')).toBe('pony');
  });
  it('übersetzt Fehler', () => {
    expect(comfyErrorText({ error: { message: 'Prompt outputs failed validation' }, node_errors: { 30: { class_type: 'IPAdapterUnifiedLoader', errors: [{ message: 'x', details: 'ClipVision model not found.' }] } } })).toMatch(/IP-Adapter/);
    expect(comfyErrorText({ node_errors: { 1: { class_type: 'CheckpointLoaderSimple', errors: [{ details: 'ckpt_name: a not in list' }] } } })).toMatch(/Checkpoint/);
  });
  it('https-Seite: nur localhost per http erlaubt', () => {
    expect(comfyBlockedReason('http://127.0.0.1:8188', 'https:')).toBe('');
    expect(comfyBlockedReason('http://localhost:8000', 'https:')).toBe('');
    expect(comfyBlockedReason('http://192.168.0.5:8188', 'https:')).toMatch(/blockiert/);
    expect(comfyBlockedReason('https://pc.tailnet.ts.net', 'https:')).toBe('');
  });
  it('Startdateien enthalten CORS-Option und Downloads', () => {
    expect(startBat('https://krawo2.github.io')).toMatch(/--enable-cors-header https:\/\/krawo2\.github\.io/);
    expect(setupBat()).toMatch(/ip-adapter-plus_sdxl_vit-h\.safetensors/);
    expect(setupBat()).toMatch(/CLIP-ViT-H-14-laion2B-s32B-b79K\.safetensors/);
  });
  it('LoRAs: Stil + Figuren im Bild, Triggerwörter', () => {
    const draco = { id: 'd', name: 'Draco', lora: { name: 'draco.safetensors', trigger: 'draco_oc', strength: 1 } };
    const mia = { id: 'm', name: 'Mia' };
    const project = { comfyLoras: [{ name: 'style.safetensors', strength: 0.6, trigger: 'xyz style' }] };
    const r = comfyLoras(project, [{ character: draco }, { character: mia }, { character: draco }]);
    expect(r.loras.map((l) => l.name)).toEqual(['style.safetensors', 'draco.safetensors']);
    expect(r.triggers).toEqual(['xyz style', 'draco_oc']);
  });
});
