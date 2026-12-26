/**
 * Render Pattern to Sample, slices, stems and audio import make a new sample instrument in an XM or IT
 * song that has instruments: it plays in the pattern at its pitch, is in the saved and reloaded file,
 * and no other instrument changes. The song's instrument number is not a sample number there (Lez Rok:
 * instrument 3 plays sample 18). Real files, the shipped soundlib and the shipped libopenmpt.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useInstrumentStore, useFormatStore } from '@/stores';
import { notify } from '@/stores/useNotificationStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { EMPTY_CELL } from '@typedefs/tracker';
import * as osl from '@lib/import/wasm/OpenMPTSoundlib';
import * as bridge from '../OpenMPTEditBridge';
import { sampleSlotLimit } from '../sampleSlots';

vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => new Proxy({}, { get: () => () => undefined }) }));

const ROOT = resolve(__dirname, '../../../..');
const file = (p: string): ArrayBuffer => new Uint8Array(readFileSync(resolve(ROOT, p))).buffer;
const LEZ_ROK = ['xm', 'public/data/songs/xm/Organic - Lez Rok.xm'] as const;
const FLO = ['xm', 'public/data/songs/xm/flo boarding - level 1.xm'] as const;
const ABSM = ['it', 'public/data/songs/it/absm chain mod.it'] as const;
const SONGS = [LEZ_ROK, FLO, ABSM];

const RATE = 22050, PERIOD = 100;
/** A square wave of RATE / PERIOD Hz as a mono WAV, one second unless told. */
function squareWav(frames = RATE): ArrayBuffer {
  const buf = new ArrayBuffer(44 + frames * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + frames * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++) v.setInt16(44 + i * 2, i % PERIOD < PERIOD / 2 ? 12000 : -12000, true);
  return buf;
}
const sample = () => ({ audioBuffer: squareWav(), url: '', baseNote: 'C4', detune: 0, loop: false, loopStart: 0, loopEnd: 0,
  reverse: false, playbackRate: 1, sampleRate: RATE });
const take = (name = 'take') => ({ id: 0, name, type: 'sample', synthType: 'Sampler', volume: 0, pan: 0, effects: [], sample: sample() }) as unknown as InstrumentConfig;

/** Name, sample number and sample data of every instrument the module has. */
async function snapshot(): Promise<Map<number, unknown>> {
  const { numInstruments } = await osl.getModuleInfo();
  const names = await osl.getInstrumentNames();
  const out = new Map<number, unknown>();
  for (let i = 1; i <= numInstruments; i++) {
    const slot = await osl.getInstrumentSample(i);
    const data = slot ? await osl.getSampleData(slot) : null;
    out.set(i, { name: names[i - 1], slot, info: data?.info, sum: data ? Buffer.from(data.data.buffer).toString('base64') : null });
  }
  return out;
}

async function open([format, path]: typeof SONGS[number]): Promise<Map<number, unknown>> {
  const data = file(path);
  expect(await osl.loadModule(data)).toBe(true);
  const names = await osl.getInstrumentNames();
  // The editor names an XM instrument after its first sample, and by its own name only where that is empty.
  if (format === 'xm') {
    const sampleNames = await osl.getSampleNames();
    for (let i = 0; i < names.length; i++) names[i] = sampleNames[await osl.getInstrumentSample(i + 1) - 1]?.trim() || names[i];
  }
  const instruments: InstrumentConfig[] = [];
  for (let i = 0; i < names.length; i++) {
    const held = await osl.instrumentHasAudio(i + 1);
    instruments.push({ id: i + 1, name: names[i], type: 'sample', synthType: 'Sampler', sample: held ? { url: '', loop: false } : undefined } as unknown as InstrumentConfig);
  }
  useFormatStore.setState({ libopenmptFileData: data, songFormat: format.toUpperCase() } as never);
  useInstrumentStore.setState({ instruments });
  bridge.markLoaded(format, data);
  await sampleSlotLimit();
  return snapshot();
}

