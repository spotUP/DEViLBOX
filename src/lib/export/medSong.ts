/**
 * medSong.ts — the parts an MMD0 and an MMD1 file built from scratch share: the song record, the instrument pointer
 * array and the sample blocks. Field places from OpenMPT Load_med.cpp (MMD0Sample, MMDSong, MMDInstrHeader), as
 * MEDParser.ts reads them. All values are big-endian.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types/instrument';
import { dbToVolume64 } from '@/lib/import/formats/AmigaUtils';
import { exportLoopPoints } from './exportLoopPoints';

const NUM_SAMPLE_RECORDS = 63;
const SAMPLE_RECORD_SIZE = 8;
/** 63 sample records of 8 bytes, then the 284 bytes from numblocks to numsamples. */
export const MED_SONG_SIZE = NUM_SAMPLE_RECORDS * SAMPLE_RECORD_SIZE + 284;
/** A sample's data follows its length (u32) and type (s16, 0 = plain sample). */
const INSTR_HEADER_SIZE = 6;

const FLAG_VOLUME_HEX = 0x10; // command C counts in hex, as the cell writers put it
const FLAG2_BPM_4_ROWS_PER_BEAT = 0x20 | 3; // deftempo is the BPM as it is (tempo * rows per beat / 4)

const even = (n: number): number => (n + 1) & ~1;

/** 8-bit signed samples of the instruments, empty for one without audio. */
export function medSamples(instruments: readonly InstrumentConfig[]): Uint8Array[] {
  return instruments.map((inst) => {
    const wavBuf = inst?.sample?.audioBuffer;
    if (!wavBuf) return new Uint8Array(0);
    const wav = new DataView(wavBuf);
    const pcm = new Uint8Array(Math.floor(wav.getUint32(40, true) / 2));
    for (let j = 0; j < pcm.length; j++) pcm[j] = wav.getInt16(44 + j * 2, true) >> 8;
    return pcm;
  });
}

/** Bytes writeMedSamples takes: the pointer array and one block per sample. */
export function medSamplesSize(samples: readonly Uint8Array[]): number {
  return samples.reduce((n, pcm) => n + (pcm.length ? INSTR_HEADER_SIZE + even(pcm.length) : 0), samples.length * 4);
}

/** Writes the song record at `at`. */
export function writeMedSong(view: DataView, at: number, song: TrackerSong, samples: readonly Uint8Array[]): void {
  samples.forEach((pcm, i) => {
    const inst = song.instruments[i];
    const base = at + i * SAMPLE_RECORD_SIZE;
    const { loopStart, loopEnd } = exportLoopPoints(inst?.sample, pcm.length);
    view.setUint16(base, loopStart >> 1);
    view.setUint16(base + 2, (loopEnd - loopStart) >> 1);
    // +4 MIDI channel, +5 MIDI preset
    view.setUint8(base + 6, inst?.octamed?.volume ?? inst?.metadata?.modPlayback?.defaultVolume ?? dbToVolume64(inst?.volume ?? 0));
    // +7 transpose
  });

  const misc = at + NUM_SAMPLE_RECORDS * SAMPLE_RECORD_SIZE;
  const songLength = Math.min(256, song.songPositions.length);
  view.setUint16(misc, song.patterns.length);
  view.setUint16(misc + 2, songLength);
  for (let i = 0; i < songLength; i++) view.setUint8(misc + 4 + i, song.songPositions[i] ?? 0);
  view.setUint16(misc + 260, song.initialBPM ?? 125);
  // +262 play transpose
  view.setUint8(misc + 263, FLAG_VOLUME_HEX);
  view.setUint8(misc + 264, FLAG2_BPM_4_ROWS_PER_BEAT);
  view.setUint8(misc + 265, song.initialSpeed ?? 6);
  for (let i = 0; i < 16; i++) view.setUint8(misc + 266 + i, 64); // track volumes
  view.setUint8(misc + 282, 64); // master volume
  view.setUint8(misc + 283, samples.length);
}

/** Writes the pointer array at `at` (even) and the sample blocks behind it; an instrument without audio gets pointer 0. */
export function writeMedSamples(view: DataView, at: number, samples: readonly Uint8Array[]): void {
  let block = at + samples.length * 4;
  samples.forEach((pcm, i) => {
    if (!pcm.length) return;
    view.setUint32(at + i * 4, block);
    view.setUint32(block, pcm.length);
    new Uint8Array(view.buffer).set(pcm, block + INSTR_HEADER_SIZE);
    block += INSTR_HEADER_SIZE + even(pcm.length);
  });
}
