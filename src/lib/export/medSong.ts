/**
 * medSong.ts — the parts an MMD0 and an MMD1 file built from scratch share: the song record, the instrument pointer
 * array and the sample blocks. Field places from OpenMPT Load_med.cpp (MMD0Sample, MMDSong, MMDInstrHeader), as
 * MEDParser.ts reads them. All values are big-endian.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types';
import type { InstrumentConfig } from '@/types/instrument';
import { MED_NOTE_BASE_TRANSPOSE, mapMEDEffect, medCommandFor, type MEDTempoCtx } from '@/lib/import/formats/MEDParser';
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

/** The flags above as MEDParser reads them: they decide what the parameters of commands C and F mean. */
const WRITTEN_FLAGS: MEDTempoCtx = { is8Ch: false, bpmMode: true, softwareMix: false, rowsPerBeat: 4, volHex: true };

const hex = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

export interface MedCell { note: number; instrument: number; command: number; param: number }

/**
 * Turns grid cells into the fields of a MED cell: the note as MED counts it, the effect as MED's own command. What MED has
 * no equal for is left out and named once in `warnings`. MMD0 has 6 bits for the note and 4 for the command, MMD1 7 and 8.
 */
export function medCellWriter(kind: 'MMD0' | 'MMD1', warnings: string[]): (cell: TrackerCell | undefined, where: string) => MedCell {
  const [lastNote, lastCommand] = kind === 'MMD0' ? [0x3F, 0x0F] : [0x7F, 0x1F];
  const commands = new Map<number, [number, number]>();
  const told = new Set<string>();
  const warn = (what: string, where: string): void => {
    if (told.has(what)) return;
    told.add(what);
    warnings.push(`${what} (first at ${where}).`);
  };
  const commandFor = (effTyp: number, eff: number): [number, number] => {
    const key = effTyp * 256 + eff;
    let found = commands.get(key);
    if (!found) commands.set(key, found = medCommandFor(effTyp, eff, lastCommand, WRITTEN_FLAGS));
    return found;
  };

  return (cell, where) => {
    const out: MedCell = { note: 0, instrument: 0, command: 0, param: 0 };
    if (!cell) return out;
    if ((cell.instrument ?? 0) <= 63) out.instrument = cell.instrument ?? 0;

    // MED has one effect per cell: the first of the effect columns and the volume column that holds something.
    const volume = cell.volume ?? 0;
    const effects: [number, number][] = [[cell.effTyp ?? 0, cell.eff ?? 0], [cell.effTyp2 ?? 0, cell.eff2 ?? 0]];
    if (volume >= 0x10 && volume <= 0x50) effects.push([0x0C, volume - 0x10]);
    else if (volume > 0x50) warn(`Volume column ${hex(volume)} has no OctaMED equal and was left out`, where);

    if (cell.note === 97) {
      if (kind === 'MMD1') out.note = 0x80;
      else effects.unshift([0x0E, 0xC0]); // MMD0 has no cut note; its command FFF turns the note off
    } else if (cell.note > 0) {
      const raw = cell.note - MED_NOTE_BASE_TRANSPOSE;
      if (raw >= 1 && raw <= lastNote) out.note = raw;
      else warn(`Notes outside the ${kind} range were left out`, where);
    }

    let used = false;
    for (const [effTyp, eff] of effects) {
      if (effTyp === 0 && eff === 0) continue;
      const name = `Effect ${hex(effTyp)} ${hex(eff)}`;
      if (used) { warn('OctaMED has one effect per cell; further effects were left out', where); continue; }
      const [command, param] = commandFor(effTyp, eff);
      const heard = mapMEDEffect(command, param, WRITTEN_FLAGS);
      if (heard.effTyp !== effTyp || (command === 0 && param === 0)) { warn(`${name} has no ${kind} equal and was left out`, where); continue; }
      if (heard.eff !== eff) warn(`${name} was written as the nearest value, ${hex(heard.eff)}`, where);
      [out.command, out.param] = [command, param];
      used = true;
    }
    return out;
  };
}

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