const add = (inst = take()) => useInstrumentStore.getState().addInstrument(inst);
/** The bytes the song saves now, after the queued instrument writes. */
async function save(): Promise<ArrayBuffer> {
  await bridge.syncSamplerInstruments(useInstrumentStore.getState().instruments);
  await bridge.syncInstrumentNames(useInstrumentStore.getState().instruments);
  bridge.markDirty();
  const data = await bridge.serialize();
  expect(data).toBeTruthy();
  return data!;
}

/** The frequency libopenmpt plays in the first half second of a module. */
async function playedHz(data: ArrayBuffer): Promise<number> {
  // @ts-expect-error -- untyped Emscripten worklet build
  const factory = (await import('../../../../public/chiptune3/libopenmpt.worklet.js')).default as () => Promise<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const m = await factory();
  const ptr = m._malloc(data.byteLength);
  m.HEAPU8.set(new Uint8Array(data), ptr);
  const h = m._openmpt_module_create_from_memory2(ptr, data.byteLength, 0, 0, 0, 0, 0, 0, 0);
  const rate = 44100, frames = rate / 2, L = m._malloc(4 * frames), R = m._malloc(4 * frames);
  expect(m._openmpt_module_read_float_stereo(h, rate, frames, L, R)).toBe(frames);
  const l = new Float32Array(m.HEAPU8.buffer, L, frames), r = new Float32Array(m.HEAPU8.buffer, R, frames);
  let rises = 0;
  for (let i = 1; i < frames; i++) if (l[i] + r[i] > 0.001 && l[i - 1] + r[i - 1] <= 0.001) rises++;
  m._openmpt_module_destroy(h);
  return rises * 2;
}

/** Only `instrument` on C4 in the first pattern the song plays. */
async function onlyNote(instrument: number): Promise<void> {
  const pattern = await osl.getOrderPattern(0);
  const rows = await osl.getPatternNumRows(pattern), channels = await osl.getNumChannels();
  for (let r = 0; r < rows; r++) for (let c = 0; c < channels; c++) {
    await osl.setPatternCell(pattern, r, c, { note: 0, instrument: 0, volcmd: 0, vol: 0, command: 0, param: 0 });
  }
  const cell = { ...EMPTY_CELL, note: 49, instrument };
  await bridge.syncCellEdit(pattern, 0, 0, cell, cell);
}

