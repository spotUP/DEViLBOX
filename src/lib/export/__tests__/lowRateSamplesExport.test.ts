/**
 * A sample below 8000 Hz is saved with its own bytes and its own loop. The shared WAV writer puts frames in between
 * for the browser's decoder; the writers took those as sample bytes, so a saved sample was 2 to 14 times too long,
 * sounded one octave or more too low, and its loop covered only the first part of the wave.
 * The oracle is the module file itself: the saved bytes must be found in it.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { shimOpenMptScriptTag } from './openMptShim';
import { parseModuleToSong } from '@lib/import/parseModuleToSong';
import { createSamplerInstrument, ownFramesWav, pcm8ToWAV } from '@lib/import/formats/AmigaUtils';
import { samplePcm8 } from '../chipRamSamplePatch';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@typedefs/instrument';

vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
beforeAll(() => shimOpenMptScriptTag());

const SONGS = [
  'public/data/songs/special-fx/- unknown/striker ingame.jd',
  'public/data/songs/soundfactory/goldrunner.psf',
];
const load = async (path: string): Promise<{ raw: Buffer; song: TrackerSong; low: InstrumentConfig[] }> => {
  const raw = readFileSync(path);
  const song = await parseModuleToSong(new File([new Uint8Array(raw)], basename(path)));
  const low = song.instruments.filter((i) => i.id <= 31 && i.sample?.audioBuffer && (i.sample.sampleRate ?? 8363) < 8000);
  expect(low.length).toBeGreaterThan(0);
  return { raw, song, low };
};
const headerRate = (wav: ArrayBuffer): number => new DataView(wav).getUint32(24, true);
const wavFrames = (wav: ArrayBuffer): number => new DataView(wav).getUint32(40, true) / 2;

/** The part of a saved sample that is the module's: up to the loop end, without the silence that pads a short one-shot. */
function ownPart(pcm: Int8Array, inst: InstrumentConfig): Buffer {
  let end = inst.sample!.loop && inst.sample!.loopEnd ? inst.sample!.loopEnd : pcm.length;
  while (!inst.sample!.loop && end > 0 && pcm[end - 1] === 0) end--;
  return Buffer.from(pcm.buffer, pcm.byteOffset, Math.min(end, pcm.length));
}

describe.each(SONGS)('%s', (path) => {
  it('MOD export holds the module\'s bytes and loop', async () => {
    const { raw, song, low } = await load(path);
    const { exportSongToMOD } = await import('../modExport');
    const mod = new Uint8Array(await (await exportSongToMOD(song)).blob.arrayBuffer());
    const v = new DataView(mod.buffer);
    const words = (slot: number, at: number): number => v.getUint16(20 + slot * 30 + at) * 2;
    const starts: number[] = [];
    let at = mod.length;
    for (let s = 30; s >= 0; s--) { at -= words(s, 22); starts[s] = at; }
    for (const inst of low) {
      const s = inst.id - 1, sample = inst.sample!;
      const length = words(s, 22);
      const pcm = new Int8Array(mod.buffer, starts[s], length);
      expect(raw.includes(ownPart(pcm, inst)), `instrument ${inst.id}`).toBe(true);
      // Length and rate describe the same time as the WAV the keyboard plays.
      expect(length / sample.sampleRate!).toBeCloseTo(wavFrames(sample.audioBuffer!) / headerRate(sample.audioBuffer!), 2);
      if (sample.loop) expect([words(s, 26), words(s, 26) + words(s, 28)]).toEqual([sample.loopStart, sample.loopEnd]);
    }
  });

  it('XM slot holds the module\'s bytes at the sample\'s own rate', async () => {
    const { raw, song, low } = await load(path);
    const { exportWithOpenMPT } = await import('../OpenMPTExporter');
    const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
    const out = await exportWithOpenMPT(song.patterns, song.instruments, song.songPositions, { format: 'xm', moduleName: 'x', songFormat: song.format });
    expect(await osl.loadModule(await out.data.arrayBuffer())).toBeTruthy();
    for (const inst of low) {
      const { data } = await osl.getSampleData(inst.id);
      const pcm = data instanceof Int16Array ? Int8Array.from(data, (x) => Math.round(x / 256)) : new Int8Array(data);
      expect(raw.includes(ownPart(pcm, inst)), `instrument ${inst.id}`).toBe(true);
    }
  });
});

it('a Sound Factory song rebuilt without its module keeps its samples', async () => {
  const { raw, song, low } = await load(SONGS[1]);
  const { exportNativeSong } = await import('../nativeExportRouter');
  const out = await exportNativeSong({ ...song, soundFactoryFileData: undefined, uadeEditableFileData: undefined });
  expect(out!.filename).toMatch(/psf$/);
  const saved = await parseModuleToSong(new File([new Uint8Array(out!.data)], 'saved.psf'));
  for (const inst of low) {
    const back = saved.instruments.filter((i) => i.name === inst.name || i.id === inst.id).map((i) => i.sample!);
    expect(back.some((s) => raw.includes(ownPart(samplePcm8(s)!, inst)) && s.loopEnd === inst.sample!.loopEnd), `instrument ${inst.id}`).toBe(true);
  }
});

describe('ownFramesWav', () => {
  const pcm = Uint8Array.from({ length: 700 }, (_, i) => (i * 37) & 0xff);
  it.each([619, 2071.75, 4143.5, 7935, 8000, 8287])('gives back the bytes written at %d Hz', (rate) => {
    const own = ownFramesWav(pcm8ToWAV(pcm, rate), rate);
    expect(headerRate(own)).toBe(Math.trunc(rate));
    expect(new Uint8Array(samplePcm8({ audioBuffer: own } as InstrumentConfig['sample'])!)).toEqual(pcm);
    expect(ownFramesWav(own, rate)).toBe(own);
  });
  it('leaves an edited sample at another rate alone', () => {
    const edited = pcm8ToWAV(pcm, 44100);
    expect(ownFramesWav(edited, 4143.5)).toBe(edited);
  });
  it('samplePcm8 gives a low-rate instrument its own bytes', () => {
    expect(new Uint8Array(samplePcm8(createSamplerInstrument(1, '', pcm, 64, 4143.5, 0, 0).sample)!)).toEqual(pcm);
  });
});
