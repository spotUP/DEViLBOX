/**
 * "the db-303 stutters sometimes when i pull the knobs" (owner, 2026-12-16).
 * Every knob frame re-applied the whole TB-303 config: ~52 setParameter
 * messages into the audio thread per frame for one moved knob. Only changed
 * values may go out, and a setter that overwrites another's WASM state
 * (cutoff vs cutoffHz, measured on DB303.wasm) must let the other re-send.
 */
import { describe, it, expect } from 'vitest';
import { DB303Synth } from '../db303/DB303Synth';
import { DEFAULT_TB303 } from '@typedefs/instrument';
import type { TB303Config } from '@typedefs/instrument';

function makeSynth() {
  const sent: Array<{ paramId: string; value: number }> = [];
  const synth = Object.create(DB303Synth.prototype) as DB303Synth;
  Object.assign(synth, {
    workletNode: { port: { postMessage: (m: { type: string; paramId: string; value: number }) => { if (m.type === 'setParameter') sent.push(m); } } },
    _disposed: false, _pendingParams: [], _sentParams: new Map(),
  });
  return { synth, sent };
}

describe('DB303 knob sends only changed params', () => {
  it('one cutoff knob frame sends one message', () => {
    const { synth, sent } = makeSynth();
    const tb: TB303Config = structuredClone(DEFAULT_TB303);
    synth.applyConfig(tb);
    expect(sent.length).toBeGreaterThan(20);
    sent.length = 0;
    synth.applyConfig({ ...tb, filter: { ...tb.filter, cutoff: 0.31 } });
    expect(sent).toEqual([{ type: 'setParameter', paramId: 'cutoff', value: 0.31 }]);
    sent.length = 0;
    synth.applyConfig({ ...tb, filter: { ...tb.filter, cutoff: 0.31 } });
    expect(sent).toEqual([]);
  });

  it('re-sends cutoff after the Wide cutoff toggle overwrote it', () => {
    const { synth, sent } = makeSynth();
    const tb: TB303Config = structuredClone(DEFAULT_TB303);
    synth.applyConfig(tb);
    synth.applyConfig({ ...tb, devilFish: { ...tb.devilFish!, extendedCutoff: true } });
    sent.length = 0;
    synth.applyConfig(tb);
    expect(sent.map((m) => m.paramId)).toContain('cutoff');
  });

  it('a MIDI / automation move keeps the Wide range', () => {
    const { synth, sent } = makeSynth();
    const tb: TB303Config = structuredClone(DEFAULT_TB303);
    synth.applyConfig({ ...tb, devilFish: { ...tb.devilFish!, extendedCutoff: true, extendedEnvMod: true } });
    sent.length = 0;
    synth.set('cutoff', 1);
    synth.set('envMod', 1);
    expect(sent.map((m) => [m.paramId, Math.round(m.value)])).toEqual([['cutoffHz', 5000], ['envModPercent', 300]]);
    synth.applyConfig(tb);
    sent.length = 0;
    synth.set('cutoff', 0.9);
    synth.set('envMod', 0.9);
    expect(sent.map((m) => m.paramId)).toEqual(['cutoff', 'envMod']);
  });
});
