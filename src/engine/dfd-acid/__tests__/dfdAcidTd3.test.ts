import { describe, it, expect } from 'vitest';
import { DfdAcidSynth, DFD_ACID_ACCENT_VELOCITY } from '../DfdAcidSynth';
import { isTd3LegatoSynth } from '@engine/td3Step';

/** A DfdAcidSynth with a fake worklet port: no AudioContext in node. */
function withPort(): { synth: DfdAcidSynth; sent: Array<Record<string, unknown>> } {
  const sent: Array<Record<string, unknown>> = [];
  const synth = Object.create(DfdAcidSynth.prototype) as DfdAcidSynth;
  Object.assign(synth, { isInitialized: true, pendingNotes: [], _worklet: { port: { postMessage: (m: Record<string, unknown>) => sent.push(m) } } });
  return { synth, sent };
}

describe('DFD Acid TD-3 step commands', () => {
  it('a plain step gates the old note off first, so Engine::liveNote retriggers instead of sliding', () => {
    const { synth, sent } = withPort();
    synth.triggerAttack('C3', 1, 1);
    expect(sent).toEqual([{ type: 'noteOff', note: -1, time: 1 }, { type: 'noteOn', note: 48, velocity: DFD_ACID_ACCENT_VELOCITY - 1, time: 1, hammer: false }]);
  });

  it('slide and hammer stay legato (no gate-off), only hammer asks for no glide, accent crosses the engine threshold', () => {
    const { synth, sent } = withPort();
    synth.triggerAttack('C3', 1, 0.5, true, true);
    synth.triggerAttack('D3', 2, 0.5, false, false, true);
    expect(sent).toEqual([{ type: 'noteOn', note: 48, velocity: 127, time: 1, hammer: false }, { type: 'noteOn', note: 50, velocity: 63, time: 2, hammer: true }]);
  });

  it('every 303 synth type slides on overlapping keys', () => {
    for (const t of ['TB303', 'Buzz3o3', 'Buzz3o3DF', 'ReRebirth303', 'Bass303', 'DfdAcid', 'MiniTone303', 'Atek303']) expect(isTd3LegatoSynth(t)).toBe(true);
    expect(isTd3LegatoSynth('MonoSynth')).toBe(false);
  });
});
