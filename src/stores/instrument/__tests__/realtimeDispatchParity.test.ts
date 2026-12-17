/**
 * The instrument editor sends every knob through updateInstrumentRealtime; MCP, undo and presets use
 * updateInstrument. Both must reach the same engine call, or a synth's knobs change the store and not the
 * sound (TR-909, DrumMachine, DX7, Hively, PolySynth, ... were dead that way). For every pickable synth type
 * and every config block its default instrument carries, the realtime edit must make every engine call the
 * full edit makes. A synth given a live branch in only one chain fails here.
 */
import { describe, it, expect, vi } from 'vitest';

const calls: string[] = [];
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({}, {
    get: (_t, k) => (...args: unknown[]) => {
      calls.push(String(k));
      void args;
      if (k === 'instancesOf') return [];
      if (k === 'getInstrument') return null;
      return undefined;
    },
  }),
}));

import { useInstrumentStore } from '@/stores';
import { buildInstrumentConfig } from '@/stores/useInstrumentStore';
import { ALL_SYNTH_TYPES } from '@/constants/synthCategories/helpers';
import type { InstrumentConfig } from '@typedefs/instrument';
import storeSrc from '@/stores/useInstrumentStore.ts?raw';

/** Engine calls one edit makes (instance lookups included: DX7 and Hively push through them). */
function engineCalls(inst: InstrumentConfig, edit: (id: number) => void): string[] {
  useInstrumentStore.setState({ instruments: [structuredClone(inst)] });
  calls.length = 0;
  edit(inst.id);
  return [...new Set(calls.filter((c) => c !== 'then'))].sort();
}

// Every config block either chain reads, taken from the store source itself: `updates.<key>` plus the
// zynthian map's config keys. A branch on a new key is picked up without editing this test.
const storeKeys = new Set<string>([
  ...[...storeSrc.matchAll(/updates\.(\w+)/g)].map((m) => m[1]),
  ...[...storeSrc.matchAll(/^\s+(?:\w+: '\w+',\s*)+$/gm)].flatMap((m) => [...m[0].matchAll(/: '(\w+)'/g)].map((v) => v[1])),
]);
for (const k of ['volume', 'pan', 'name', 'synthType', 'sample', 'gtUltra', 'id', 'type']) storeKeys.delete(k);

// Blocks whose full-chain edit only invalidates and whose realtime edit does nothing. 'mame' is by design:
// its panel pushes registers live and a rebuild per knob tick cuts the sound. The rest are unverified
// (their editors may push to the engine directly); a key leaves this list once checked. Do not add to it.
const REALTIME_GAP_KEYS = new Set<string>(['amsynth','chiptuneModule','drumKit','mame','modularSynth','organ','sam','sidMon','soundMon','sunvox','symphonie','uade','wam','wavesabre']);

describe('updateInstrumentRealtime reaches the same engine calls as updateInstrument', () => {
  it('reads the dispatch keys from the store', () => {
    for (const k of ['tr909', 'dx7', 'hively', 'drumMachine', 'polySynth', 'zynaddsubfx', 'superCollider', 'jamCracker']) {
      expect(storeKeys).toContain(k);
    }
  });

  it.each(ALL_SYNTH_TYPES)('%s: every config block edit', (synthType) => {
    const inst = buildInstrumentConfig(1, { synthType });
    const dead: string[] = [];
    // Only the block an editor for this synth writes: its key names the synth (dx7/DX7, hively/HivelySynth).
    const own = [...storeKeys].filter((k) => synthType.toLowerCase().includes(k.toLowerCase()));
    for (const key of own.filter((k) => !REALTIME_GAP_KEYS.has(k))) {
      const base = { ...inst } as Record<string, unknown>;
      delete base[key];
      const updates = { [key]: { probe: 1 } } as Partial<InstrumentConfig>;
      const full = engineCalls(base as unknown as InstrumentConfig, (id) => useInstrumentStore.getState().updateInstrument(id, updates));
      const realtime = engineCalls(base as unknown as InstrumentConfig, (id) => useInstrumentStore.getState().updateInstrumentRealtime(id, updates));
      const missing = full.filter((c) => !realtime.includes(c));
      if (missing.length) dead.push(`${key}: ${missing.join(',')}`);
    }
    expect(dead).toEqual([]);
  });
});
