/**
 * An edited or enhanced sample reaches the MOD / XM export of a natively imported song.
 *
 * The native MOD and XM parsers keep each sample's PCM in importMetadata.originalSamples, and both exporters
 * wrote that lossless copy whenever it existed, so Enhance All Samples or a sample-editor change was saved as
 * the old sample. The copy now wins only while the instrument still plays the data url the import built from
 * it (originalSampleIfUnchanged). Real songs from public/data/songs, the store change Enhance makes (a new WAV
 * sample.url, audioBuffer cleared), export, re-parse: the edited slot holds the new PCM, every other slot
 * the import's bytes.
 *
 * Fails on revert: the edited slot re-parses as the original PCM.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { InstrumentConfig } from '@/types';
import type { ParsedSample } from '@/types/tracker';

const SONGS = resolve(__dirname, '../../../public/data/songs');

/** Node has no Web Audio: the MOD export decodes an url-only sample into an AudioBuffer. */
class NodeAudioBuffer {
  readonly length: number; readonly numberOfChannels: number; readonly sampleRate: number; private d: Float32Array[];
  constructor(o: { length: number; numberOfChannels: number; sampleRate: number }) {
    ({ length: this.length, numberOfChannels: this.numberOfChannels, sampleRate: this.sampleRate } = o);
    this.d = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length));
  }
  get duration(): number { return this.length / this.sampleRate; }
  getChannelData(c: number): Float32Array { return this.d[c]; }
}

beforeAll(() => { vi.stubGlobal('AudioBuffer', NodeAudioBuffer); });

/** The first instrument with an 8-bit sample of at least 64 frames, and its import PCM. */
function firstSampled(insts: InstrumentConfig[], originals: Record<number, ParsedSample>): { inst: InstrumentConfig; pcm: Int8Array } {
  for (const inst of insts) {
    const o = originals[inst.id];
    if (o && o.bitDepth === 8 && o.length >= 64 && inst.sample?.url) return { inst, pcm: new Int8Array(o.pcmData) };
  }
  throw new Error('no 8-bit sample');
}

/** What Enhance writes: a new WAV url at the slot's own rate, the cached WAV bytes dropped. */
async function enhanced(inst: InstrumentConfig, pcm: Int8Array): Promise<{ inst: InstrumentConfig; pcm: Int8Array }> {
  const { createWavFile, arrayBufferToBase64 } = await import('@lib/import/InstrumentConverter');
  const next = pcm.map((v) => (v === -128 ? 127 : -v)); // phase-inverted: every non-zero byte differs
  const wav = createWavFile(Int16Array.from(next, (v) => v * 256), inst.sample!.sampleRate ?? 8363);
  const url = `data:audio/wav;base64,${arrayBufferToBase64(wav)}`;
  // The export decodes the url and re-quantizes with bufferToAmigaPcm8 (x127 of full scale): n -> round(n * 127 / 128).
  return { inst: { ...inst, sample: { ...inst.sample!, url, audioBuffer: undefined } }, pcm: next.map((v) => Math.round((v * 127) / 128)) };
}

describe('edited sample reaches the module export of a native import', () => {
  it('MOD: the enhanced slot is written with the new PCM, the others with the import bytes', async () => {
    const { parseMODFile, parseMOD } = await import('@lib/import/formats/MODParser');
    const { exportSongToMOD } = await import('@lib/export/modExport');
    const file = readFileSync(resolve(SONGS, 'mod/a sleep so deep.mod'));
    const song = await parseMODFile(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), 'a sleep so deep.mod');
    const originals = song.patterns[0].importMetadata!.originalSamples!;
    const target = firstSampled(song.instruments, originals);
    const edit = await enhanced(target.inst, target.pcm);
    song.instruments = song.instruments.map((i) => (i.id === target.inst.id ? edit.inst : i));

    const out = await exportSongToMOD(song);
    const back = (await parseMOD(await out.blob.arrayBuffer(), 'out.mod')).metadata.originalSamples!;

    expect(Array.from(new Int8Array(back[target.inst.id].pcmData).subarray(0, target.pcm.length))).toEqual(Array.from(edit.pcm));
    for (const inst of song.instruments) {
      const o = originals[inst.id];
      if (inst.id === target.inst.id || !o || o.length === 0) continue;
      expect(Array.from(new Int8Array(back[inst.id].pcmData).subarray(0, o.length)), `slot ${inst.id}`).toEqual(Array.from(new Int8Array(o.pcmData)));
    }
  });

  it('XM: the enhanced instrument is written with the new PCM', async () => {
    const { parseXMFile, parseXM } = await import('@lib/import/formats/XMParser');
    const { exportAsXM } = await import('@lib/export/XMExporter');
    const file = readFileSync(resolve(SONGS, 'xm/flo boarding - level 1.xm'));
    const song = await parseXMFile(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), 'flo.xm');
    const originals = song.patterns[0].importMetadata!.originalSamples!;
    const target = firstSampled(song.instruments, originals);
    const edit = await enhanced(target.inst, target.pcm);
    const instruments = song.instruments.map((i) => (i.id === target.inst.id ? edit.inst : i));

    const out = await exportAsXM(song.patterns, instruments);
    const back = (await parseXM(await out.data.arrayBuffer(), 'out.xm')).metadata.originalSamples!;

    expect(Array.from(new Int8Array(back[target.inst.id].pcmData).subarray(0, target.pcm.length))).toEqual(Array.from(edit.pcm));
  });
});
