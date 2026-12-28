/**
 * Picker replayer types with a per-note format voice (InStereo1WasmSynth, JxsWasmSynth, DavidWhittakerWasmSynth)
 * play in an empty song (SILENT-VOICES-G2, 2026-12-08): InstrumentFactory builds the format's keyboard voice for
 * them, a key reaches the engine's noteOn, and an edit is on the next key's keyboard copy.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { InstrumentConfig } from '@/types/instrument';
import { InstrumentFactory } from '@/engine/InstrumentFactory';
import { getEditorMode } from '@/components/instruments/editors/UnifiedInstrumentEditor';
import { DEFAULT_INSTEREO1, DEFAULT_DAVID_WHITTAKER } from '@/types/instrument/defaults';
import { registerInstrumentStore } from '@/stores/storeAccess';

const posts: Array<{ engine: string; msg: unknown[] }> = [];
function fakeEngine(engine: string) {
  return {
    output: { connect: () => {}, disconnect: () => {} },
    ready: () => Promise.resolve(),
    previewLoad: (b: ArrayBuffer) => posts.push({ engine, msg: ['previewLoad', new Uint8Array(b)] }),
    setInstrumentParam: (...a: unknown[]) => posts.push({ engine, msg: ['param', ...a] }),
    // `own`: the values a David Whittaker instrument of no song sends with its key.
    noteOn: (instrument: number, _pitch?: number, _time?: number, own?: { volume: number }) =>
      posts.push({ engine, msg: ['noteOn', instrument, ...(typeof own === 'object' ? [own.volume] : [])] }),
    noteOff: () => posts.push({ engine, msg: ['noteOff'] }),
  };
}
vi.mock('@/engine/instereo1/InStereo1Engine', () => { const e = fakeEngine('is1'); return { InStereo1Engine: { getInstance: () => e } }; });
vi.mock('@/engine/jxs/JxsEngine', () => { const e = fakeEngine('jxs'); return { JxsEngine: { getInstance: () => e } }; });
vi.mock('@/engine/davidwhittaker/DavidWhittakerEngine', () => { const e = fakeEngine('dw'); return { DavidWhittakerEngine: { getInstance: () => e } }; });
const store = { instruments: [] as InstrumentConfig[] };
const formatState: Record<string, unknown> = {};
vi.mock('@/stores/useFormatStore', () => ({ useFormatStore: { getState: () => formatState } }));
vi.mock('@/stores/useInstrumentStore', () => ({ useInstrumentStore: { getState: () => store } }));
// The real store registers itself on load; synths read it through storeAccess, so the fake one must too.
// A held key follows edits through subscribe, which every zustand store has.
registerInstrumentStore({ getState: () => store, subscribe: () => () => {} });
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} }) }),
}));

type Voice = { triggerAttack(n: string): void; triggerRelease(): void; updateConfig?(c: unknown): void };
const msgs = (tag: string) => posts.filter((p) => p.engine === tag).map((p) => p.msg);
async function key(synth: Voice, tag: string): Promise<unknown[][]> {
  posts.length = 0;
  await vi.waitFor(() => { synth.triggerAttack('C3'); expect(msgs(tag).some((m) => m[0] === 'noteOn')).toBe(true); });
  synth.triggerRelease();
  return msgs(tag);
}
const lastLoad = (m: unknown[][]) => [...m].reverse().find((x) => x[0] === 'previewLoad')?.[1] as Uint8Array | undefined;
const make = (synthType: string, extra: object = {}) =>
  ({ id: 1, name: 'picker', type: 'synth', synthType, effects: [], volume: -6, pan: 0, ...extra }) as unknown as InstrumentConfig;

describe('picker replayer types play their format voice in an empty song', { timeout: 20000 }, () => {
  it('InStereo1WasmSynth: the InStereo! 1 editor opens, a key plays the exporter copy, an edit rebuilds it', async () => {
    const config = make('InStereo1WasmSynth');
    expect(getEditorMode(config)).toBe('instereo2');
    store.instruments = [config];
    const synth = InstrumentFactory.createInstrument(config) as unknown as Voice;
    expect((synth as unknown as { name: string }).name).toBe('InStereo1Synth');
    const first = await key(synth, 'is1');
    expect(first).toContainEqual(['noteOn', 1]);
    const before = lastLoad(first);
    expect(before?.length).toBeGreaterThan(0);

    // The editor replaces the inStereo1 block (invalidate rebuilds the voice): the next key plays the edit.
    const edited = make('InStereo1WasmSynth', { inStereo1: { ...DEFAULT_INSTEREO1, vibratoLevel: 7, volume: 11 } });
    store.instruments = [edited];
    const after = lastLoad(await key(InstrumentFactory.createInstrument(edited) as unknown as Voice, 'is1'));
    expect(after).toBeDefined();
    expect(Buffer.from(after!).equals(Buffer.from(before!))).toBe(false);
  });

  it('JxsWasmSynth: the JayTrax editor opens, a key plays instrument 1 of the format store module, an edited module is reloaded', async () => {
    const config = make('JxsWasmSynth');
    expect(getEditorMode(config)).toBe('jxs');
    formatState.jxsFileData = new Uint8Array([1, 2, 3]).buffer;
    const synth = InstrumentFactory.createInstrument(config) as unknown as Voice;
    const first = await key(synth, 'jxs');
    expect(first).toContainEqual(['noteOn', 1]);
    expect([...lastLoad(first)!]).toEqual([1, 2, 3]);

    // An instrument edit commits a new module to the format store (commitJxsModule): the next key loads it.
    formatState.jxsFileData = new Uint8Array([4, 5, 6]).buffer;
    expect([...lastLoad(await key(synth, 'jxs'))!]).toEqual([4, 5, 6]);
  });

  it('DavidWhittakerWasmSynth: the David Whittaker editor opens, a key plays sample 0 of the template, an edit is set on the next key', async () => {
    const config = make('DavidWhittakerWasmSynth', { davidWhittaker: { ...DEFAULT_DAVID_WHITTAKER, defaultVolume: 40 } });
    expect(getEditorMode(config)).toBe('davidwhittaker');
    const apb = readFileSync(resolve(__dirname, '../../../public/data/songs/david-whittaker/apb.dw'));
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(apb)));
    const synth = InstrumentFactory.createInstrument(config) as unknown as Voice;
    expect(await key(synth, 'dw')).toContainEqual(['noteOn', 0, 40]);

    synth.updateConfig!({ ...DEFAULT_DAVID_WHITTAKER, defaultVolume: 10 });
    expect(await key(synth, 'dw')).toContainEqual(['noteOn', 0, 10]);
    vi.unstubAllGlobals();
  });
});