beforeAll(() => {
  const wasmBinary = readFileSync(resolve(ROOT, 'public/openmpt/OpenMPTSoundlib.wasm'));
  (0, eval)(readFileSync(resolve(ROOT, 'public/openmpt/OpenMPTSoundlib.js'), 'utf8') + '\n;globalThis.__osl = createOpenMPTSoundlib;');
  const real = (globalThis as unknown as { __osl: (o: object) => Promise<unknown> }).__osl;
  (globalThis as unknown as Record<string, unknown>).createOpenMPTSoundlib = (o: object) => real({ ...o, wasmBinary });
});
beforeEach(() => {
  vi.spyOn(document.head, 'appendChild').mockImplementation((node: Node) => {
    queueMicrotask(() => (node as HTMLScriptElement).onload?.(new Event('load')));
    return node;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  bridge.reset();
  useFormatStore.setState({ libopenmptFileData: null, songFormat: null } as never);
});

describe('a new sample instrument in an XM/IT song with instruments', () => {
  it.each(SONGS)('%s %s: plays at its pitch, survives save and reload, others unchanged', async (format, path) => {
    const before = await open([format, path] as typeof SONGS[number]);
    const id = add()!;
    expect(id).toBeGreaterThan(0);
    const saved = await save();
    expect(await osl.loadModule(saved)).toBe(true);
    const after = await snapshot();
    for (const [i, inst] of before) if (i !== id) expect(after.get(i), `instrument ${i}`).toEqual(inst);
    const slot = await osl.getInstrumentSample(id);
    const { data, info } = (await osl.getSampleData(slot))!;
    expect(data.length).toBe(RATE);
    expect([data[0] > 0, data[PERIOD / 2] < 0]).toEqual([true, true]);
    expect(info.length).toBe(RATE);
    expect((await osl.getInstrumentNames())[id - 1]).toBe('take');

    await onlyNote(id);
    const hz = await playedHz((await osl.saveModule(format))!);
    expect(Math.abs(hz - RATE / PERIOD)).toBeLessThan(6);
  }, 120000);

  it('a rendered take, 10 dB down on the key to undo the Sampler offset, is in the song at its full level', async () => {
    await import('@engine/registry/builtin'); // the Sampler's normalization offset
    await open(LEZ_ROK);
    const id = add({ ...take(), volume: -10 })!;
    expect(await osl.loadModule(await save())).toBe(true);
    const { data } = (await osl.getSampleData(await osl.getInstrumentSample(id)))!;
    expect(Math.max(...data.slice(0, PERIOD)) / 12000).toBeCloseTo(1, 2);
  }, 60000);

  it('an empty instrument the IT already has takes the sample', async () => {
    const before = await open(ABSM);
    const id = add()!;
    expect(before.has(id)).toBe(true);
    expect((before.get(id) as { slot: number }).slot).toBe(0);
  }, 60000);

  it('several at once get samples of their own (slices), and a deleted one leaves the song as it was', async () => {
    const before = await open(LEZ_ROK);
    const ids = [add(take('a'))!, add(take('b'))!, add(take('c'))!];
    expect(ids).toEqual([17, 18, 19]);
    await save();
    expect(new Set(await Promise.all(ids.map((i) => osl.getInstrumentSample(i)))).size).toBe(3);
    useInstrumentStore.getState().deleteInstrument(18);
    await save();
    expect(await osl.instrumentHasAudio(18)).toBe(false);
    expect(await osl.instrumentHasAudio(19)).toBe(true);
    expect(add(take('d'))).toBe(18);
    await save();
    for (const id of [19, 18, 17]) useInstrumentStore.getState().deleteInstrument(id);
    await save();
    expect(await snapshot()).toEqual(before);
  }, 60000);

  it('a clone of an instrument with several samples plays on every key', async () => {
    await open(LEZ_ROK);
    const meta = { importedFrom: 'XM', xmBodyRead: true, sampleMap: Array(96).fill(5) };
    const id = add({ ...take(), metadata: meta } as unknown as InstrumentConfig)!;
    expect(await osl.loadModule(await save())).toBe(true);
    expect(await osl.getInstrumentSample(id)).toBeGreaterThan(0);
    expect(await osl.instrumentHasAudio(id)).toBe(true);
  }, 60000);

  it('a song with every instrument number used refuses with the numbers, and adds nothing', async () => {
    await open(LEZ_ROK);
    const instruments = [...useInstrumentStore.getState().instruments];
    for (let id = instruments.length + 1; id <= 128; id++) instruments.push({ ...take(`n${id}`), id, sample: { ...sample(), audioBuffer: squareWav(100) } } as InstrumentConfig);
    useInstrumentStore.setState({ instruments });
    expect(await osl.loadModule(await save())).toBe(true);
    expect(await osl.instrumentHasAudio(128)).toBe(true);
    expect(await osl.ensureInstrument(129)).toBe(0);
    const warn = vi.spyOn(notify, 'warning').mockImplementation(() => undefined as never);
    expect(add()).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/0 free of 128, 1 needed/));
    expect(useInstrumentStore.getState().instruments).toHaveLength(128);
  }, 120000);
});

it('a sample replaced in an XM instrument is written to that instrument, not to the sample with its number', async () => {
  const before = await open(LEZ_ROK);
  expect(await osl.getInstrumentSample(3)).toBe(18);
  await bridge.syncSampleEdit(3, sample() as never, { data: true, loop: false } as never);
  await save();
  expect((await osl.getSampleData(18))!.data.length).toBe(RATE);
  const after = await snapshot();
  for (const [i, inst] of before) if (i !== 3) expect(after.get(i), `instrument ${i}`).toEqual(inst);
}, 60000);
