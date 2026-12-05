/**
 * Auto Dub's siren draws a new voice per fire from the persona's taste, so
 * consecutive fires differ and personas differ.
 */
import { describe, it, expect } from 'vitest';
import { pickSirenVoice, DEFAULT_SIREN_TASTE } from '../sirenVoice';
import { AUTO_DUB_PERSONAS as PERSONAS } from '../AutoDubPersonas';
import { DUB_SIREN_PRESETS } from '@/constants/synthPresets/dubSiren';

function seeded(seed: number): () => number {
  let x = seed >>> 0;
  return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; };
}
const key = (v: ReturnType<typeof pickSirenVoice>): string => JSON.stringify(v);

describe('siren voice per fire', () => {
  it('consecutive fires differ', () => {
    const rng = seeded(1);
    const a = pickSirenVoice(DEFAULT_SIREN_TASTE, false, rng);
    const b = pickSirenVoice(DEFAULT_SIREN_TASTE, false, rng);
    expect(key(a)).not.toBe(key(b));
  });

  it('different personas give different voices from the same dice', () => {
    const tubby = PERSONAS.tubby.siren!, perry = PERSONAS.perry.siren!;
    expect(key(pickSirenVoice(tubby, false, seeded(7)))).not.toBe(key(pickSirenVoice(perry, false, seeded(7))));
  });

  it('every persona preset exists, synth and SID', () => {
    const synthIds = new Set(DUB_SIREN_PRESETS.map((p) => p.id));
    const sidIds = new Set(DEFAULT_SIREN_TASTE.sid);
    expect(DEFAULT_SIREN_TASTE.synth.every((id) => synthIds.has(id))).toBe(true);
    for (const p of Object.values(PERSONAS)) {
      if (!p.siren) continue;
      for (const id of p.siren.synth) expect(synthIds.has(id), `${p.id} ${id}`).toBe(true);
      for (const id of p.siren.sid) expect(sidIds.has(id), `${p.id} ${id}`).toBe(true);
    }
  });
});
