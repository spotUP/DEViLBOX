/**
 * AdLib instruments of the modules libopenmpt loads (FM Tracker, Composer 667, Composer 670) were imported as empty
 * Samplers of 4 silent frames: the song played, its keys did not. They are OPL3 instruments with the file's registers.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
vi.mock('@/utils/audio-context', async () => {
  const actual = await vi.importActual<typeof import('@/utils/audio-context')>('@/utils/audio-context');
  const rig = await import('@/engine/opl3/__tests__/opl3SynthRig');
  return { ...actual, getDevilboxAudioContext: () => rig.makeFakeContext() };
});
import { readFileSync } from 'node:fs';
import { installOpl3Globals, peakDb, render, settle, SAMPLE_RATE } from '@/engine/opl3/__tests__/opl3SynthRig';
import { OPL3Synth } from '@/engine/opl3/OPL3Synth';
import { shimOpenMptScriptTag } from '@/lib/export/__tests__/openMptShim';
import { encodeOPLRegisters } from '@/lib/import/formats/oplRegisters';
import { parseCDFM67File } from '@/lib/import/formats/CDFM67Parser';
import { exportCDFM67 } from '@/lib/export/CDFM67Exporter';
import type { InstrumentConfig } from '@/types/instrument';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const FMT = 'public/data/songs/fm-tracker/fm dance.fmt';
const C67 = 'public/data/songs/composer-670-cdfm/amnesia_credits.c67';
const read = (path: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(path));
const soundlib = async (bytes: Uint8Array<ArrayBuffer>, name: string): Promise<TrackerSong> =>
  (await import('@/lib/import/wasm/OpenMPTConverter')).parseWithOpenMPT(bytes.slice().buffer, name);
const registers = (inst: InstrumentConfig): number[] => [...encodeOPLRegisters(inst.opl3!)];

/** The loaders' own byte order for Composer 667 / 670 patches (Load_667.cpp, Load_c67.cpp), feedback without the unused bits. */
const composerPatch = (fm: Uint8Array): number[] => [fm[1], fm[6], fm[2], fm[7], fm[3], fm[8], fm[4], fm[9], fm[5], fm[10], fm[0]];

/** Play a key on the instrument through the real synth, worklet and chip. */
async function key(inst: InstrumentConfig, midi: number, seconds: number): Promise<Float32Array> {
  const synth = new OPL3Synth(inst.opl3);
  await synth.ensureInitialized();
  synth.applyPatch(inst.opl3 as Record<string, number>); // as ToneEngine does before each note
  synth.triggerAttack(midi, undefined, 1);
  await settle();
  const out = render(seconds);
  synth.dispose();
  return out;
}

/** Frequency of a steady sine from its rising zero crossings. */
function frequency(x: Float32Array, rate: number): number {
  const at: number[] = [];
  for (let i = Math.floor(x.length / 4) + 1; i < x.length; i++) {
    if (x[i - 1] < 0 && x[i] >= 0) at.push(i - 1 + x[i - 1] / (x[i - 1] - x[i]));
  }
  return ((at.length - 1) * rate) / (at[at.length - 1] - at[0]);
}

interface Mpt {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number;
  _openmpt_module_create_from_memory2(...a: number[]): number;
  _openmpt_module_read_float_mono(h: number, rate: number, n: number, out: number): number;
}

/** The song as libopenmpt plays it. */
async function player(bytes: Uint8Array, seconds: number): Promise<Float32Array> {
  // @ts-expect-error -- untyped Emscripten worklet build
  const m = await ((await import('../../../../public/chiptune3/libopenmpt.worklet.js')).default as () => Promise<Mpt>)();
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  const h = m._openmpt_module_create_from_memory2(ptr, bytes.length, 0, 0, 0, 0, 0, 0, 0);
  if (!h) throw new Error('libopenmpt does not load the module');
  const n = seconds * SAMPLE_RATE, out = m._malloc(4 * n);
  const got = m._openmpt_module_read_float_mono(h, SAMPLE_RATE, n, out);
  return m.HEAPF32.slice(out >> 2, (out >> 2) + got);
}

beforeAll(() => { installOpl3Globals(); shimOpenMptScriptTag(); });

