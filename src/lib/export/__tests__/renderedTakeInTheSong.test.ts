/**
 * Owner test 2026-12-26, "render sample has correct octave but plays louder": the sample Render Pattern to Sample makes
 * sounds as loud in the pattern as the rows it was made from. Real songs, the shipped soundlib and the shipped
 * libopenmpt: the rows are played, stored by storeTake, a note of the instrument is typed alone, and that is played.
 * One full-scale sample of a module can be quieter than a full mix; the instrument's isolation slot adds the rest
 * (songVolumeGain), which is multiplied in here.
 */
import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { EMPTY_CELL } from '@typedefs/tracker';
import type { TakeDestination } from '../renderRowsToSample';

installRealWebAudio();
const player = vi.hoisted(() => ({ hotReload: vi.fn(), updateBuffer: vi.fn(), applyEdits: vi.fn() }));
vi.mock('@engine/libopenmpt/LibopenmptEngine', () => ({ LibopenmptEngine: { hasInstance: () => true, getInstance: () => player } }));
const engine = vi.hoisted(() => ({ amigaPeriodSong: true }));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy(engine, { get: (t, k) => (k === 'amigaPeriodSong' ? t.amigaPeriodSong : () => undefined) }),
}));

const ROOT = resolve(__dirname, '../../../..');
const SR = 48000;
const MOD = 'public/data/songs/mod/break the box.mod', MOD_EMPTY_SLOTS = 'public/data/songs/mod/world class dub.mod';
const XM = 'public/data/songs/xm/Organic - Lez Rok.xm', XM_FLO = 'public/data/songs/xm/flo boarding - level 1.xm';

type Stereo = [Float32Array, Float32Array];
interface Player { HEAPU8: Uint8Array; [fn: `_${string}`]: (...a: number[]) => number }
let mpt: Player;
let osl: typeof import('@lib/import/wasm/OpenMPTSoundlib');
let bridge: typeof import('@/engine/libopenmpt/OpenMPTEditBridge');
let mod: typeof import('../renderRowsToSample');
let useInstrumentStore: typeof import('@/stores')['useInstrumentStore'];
let useFormatStore: typeof import('@/stores')['useFormatStore'];
let songVolumeGain: typeof import('@/engine/instrumentSongVolume')['songVolumeGain'];

beforeAll(async () => {
  const wasmBinary = readFileSync(resolve(ROOT, 'public/openmpt/OpenMPTSoundlib.wasm'));
  (0, eval)(readFileSync(resolve(ROOT, 'public/openmpt/OpenMPTSoundlib.js'), 'utf8') + '\n;globalThis.__osl = createOpenMPTSoundlib;');
  const real = (globalThis as unknown as { __osl: (o: object) => Promise<unknown> }).__osl;
  (globalThis as unknown as Record<string, unknown>).createOpenMPTSoundlib = (o: object) => real({ ...o, wasmBinary });
  osl = await import('@lib/import/wasm/OpenMPTSoundlib');
  bridge = await import('@/engine/libopenmpt/OpenMPTEditBridge');
  mod = await import('../renderRowsToSample');
  ({ useInstrumentStore, useFormatStore } = await import('@/stores'));
  ({ songVolumeGain } = await import('@/engine/instrumentSongVolume'));
  await import('@engine/registry/builtin');
  // @ts-expect-error -- untyped Emscripten worklet build
  mpt = await ((await import('../../../../public/chiptune3/libopenmpt.worklet.js')).default as () => Promise<Player>)();
}, 300000);
beforeEach(() => {
  vi.spyOn(document.head, 'appendChild').mockImplementation((node: Node) => {
    queueMicrotask(() => (node as HTMLScriptElement).onload?.(new Event('load')));
    return node;
  });
});
afterEach(() => { vi.restoreAllMocks(); bridge.reset(); useFormatStore.setState({ libopenmptFileData: null, songFormat: null } as never); });

function played(data: ArrayBuffer, seconds: number): Stereo {
  const ptr = mpt._malloc(data.byteLength);
  mpt.HEAPU8.set(new Uint8Array(data), ptr);
  const song = mpt._openmpt_module_create_from_memory2(ptr, data.byteLength, 0, 0, 0, 0, 0, 0, 0);
  const frames = SR * seconds, l = mpt._malloc(4 * frames), r = mpt._malloc(4 * frames);
  mpt._openmpt_module_read_float_stereo(song, SR, frames, l, r);
  const out: Stereo = [new Float32Array(mpt.HEAPU8.buffer, l, frames).slice(), new Float32Array(mpt.HEAPU8.buffer, r, frames).slice()];
  mpt._openmpt_module_destroy(song);
  for (const p of [l, r, ptr]) mpt._free(p);
  return out;
}
/** The frame after the last one that is heard. */
function soundingEnd(x: Float32Array): number {
  let end = x.length;
  while (end > 0 && Math.abs(x[end - 1]) <= 1e-4) end--;
  return end;
}
/** Level (dB) of the sounding part of both sides together, whatever speed it plays at. A module sample is mono: so is this. */
function level([l, r]: Stereo): number {
  const mono = l.map((v, i) => (v + r[i]) / 2);
  const part = mono.subarray(mono.findIndex((v) => Math.abs(v) > 1e-4), soundingEnd(mono));
  return 10 * Math.log10(part.reduce((sum, v) => sum + v * v, 0) / part.length);
}

