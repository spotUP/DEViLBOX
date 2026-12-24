/**
 * MMDCParser.ts — MMDC (MED Packer) Amiga music format native parser
 *
 * MMDC is an Amiga music packer format created by Antony "Ratt" Crowther.
 * It is also known as "MED Packer" and uses a 4-char magic identifier.
 *
 * Detection (from UADE MMDC_v3.asm, DTP_Check2 routine):
 *   1. bytes[0..3] == 'MMDC' (0x4D4D4443)
 *   2. u16BE(16) == 0 (reserved word must be zero)
 *   3. u16BE(18) != 0, positive (signed), even (bit 0 == 0)
 *   4. u16BE(u16BE(18)) == 0 (word at the offset stored in bytes[18..19] must be zero)
 *
 * The file is an OctaMED MMD0 module whose blocks are run-length packed (mmdcCodec.ts). The import unpacks it to an
 * MMD0 image and lets MEDParser decode the cells, so the grid shows the real notes. Playback stays with UADE on the
 * original bytes; the layout (id 'mmdc') addresses the unpacked image and MEDExporter.patchMmdcModule repacks.
 *
 * Reference: third-party/uade-3.05/amigasrc/players/wanted_team/MMDC/src/MMDC_v3.asm
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import { medNotePitch, parseMEDFile } from './MEDParser';
import { medSoundedNote } from './medSoundedNote';
import { unpackMmdc } from './mmdcCodec';
import { isPitchedNote } from '@/lib/tracker/noteValue';

// ── Constants ─────────────────────────────────────────────────────────────

/** Minimum file size to hold the MMDC header (at least 20 bytes). */
const MIN_FILE_SIZE = 20;

// ── Binary helpers ─────────────────────────────────────────────────────────

function u16BE(buf: Uint8Array, off: number): number {
  return ((buf[off] << 8) | buf[off + 1]) >>> 0;
}

// ── Format detection ───────────────────────────────────────────────────────

/**
 * Return true if the buffer is an MMDC (MED Packer) module.
 *
 * Detection mirrors DTP_Check2 from MMDC_v3.asm.
 */
export function isMMDCFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (buf.length < MIN_FILE_SIZE) return false;

  // bytes[0..3] == 'MMDC' (0x4D4D4443)
  if (
    buf[0] !== 0x4d ||
    buf[1] !== 0x4d ||
    buf[2] !== 0x44 ||
    buf[3] !== 0x43
  )
    return false;

  // u16BE(16) == 0
  if (u16BE(buf, 16) !== 0) return false;

  // u16BE(18): non-zero, positive (bit 15 clear), even (bit 0 clear)
  const offset = u16BE(buf, 18);
  if (offset === 0) return false;
  if (offset & 0x8000) return false; // sign bit set → negative
  if (offset & 0x0001) return false; // odd

  // word at that offset must be zero
  if (offset + 1 >= buf.length) return false;
  if (u16BE(buf, offset) !== 0) return false;

  return true;
}

// ── Play-time transpose ─────────────────────────────────────────────────────

/**
 * What the player adds to the typed note (mmdc.c play_transpose + the instrument's transpose, medNotePitch): the song's
 * transpose, the instrument's, and the octave fold. A note without an instrument number plays the voice's last one.
 */
function playTransposeOf(unpacked: Uint8Array, med: TrackerSong): (pattern: number, row: number, channel: number) => number {
  const pitch = medNotePitch(unpacked);
  const inForce = new Map<string, number>();
  const last: number[] = [];
  const seen = new Set<number>();
  // shortcut: a pattern played at several positions takes the instruments in force at its first one, upgrade when a song carries different ones in.
  for (const p of med.songPositions) {
    if (seen.has(p)) continue;
    seen.add(p);
    med.patterns[p]?.channels.forEach((ch, c) => ch.rows.forEach((cell, row) => {
      if (cell.instrument) last[c] = cell.instrument;
      inForce.set(`${p}:${row}:${c}`, last[c] ?? 0);
    }));
  }
  return (pattern, row, channel) => {
    const cell = med.patterns[pattern]?.channels[channel]?.rows[row];
    const rule = pitch(inForce.get(`${pattern}:${row}:${channel}`) ?? cell?.instrument ?? 0);
    return cell && isPitchedNote(cell.note) ? medSoundedNote(cell.note, rule) - cell.note : rule.playTranspose + rule.strans;
  };
}

// ── Tempo ───────────────────────────────────────────────────────────────────

/** The player's timer values of tempos 1 to 10 (mmdc.c k_tempo_timers). */
const SLOW_TEMPO_TIMERS = [2417, 4833, 7250, 9666, 12083, 14500, 16916, 19332, 21436, 24163];

/**
 * The start tempo as the MMDC player times it (mmdc.c set_tempo: 470000 / tempo in whole clocks at 709379 Hz); OctaMED's own
 * formula, which MEDParser reads, is 0.4 percent faster. Not rounded: a whole BPM shows a wrong song length.
 * shortcut: tempo commands inside the song are whole-number Fxx cells, so they keep OctaMED's rounded BPM; upgrade when a cell can hold a fraction.
 */
function mmdcBpm(unpacked: Uint8Array): number {
  const tempo = u16BE(unpacked, u16BE(unpacked, 8) * 0x10000 + u16BE(unpacked, 10) + 764); // song pointer at 0x08, deftempo at 764
  const low = tempo & 0xff;
  const timer = low <= SLOW_TEMPO_TIMERS.length ? SLOW_TEMPO_TIMERS[low - 1] : Math.floor(470000 / tempo);
  return timer ? (2.5 * 709379) / timer : 125;
}

// ── Main parser ─────────────────────────────────────────────────────────────

/**
 * Parse an MMDC module file into a TrackerSong with its real pattern grid.
 *
 * @param buffer   Raw file bytes (ArrayBuffer)
 * @param filename Original filename (used to derive the module name)
 */
export function parseMMDCFile(buffer: ArrayBuffer, filename: string): TrackerSong {
  const buf = new Uint8Array(buffer);
  if (!isMMDCFormat(buf)) throw new Error('Not an MMDC module');

  const unpacked = unpackMmdc(buf);
  const med = parseMEDFile(unpacked.buffer.slice(unpacked.byteOffset, unpacked.byteOffset + unpacked.byteLength) as ArrayBuffer, filename);

  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^mmdc\./i, '').replace(/\.mmdc$/i, '') || baseName;
  const nameSuffix = med.patterns.length > 0 ? ` (${med.patterns.length} patt)` : '';

  const { libopenmptFileData: _unused, ...rest } = med;
  void _unused;
  return {
    ...rest,
    name: `${moduleName} [MMDC]${nameSuffix}`,
    format: 'MOD' as TrackerFormat,
    initialBPM: mmdcBpm(unpacked),
    uadeEditableFileData: buffer.slice(0),
    uadeEditableFileName: filename,
    uadePatternLayout: { ...med.uadePatternLayout!, formatId: 'mmdc', moduleSize: buffer.byteLength, playTranspose: playTransposeOf(unpacked, med) },
  };
}