describe('AdLib instruments of modules play on the keys', () => {
  it('FM Tracker: all 8 instruments carry the registers of the file and sound', async () => {
    const bytes = read(FMT);
    const song = await soundlib(bytes, 'fm dance.fmt');
    expect(song.instruments.map((i) => i.synthType)).toEqual(Array(8).fill('OPL3'));
    for (const [i, inst] of song.instruments.entries()) {
      const at = 63 + i * 19 + 8; // FMTFileHeader: channel name[8], settings[11]
      expect(registers(inst), inst.name).toEqual([...bytes.subarray(at, at + 11)]);
      expect(peakDb(await key(inst, 60, 0.5)), `key on ${inst.name}`).toBeGreaterThan(-50);
    }
  }, 60_000);

  it('FM Tracker: a key has the pitch the same grid note has in the song', async () => {
    // The real header with a plain sine on channel 1, one pattern, one held note.
    const file = new Uint8Array(218 + 3 + 8 * 64);
    file.set(read(FMT).subarray(0, 218));
    file.set([0x21, 0x21, 0x3F, 0x00, 0xF0, 0xF0, 0x0F, 0x0F, 0, 0, 0], 63 + 8);
    file.set([63, 0, 0, /* order */ 0, /* delay */ 8, /* pattern */ 0, /* note */ 49], 215);
    const song = await soundlib(file, 'sine.fmt');
    const cell = song.patterns[song.songPositions[0]].channels[0].rows[0];
    expect(cell).toMatchObject({ note: 49, instrument: 1 }); // 49 = C-4, key 60

    const inSong = frequency(await player(file, 2), SAMPLE_RATE);
    const onKey = frequency(await key(song.instruments[0], 60, 2), SAMPLE_RATE);
    expect(Math.abs(1200 * Math.log2(onKey / inSong)), `song ${inSong} Hz, key ${onKey} Hz`).toBeLessThan(4);
  }, 60_000);

  it('Composer 667: the instruments carry the registers of the file (built from the loader layout, no song at hand)', async () => {
    const head = 2 + 64 * 8 + 2 + 256;
    const file = new Uint8Array(head + 1 + 64 * 11 + 128 * 2);
    file.set([0x67, 0x66]);
    file.fill(0x20, 2, 2 + 64 * 8);
    file.set([6, 1], 2 + 64 * 8);
    for (let p = 0; p < 128; p++) file.set([(p * 2) & 0xFF, (p * 2) >> 8], 2 + 64 * 8 + 2 + p * 2);
    const patch = Uint8Array.from([0x0A, 0x21, 0x4F, 0xF1, 0x53, 1, 0x31, 0x05, 0xD2, 0x74, 2]);
    for (let i = 0; i < 64; i++) file.set(patch, head + 1 + i * 11);
    for (let p = 0; p < 128; p++) file.set([0xFF, 0], head + 1 + 64 * 11 + p * 2);
    const song = await soundlib(file, 'made.667');
    expect(song.instruments.length).toBe(64);
    for (const inst of song.instruments) {
      expect(inst.synthType).toBe('OPL3');
      expect(registers(inst)).toEqual(composerPatch(patch));
      expect(inst.opl3!.detune).toBeUndefined();
    }
  }, 60_000);

  it.each([
    ['native parser', async (b: Uint8Array<ArrayBuffer>) => parseCDFM67File(b, 'amnesia_credits.c67')!],
    ['soundlib', (b: Uint8Array<ArrayBuffer>) => soundlib(b, 'amnesia_credits.c67')],
  ])('Composer 670, %s: the 32 FM instruments carry the registers of the file and the used ones sound', async (_n, load) => {
    const bytes = read(C67);
    const song = await load(bytes);
    let sounding = 0;
    for (let i = 0; i < 32; i++) {
      const fm = bytes.subarray(1346 + i * 11, 1357 + i * 11);
      const inst = song.instruments[32 + i];
      expect(inst.synthType).toBe('OPL3');
      expect(registers(inst), `FM ${i + 1}`).toEqual(composerPatch(fm));
      if (fm.some((b) => b) && peakDb(await key(inst, 60, 0.3)) > -50) sounding++;
    }
    expect(sounding).toBeGreaterThan(0);
  }, 60_000);

  it('Composer 670: the native grid shows the notes the soundlib plays', async () => {
    const bytes = read(C67);
    const native = parseCDFM67File(bytes, 'amnesia_credits.c67')!, lib = await soundlib(bytes, 'amnesia_credits.c67');
    const notes = (s: TrackerSong): number[] => s.patterns[s.songPositions[0]].channels.slice(4, 13).flatMap((c) => c.rows.map((r) => r.note));
    expect(notes(native).some((n) => n > 0)).toBe(true);
    expect(notes(native)).toEqual(notes(lib));
  }, 60_000);

  it('Composer 670: an edited FM instrument is saved, the others keep their bytes', async () => {
    const bytes = read(C67);
    const song = parseCDFM67File(bytes, 'amnesia_credits.c67')!;
    song.instruments[32].opl3!.feedback = song.instruments[32].opl3!.feedback === 7 ? 0 : 7;
    const out = new Uint8Array(await (await exportCDFM67(song)).data.arrayBuffer());
    expect([...out].flatMap((v, i) => (v !== bytes[i] ? [i] : []))).toEqual([1346]);
    expect(parseCDFM67File(out, 'x.c67')!.instruments[32].opl3!.feedback).toBe(song.instruments[32].opl3!.feedback);
  });

  it('FM Tracker: the module export is the same as with the silent samplers', async () => {
    const song = await soundlib(read(FMT), 'fm dance.fmt');
    const silent: InstrumentConfig[] = song.instruments.map((i) => ({ id: i.id, name: i.name, type: 'sample', synthType: 'Sampler', effects: [], volume: 0, pan: 0 }));
    const { exportWithOpenMPT } = await import('@/lib/export/OpenMPTExporter');
    for (const format of ['s3m', 'xm', 'it'] as const) {
      const save = async (instruments: InstrumentConfig[]) =>
        [...new Uint8Array(await (await exportWithOpenMPT(song.patterns, instruments, song.songPositions, { format, moduleName: 'fm', songFormat: 'S3M' })).data.arrayBuffer())];
      expect(await save(song.instruments), format).toEqual(await save(silent));
    }
  }, 60_000);
});
