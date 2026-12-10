import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const removeEffect = vi.fn();
const effects = new Map<number, unknown[]>();
vi.mock('../../engine/ChannelEffectsManager', () => ({
  getChannelEffectsManager: () => ({
    addEffect: (ch: number, fx: unknown) => { effects.set(ch, [...(effects.get(ch) ?? []), fx]); },
    removeEffect: (ch: number, i: number) => { removeEffect(ch, i); effects.get(ch)?.splice(i, 1); },
    getEffects: (ch: number) => effects.get(ch) ?? [],
  }),
}));

import { useMixerStore } from '../useMixerStore';
import type { EffectConfig } from '@typedefs/instrument';

/**
 * A master effect aimed at a Monotone track not taking it out of the mix.
 *
 * Reported 2026-12-10 on SWINGIN1.MON (3 tracks): the live test still heard the
 * targeted track. The mixer held four insert chains from an earlier song (the
 * retired channel-insert Auto FX), so every track already sat in an isolation
 * slot with delay + reverb / compressor + EQ; the aimed high-pass only took
 * track 1's share and the inherited chains kept the rest loud.
 */
const fx = (type: string): EffectConfig =>
  ({ id: type, category: 'tonejs', type, enabled: true, wet: 100, parameters: {} }) as unknown as EffectConfig;
const src = (p: string) => readFileSync(resolve(__dirname, '..', '..', p), 'utf8');

describe('channel inserts follow the song', () => {
  it('a song load clears the last song\'s insert chains, store and audio side', () => {
    const m = useMixerStore.getState();
    m.addChannelInsertEffect(0, fx('PingPongDelay'));
    m.addChannelInsertEffect(0, fx('MVerb'));
    m.addChannelInsertEffect(3, fx('TapeSaturation'));
    useMixerStore.getState().resetInsertEffects();
    expect(useMixerStore.getState().channels.slice(0, 4).map(c => c.insertEffects.length)).toEqual([0, 0, 0, 0]);
    expect(effects.get(0)).toEqual([]);
    expect(effects.get(3)).toEqual([]);
    expect(removeEffect).toHaveBeenCalledTimes(3);
  });

  it('applySong resets the inserts before a project restores its own', () => {
    const s = src('lib/song/applySong.ts');
    const reset = s.indexOf('resetInsertEffects()');
    expect(reset).toBeGreaterThan(-1);
    expect(reset).toBeLessThan(s.indexOf('await applyProjectExtras('));
  });
});
