/**
 * The settings of OctaMED synthetic instruments, written back into the module they came from. Field places as MEDParser
 * reads them (OpenMPT Load_med.cpp MMDSynthInstr); byte counts from the start of the instrument chunk.
 */
import type { InstrumentConfig } from '@/types/instrument';

/** Sections MEDParser names on the instrument (`uadeChipRam.sections`), file offsets. */
const VOLUME_TABLE = 22, WAVE_TABLE = 150, WAVE_POINTERS = 278, TABLE_BYTES = 128;
const LOOP_START = 10, LOOP_LENGTH = 12, VOLUME_TABLE_LENGTH = 14, WAVE_TABLE_LENGTH = 16, VOLUME_SPEED = 18, WAVE_SPEED = 19, WAVE_COUNT = 20;
/** The parser reads this many bytes of a waveform at most. */
const WAVE_READ = 256;

/** Every value goes only where it differs from what the parser reads there, so an unedited song stays the file. */
export function writeMedSynths(out: Uint8Array, instruments: readonly InstrumentConfig[]): void {
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  for (const inst of instruments) {
    const synth = inst.octamed, sections = inst.uadeChipRam?.sections;
    if (inst.synthType !== 'OctaMEDSynth' || !synth || !sections?.voltbl) continue;
    const at = sections.voltbl - VOLUME_TABLE;
    if (at < 0 || at + WAVE_POINTERS > out.length || view.getInt16(at + 4) >= 0) continue;
    const waves = view.getUint16(at + WAVE_COUNT);
    if (waves === 0 || waves > 64) continue; // the parser read nothing from such a record

    if (sections.sampleVolume !== undefined && synth.volume !== Math.min(64, out[sections.sampleVolume] || 64)) out[sections.sampleVolume] = synth.volume;
    out[at + VOLUME_SPEED] = synth.voltblSpeed;
    out[at + WAVE_SPEED] = synth.wfSpeed;
    if (synth.loopStart >> 1 !== view.getUint16(at + LOOP_START)) view.setUint16(at + LOOP_START, synth.loopStart >> 1);
    if (synth.loopLen >> 1 !== view.getUint16(at + LOOP_LENGTH)) view.setUint16(at + LOOP_LENGTH, synth.loopLen >> 1);
    writeTable(view, at + VOLUME_TABLE_LENGTH, at + VOLUME_TABLE, synth.voltbl);
    writeTable(view, at + WAVE_TABLE_LENGTH, at + WAVE_TABLE, synth.wftbl);

    for (let w = 0; w < Math.min(waves, synth.waveforms.length); w++) {
      const pointer = at + WAVE_POINTERS + 4 * w;
      if (pointer + 4 > out.length) break;
      const wave = at + view.getUint32(pointer);
      if (wave + 2 > out.length) continue;
      const bytes = view.getUint16(wave) * 2, read = Math.min(bytes, WAVE_READ);
      if (bytes === 0 || wave + 2 + bytes > out.length || synth.waveforms[w].length !== read) continue;
      out.set(Uint8Array.from(synth.waveforms[w], (v) => v & 0xff), wave + 2);
    }
  }
}

/** A command table: its length word counts the bytes in use, the parser fills the rest with FF (end). */
function writeTable(view: DataView, lengthAt: number, tableAt: number, table: ArrayLike<number>): void {
  const used = Math.min(view.getUint16(lengthAt), TABLE_BYTES);
  let end = used;
  for (let i = used; i < TABLE_BYTES; i++) if ((table[i] ?? 0xff) !== 0xff) end = Math.min(TABLE_BYTES, i + 2);
  if (end > used) view.setUint16(lengthAt, end);
  for (let i = 0; i < end; i++) view.setUint8(tableAt + i, table[i] ?? 0xff);
}