async function open(path: string): Promise<void> {
  const file = new Uint8Array(readFileSync(resolve(ROOT, path)));
  const { parseWithOpenMPT } = await import('@lib/import/wasm/OpenMPTConverter');
  const song = await parseWithOpenMPT(file.buffer, path.split('/').pop()!);
  engine.amigaPeriodSong = path.endsWith('.mod');
  useFormatStore.setState({ libopenmptFileData: song.libopenmptFileData ?? file.buffer, songFormat: song.format } as never);
  useInstrumentStore.setState({ instruments: song.instruments });
  await bridge.moduleScanned();
}
/** Empties every cell but those of the kept channels. */
async function keepChannels(keep: (channel: number) => boolean): Promise<void> {
  const channels = await osl.getNumChannels();
  for (let p = await osl.getNumPatterns() - 1; p >= 0; p--) for (let r = await osl.getPatternNumRows(p) - 1; r >= 0; r--) for (let c = 0; c < channels; c++) {
    if (!keep(c)) await osl.setPatternCell(p, r, c, { note: 0, instrument: 0, volcmd: 0, vol: 0, command: 0, param: 0 });
  }
}
const inst = (id: number) => useInstrumentStore.getState().instruments.find((i) => i.id === id)!;
/** The sound of one note of the instrument, alone in the song, as the player gets the module. */
async function note(id: number, channel = 0, gridNote = 49): Promise<Stereo> {
  await bridge.syncSamplerInstruments(useInstrumentStore.getState().instruments);
  await keepChannels(() => false);
  const cell = { ...EMPTY_CELL, note: gridNote, instrument: id };
  await bridge.syncCellEdit(await osl.getOrderPattern(0), channel, 0, cell, cell);
  const [l, r] = played((await bridge.serialize())!, 7);
  const slot = songVolumeGain(inst(id));
  return [l.map((v) => v * slot), r.map((v) => v * slot)];
}
async function take(path: string, channels: 'one' | 'all', seconds = 1.5): Promise<{ sound: Stereo; buffer: AudioBuffer }> {
  await open(path);
  const only = path === XM ? 1 : path === MOD_EMPTY_SLOTS ? 2 : 0;
  const file = useFormatStore.getState().libopenmptFileData!;
  let sound = played(file, seconds);
  if (channels === 'one') {
    await keepChannels((c) => c === only);
    sound = played((await osl.saveModule(path.endsWith('.mod') ? 'mod' : 'xm'))!, seconds);
  }
  const buffer = new AudioBuffer({ numberOfChannels: 2, length: sound[0].length, sampleRate: SR });
  sound.forEach((side, c) => buffer.getChannelData(c).set(side));
  return { sound, buffer };
}

describe('a rendered take in the pattern', () => {
  it.each([
    [MOD, 'one', 'new'], [MOD, 'all', 'new'], [MOD_EMPTY_SLOTS, 'all', 'new'], [XM, 'one', 'new'], [XM, 'all', 'new'], [XM_FLO, 'all', 'new'],
    [MOD, 'one', 'replace'], [MOD, 'all', 'replace'], [XM, 'all', 'replace'], [XM_FLO, 'all', 'replace'],
  ] as const)('%s, %s channel(s), %s instrument: as loud as the rows', async (path, channels, destination) => {
    const { sound, buffer } = await take(path, channels);
    expect(level(sound)).toBeGreaterThan(-60);
    const current = useInstrumentStore.getState().instruments.find((i) => i.sample?.audioBuffer?.byteLength && !i.metadata?.originalEnvelope?.enabled)!;
    useInstrumentStore.setState({ currentInstrumentId: current.id });
    const { id } = (await mod.storeTake(buffer, destination as TakeDestination, { name: 'take' }))!;
    await new Promise((r) => setTimeout(r, 50)); // the edit reaches the bridge through dynamic imports
    // The note that plays the sample at its own speed: the sample's base note, C-2 for one of a MOD.
    const got = await note(id, 0, destination === 'replace' && path === MOD ? 25 : 49);
    expect(Math.abs(level(got) - level(sound))).toBeLessThan(0.5);
    expect(soundingEnd(got[0]) / sound[0].length).toBeCloseTo(1, 1);
  }, 120000);

  it('a MOD keeps its channel panning when the take is played from it', async () => {
    const { buffer } = await take(MOD, 'one');
    const { id } = (await mod.storeTake(buffer, 'new', { name: 'take' }))!;
    const side = async (channel: number): Promise<number> => {
      const [l, r] = await note(id, channel);
      return level([l, l]) - level([r, r]);
    };
    expect(await side(0)).toBeGreaterThan(6);
    expect(await side(1)).toBeLessThan(-6);
  }, 120000);
});
