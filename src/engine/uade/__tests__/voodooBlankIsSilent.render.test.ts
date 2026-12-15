/**
 * The Voodoo Supreme New Song blank must be silent on UADE, the app's default .vss engine.
 * A blank built from notes on the zero period (0x7F) played at RMS 0.18: the instruments' period
 * tables move the period off zero. Rests are note cuts (0xFF), the replayer's only true rest.
 * Rendered through the shipped UADE WASM via the shared render core.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { renderFileToSamples } from '../../../../tools/uade-audit/uadeRenderCore';

const ROOT = process.cwd();

async function rms(path: string): Promise<number> {
  const r = await renderFileToSamples(new Uint8Array(readFileSync(join(ROOT, path))), 'song.vss', {
    sampleRate: 44100,
    seconds: 20,
  });
  let sum = 0;
  for (let i = 0; i < r.samples.length; i++) sum += r.samples[i] * r.samples[i];
  return Math.sqrt(sum / Math.max(1, r.samples.length));
}

describe('Voodoo Supreme blank template on UADE', () => {
  it('plays the source module audibly', async () => {
    expect(await rms('public/templates/voodoo.vss')).toBeGreaterThan(0.01);
  }, 120_000);

  it('plays the blank silently', async () => {
    expect(await rms('public/templates/voodoo-blank.vss')).toBeLessThan(1e-4);
  }, 120_000);
});
