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

const posts: Array<{ engine: string; msg: unknown[] }> = [];
function fakeEngine(engine: string) {
  return {
    output: { connect: () => {}, disconnect: () => {} },
    ready: () => Promise.resolve(),
    previewLoad: () => {},
    setInstrumentParam: (...a: unknown[]) => posts.push({ engine, msg: ['song', ...a] }),
    previewSetInstrumentParam: (...a: unknown[]) => posts.push({ engine, msg: ['preview', ...a] }),
    noteOn: (instrument: number) => posts.push({ engine, msg: ['noteOn', instrument] }),
    noteOff: () => posts.push({ engine, msg: ['noteOff'] }),
  };
}
vi.mock('@/engine/deltamusic1/DeltaMusic1Engine', () => { const e = fakeEngine('dm1'); return { DeltaMusic1Engine: { getInstance: () => e } }; });
vi.mock('@/engine/deltamusic2/DeltaMusic2Engine', () => { const e = fakeEngine('dm2'); return { DeltaMusic2Engine: { getInstance: () => e } }; });
vi.mock('@/engine/digmug/DigMugEngine', () => { const e = fakeEngine('dmu'); return { DigMugEngine: { getInstance: () => e } }; });
vi.mock('@/engine/instereo2/InStereo2Engine', () => { const e = fakeEngine('is2'); return { InStereo2Engine: { getInstance: () => e } }; });
vi.mock('@/engine/sonic-arranger/SonicArrangerEngine', () => { const e = fakeEngine('sa'); return { SonicArrangerEngine: { getInstance: () => e } }; });
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} }) }),
}));

// Grid instrument 3 is replayer index 2 in every one of these engines' set_instrument_param().
const TYPES = [
  { synthType: 'DeltaMusic1WasmSynth', tag: 'dm1' },
  { synthType: 'DeltaMusic2WasmSynth', tag: 'dm2' },
  { synthType: 'DigMugWasmSynth', tag: 'dmu' },
  { synthType: 'InStereo2WasmSynth', tag: 'is2' },
  { synthType: 'SonicArrangerWasmSynth', tag: 'sa' },
] as const;

describe('preset-bank instruments play from the keyboard', { timeout: 20000 }, () => {
  it.each(TYPES)('$synthType: factory builds the format synth; the key writes the preset onto the keyboard copy, then plays', ({ synthType, tag }) => {
    const config = {
      id: 3, name: 'bank', type: 'synth', synthType,
      parameters: { volume: 40, vibratoDepth: 2, presetCategory: 'Lead' },
      effects: [], volume: -6, pan: 0,
    } as unknown as InstrumentConfig;
    const synth = InstrumentFactory.createInstrument(config) as unknown as { triggerAttack(n: string): void; triggerRelease(): void } | null;
    expect(synth).not.toBeNull();
    posts.length = 0;
    synth!.triggerAttack('C3');
    synth!.triggerRelease();
    const msgs = posts.filter((p) => p.engine === tag).map((p) => p.msg);
    expect(msgs).toHaveLength(4);
    expect(msgs[0]).toEqual(['preview', 2, 'volume', 40]);
    expect(msgs[1]).toEqual(['preview', 2, 'vibratoDepth', 2]);
    expect(msgs[2][0]).toBe('noteOn');
    expect(msgs[3]).toEqual(['noteOff']);
    expect(msgs.some((m) => m[0] === 'song')).toBe(false);
  });
});
