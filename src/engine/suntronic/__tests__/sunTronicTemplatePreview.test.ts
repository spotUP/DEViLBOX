/**
 * A standalone SunTronicSynth (empty config, no .src loaded) keys synth record 0 of the shipped
 * template tune, and an editor edit of that record (volume envelope) is heard in the next key.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SUNTRONIC_TEMPLATE_URL, sunTronicTemplateConfigFrom } from '../sunTronicTemplate';
import { renderSunSynthPreview } from '../SunTronicVoiceRenderer';
import { sunConfigToInstrument } from '@/lib/import/formats/SunTronicV13';
import type { SunTronicConfig } from '@typedefs/sunTronicInstrument';

function keyRms(cfg: SunTronicConfig): number {
  const pcm = renderSunSynthPreview(sunConfigToInstrument(cfg), { periodIndex: 36, seconds: 1, sampleRate: 22050 });
  let sum = 0;
  for (const s of pcm) sum += s * s;
  return Math.sqrt(sum / pcm.length);
}

describe('SunTronic standalone template', () => {
  it('a key plays the template record, and a volume-envelope edit changes it', () => {
    const cfg = sunTronicTemplateConfigFrom(new Uint8Array(readFileSync(resolve(process.cwd(), 'public', SUNTRONIC_TEMPLATE_URL.slice(1)))));
    expect(cfg.waveWordLen).toBeGreaterThan(0);
    const before = keyRms(cfg);
    const after = keyRms({ ...cfg, volEnv: cfg.volEnv.map((v) => v >> 2) });
    console.log(`[suntronic] rms template=${before.toFixed(4)} volEnv/4=${after.toFixed(4)}`);
    expect(before).toBeGreaterThan(0.001);
    expect(Math.abs(before - after)).toBeGreaterThan(before * 0.2);
  });
});
