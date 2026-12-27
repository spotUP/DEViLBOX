/**
 * A preset-bank instrument (nostalgicPlayerPresets, `*WasmSynth` types) plays from the keyboard
 * (WHOLE-SONG-KEYBOARD-SILENT group B, 2026-11-29).
 *
 * InstrumentFactory builds the format's own keyboard synth for the bank type, and each key first
 * writes the bank's set_instrument_param() keys onto the engine's keyboard copy of the song
 * (previewSetInstrumentParam, never the song itself), then posts the note.
 */
import { describe, it, expect, vi } from 'vitest';
import type { InstrumentConfig } from '@/types/instrument';
import { InstrumentFactory } from '@/engine/InstrumentFactory';
import { registerInstrumentStore } from '@/stores/storeAccess';

const posts: Array<{ engine: string; msg: unknown[] }> = [];
function fakeEngine(engine: string) {
  return {
    output: { connect: () => {}, disconnect: () => {} },
    ready: () => Promise.resolve(),
    previewLoad: () => posts.push({ engine, msg: ['previewLoad'] }),
    setInstrumentParam: (...a: unknown[]) => posts.push({ engine, msg: ['song', ...a] }),
    // A fourth argument names one sounding key; left out it is undefined.
    previewSetInstrumentParam: (...a: unknown[]) => posts.push({ engine, msg: ['preview', ...(a[3] === undefined ? a.slice(0, 3) : a)] }),
    noteOn: (instrument: number) => posts.push({ engine, msg: ['noteOn', instrument] }),
    noteOff: () => posts.push({ engine, msg: ['noteOff'] }),
  };
}
vi.mock('@/engine/deltamusic1/DeltaMusic1Engine', () => { const e = fakeEngine('dm1'); return { DeltaMusic1Engine: { getInstance: () => e } }; });
vi.mock('@/engine/deltamusic2/DeltaMusic2Engine', () => { const e = fakeEngine('dm2'); return { DeltaMusic2Engine: { getInstance: () => e } }; });
vi.mock('@/engine/digmug/DigMugEngine', () => { const e = fakeEngine('dmu'); return { DigMugEngine: { getInstance: () => e } }; });
vi.mock('@/engine/instereo2/InStereo2Engine', () => { const e = fakeEngine('is2'); return { InStereo2Engine: { getInstance: () => e } }; });
vi.mock('@/engine/sonic-arranger/SonicArrangerEngine', () => { const e = fakeEngine('sa'); return { SonicArrangerEngine: { getInstance: () => e } }; });
// An empty song: no module of any format loaded; the store holds the picker instrument.
const store = { instruments: [] as InstrumentConfig[] };
vi.mock('@/stores/useFormatStore', () => ({ useFormatStore: { getState: () => ({}) } }));
vi.mock('@/stores/useInstrumentStore', () => ({ useInstrumentStore: { getState: () => store } }));
registerInstrumentStore({ getState: () => store, subscribe: () => () => {} }); // the real store registers itself when it loads
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} }) }),
}));

// The config copy's instrument is set_instrument_param() index 0; noteOn counts it 0- or 1-based per engine.
const TYPES = [
  { synthType: 'DeltaMusic1WasmSynth', tag: 'dm1', noteIndex: 0 },
  { synthType: 'DeltaMusic2WasmSynth', tag: 'dm2', noteIndex: 0 },
  { synthType: 'DigMugWasmSynth', tag: 'dmu', noteIndex: 1 },
  { synthType: 'InStereo2WasmSynth', tag: 'is2', noteIndex: 1 },
  { synthType: 'SonicArrangerWasmSynth', tag: 'sa', noteIndex: 1 },
] as const;

describe('preset-bank instruments play from the keyboard in an empty song', { timeout: 20000 }, () => {
  it.each(TYPES)('$synthType: the key loads the format exporter\'s one-instrument copy, writes the preset onto it, plays; an edit is heard on the next key', async ({ synthType, tag, noteIndex }) => {
    const config = {
      id: 3, name: 'bank', type: 'synth', synthType,
      parameters: { volume: 40, vibratoDepth: 2, presetCategory: 'Lead' },
      effects: [], volume: -6, pan: 0,
    } as unknown as InstrumentConfig;
    store.instruments = [config];
    const synth = InstrumentFactory.createInstrument(config) as unknown as { triggerAttack(n: string): void; triggerRelease(): void } | null;
    expect(synth).not.toBeNull();
    const msgs = () => posts.filter((p) => p.engine === tag).map((p) => p.msg);
    posts.length = 0;
    await vi.waitFor(() => { synth!.triggerAttack('C3'); expect(msgs().some((m) => m[0] === 'noteOn')).toBe(true); });
    synth!.triggerRelease();
    const first = msgs().filter((m) => m[0] !== 'noteOff');
    // The config copy holds the instrument as its first (index 0) instrument.
    expect(first.slice(-3)).toEqual([['preview', 0, 'volume', 40], ['preview', 0, 'vibratoDepth', 2], ['noteOn', noteIndex]]);
    expect(first.some((m) => m[0] === 'previewLoad')).toBe(true);
    expect(msgs().some((m) => m[0] === 'song')).toBe(false);

    // The editor replaces the instrument's parameters: the next key plays the edit.
    store.instruments = [{ ...config, parameters: { volume: 10, vibratoDepth: 2 } } as unknown as InstrumentConfig];
    posts.length = 0;
    await vi.waitFor(() => { synth!.triggerAttack('C3'); expect(msgs().some((m) => m[0] === 'noteOn')).toBe(true); });
    synth!.triggerRelease();
    expect(msgs()).toContainEqual(['preview', 0, 'volume', 10]);
    expect(msgs()).not.toContainEqual(['preview', 0, 'volume', 40]);
  });
});
