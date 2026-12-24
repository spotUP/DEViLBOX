/**
 * ThomasHermannParser.ts — Thomas Hermann Amiga music format (THM.*) native parser
 *
 * Thomas Hermann composed music for various Amiga demos and games. The format
 * stores music data as a structured binary file beginning with a table of
 * absolute Amiga memory addresses (pointers) that, when adjusted by a base
 * origin value, yield fixed offsets into the file.
 *
 * Detection (from Thomas Hermann_v2.asm, DTP_Check2 routine):
 *
 *   1. File size must be > 6848 (strictly greater, i.e. >= 6849).
 *   2. origin = u32BE(buf, 46): must be non-zero, bit 31 clear (positive),
 *      bit 0 clear (even address).
 *   3. Eight arithmetic checks using unsigned 32-bit subtraction with origin:
 *        (u32BE(buf,  0) - origin) >>> 0 === 64
 *        (u32BE(buf,  4) - origin) >>> 0 === 1088
 *        (u32BE(buf,  8) - origin) >>> 0 === 2112
 *        (u32BE(buf, 12) - origin) >>> 0 === 3136
 *        (u32BE(buf, 16) - origin) >>> 0 === 4160
 *        (u32BE(buf, 20) - origin) >>> 0 === 4416
 *        (u32BE(buf, 24) - origin) >>> 0 === 4672
 *        (u32BE(buf, 28) - origin) >>> 0 === 4928
 *
 * These fixed offset differences reflect the format's internal structure:
 * the module begins with a pointer table where each entry is an Amiga address
 * equal to (origin + fixedOffset). Subtracting origin recovers the deterministic
 * file layout regardless of where in Amiga memory the module was loaded.
 *
 * UADE or nuade plays the module; the grid is decoded in thomasHermannGrid.ts.
 *
 * References:
 *   third-party/uade-3.05/amigasrc/players/wanted_team/ThomasHermann/
 *     src/Thomas Hermann_v2.asm  (DTP_Check2 routine)
 *   third-party/nuade/players/thomashermann (thm_module.c, thomashermann.c)
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { fileSubsongsField } from '@/lib/import/fileSubsongs';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import {
  decodeThomasHermannCell, encodeThomasHermannCell, THM_CELL_SIZE, THM_INSTRUMENT_SIZE, THM_INSTRUMENTS, THM_VOICES, thmCellOffset,
  thmInstrumentCount, thmPositions, thmRows, thmTransposition, thmTunes, thomasHermannCellRefusal,
} from './thomasHermannGrid';

// ── Binary helpers ─────────────────────────────────────────────────────────

function u32BE(buf: Uint8Array, off: number): number {
  return (
    ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0
  );
}

/** Read a null-terminated ASCII string from buf at off, up to maxLen bytes. */
function readString(buf: Uint8Array, off: number, maxLen: number): string {
  let s = '';
  for (let i = 0; i < maxLen && off + i < buf.length; i++) {
    if (buf[off + i] === 0) break;
    s += String.fromCharCode(buf[off + i]);
  }
  return s;
}

const u16BE = (buf: Uint8Array, off: number): number => (buf[off]! << 8) | buf[off + 1]!;

/**
 * The tempo of the module's CIA timer (header word 0x2a): a tick lasts timer + 1 clocks (thomashermann.c), a BPM is 2.5 ticks a
 * second. Not rounded: a whole BPM shows a wrong song length. The player refuses a timer below 1000 (thm_module.c MIN_TIMER).
 */
const timerBpm = (timer: number): number => (timer < 1000 ? 125 : (2.5 * 709379) / (timer + 1));

// ── Constants ──────────────────────────────────────────────────────────────

// Minimum file size: strictly > 6848 (i.e. >= 6849).
// We also need at least 50 bytes to read origin at offset 46 (u32 = offsets 46..49).
const MIN_FILE_SIZE = 6849;

// Expected unsigned differences: (pointer_at_offset - origin) >>> 0
const EXPECTED_DIFFS: ReadonlyArray<readonly [number, number]> = [
  [ 0,    64],
  [ 4,  1088],
  [ 8,  2112],
  [12,  3136],
  [16,  4160],
  [20,  4416],
  [24,  4672],
  [28,  4928],
];

// ── Format detection ───────────────────────────────────────────────────────

/**
 * Return true if the buffer is a Thomas Hermann format module (THM.*).
 *
 * Mirrors the DTP_Check2 routine from Thomas Hermann_v2.asm. The module begins
 * with a table of absolute Amiga memory addresses; subtracting the base origin
 * (stored at offset 46) from each entry must yield a fixed set of offsets that
 * match the format's deterministic internal layout.
 */
export function isThomasHermannFormat(buf: Uint8Array): boolean {
  if (buf.length < MIN_FILE_SIZE) return false;

  // Read origin from offset 46 (need 50 bytes for offset 46..49)
  if (buf.length < 50) return false;
  const origin = u32BE(buf, 46);

  // origin must be non-zero
  if (origin === 0) return false;

  // origin must have bit 31 clear (positive Amiga address)
  if ((origin & 0x80000000) !== 0) return false;

  // origin must have bit 0 clear (even address)
  if ((origin & 0x00000001) !== 0) return false;

  // Verify all eight pointer-table entries against origin
  for (const [fileOff, expectedDiff] of EXPECTED_DIFFS) {
    const pointer = u32BE(buf, fileOff);
    if (((pointer - origin) >>> 0) !== expectedDiff) return false;
  }

  return true;
}

// ── Main parser ────────────────────────────────────────────────────────────

/**
 * Parse a Thomas Hermann module into a TrackerSong: one grid pattern per song position of the tune, in the order they play
 * (thomasHermannGrid.ts). UADE or nuade plays the module. The samples are in a file of their own, smp.<name>.
 *
 * @param subsong         0-based tune
 * @param companionFiles  the files loaded beside the module, by name
 */
export async function parseThomasHermannFile(
  buffer: ArrayBuffer,
  filename: string,
  subsong = 0,
  companionFiles?: Map<string, ArrayBuffer>,
): Promise<TrackerSong> {
  const buf = new Uint8Array(buffer);
  if (!isThomasHermannFormat(buf)) throw new Error('Not a Thomas Hermann module');

  const baseName = filename.split('/').pop() ?? filename;
  // Strip "THM." / "TW." prefix and ".thm" / ".tw" suffix (case-insensitive)
  const moduleName = baseName.replace(/^thm\./i, '').replace(/^tw\./i, '').replace(/\.(thm|tw)$/i, '') || baseName;

  const tunes = thmTunes(buf);
  const current = subsong < tunes.length ? subsong : 0;
  const tune = tunes[current]!;
  const positions = thmPositions(tune);
  const rows = thmRows(buf);
  const instruments = readInstruments(buf, sampleFile(moduleName, companionFiles));

  const cellOffset = (pattern: number, row: number, channel: number): number =>
    (positions[pattern] === undefined || row < 0 || row >= rows || channel < 0 || channel >= THM_VOICES ? -1 : thmCellOffset(buf, channel, positions[pattern]!, row));
  const cellAt = (pattern: number, row: number, channel: number): TrackerCell => {
    const off = cellOffset(pattern, row, channel);
    return decodeThomasHermannCell(off < 0 ? Uint8Array.of(0xff, 0, 0) : buf.subarray(off, off + THM_CELL_SIZE));
  };

  const patterns: Pattern[] = positions.map((position, p) => ({
    id: `pattern-${p}`,
    name: `Position ${position}`,
    length: rows,
    channels: Array.from({ length: THM_VOICES }, (_, ch) => ({
      id: `channel-${ch}`,
      name: `Channel ${ch + 1}`,
      muted: false,
      solo: false,
      collapsed: false,
      volume: 100,
      pan: (ch === 0 || ch === 3) ? -50 : 50,
      instrumentId: null,
      color: null,
      rows: Array.from({ length: rows }, (_, r) => cellAt(p, r, ch)),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const,
      sourceFile: filename,
      importedAt: new Date().toISOString(),
      originalChannelCount: THM_VOICES,
      originalPatternCount: positions.length,
      originalInstrumentCount: instruments.length,
    },
  }));

  return {
    name: `${moduleName} [Thomas Hermann]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: patterns.map((_, i) => i),
    songLength: patterns.length,
    restartPosition: (tune.loop - tune.start) & 0xff,
    numChannels: THM_VOICES,
    // The counter runs from the speed down to 0, then one interrupt reads the row ahead and the next one plays it.
    initialSpeed: tune.speed + 2,
    initialBPM: timerBpm(u16BE(buf, 0x2a)),
    linearPeriods: false,
    uadePlayerTickGrid: true,
    uadePlayerFirstTick: tune.speed + 1,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    ...fileSubsongsField({ count: tunes.length, current, fileName: filename }),
    uadePatternLayout: {
      formatId: 'thomasHermann',
      patternDataFileOffset: 0,
      bytesPerCell: THM_CELL_SIZE,
      rowsPerPattern: rows,
      numChannels: THM_VOICES,
      numPatterns: positions.length,
      moduleSize: buffer.byteLength,
      encodeCell: encodeThomasHermannCell,
      encodeOverStored: true,
      decodeCell: decodeThomasHermannCell,
      getCellFileOffset: cellOffset,
      effectPatches: (pattern, row, channel, cell) => {
        const off = cellOffset(pattern, row, channel);
        if (off < 0) return { patches: [], noteUnchanged: false };
        const refusal = thomasHermannCellRefusal(buf, channel, off, cell);
        if (refusal) return { patches: [], noteUnchanged: true, refusal };
        const bytes = encodeThomasHermannCell(cell, buf.subarray(off, off + THM_CELL_SIZE));
        return { patches: Array.from(bytes, (v, i): [number, number] => [off + i, v]), noteUnchanged: true };
      },
      propagateSharedCells: true,
      playTranspose: (pattern, _row, channel) => (positions[pattern] === undefined ? 0 : thmTransposition(buf, channel, positions[pattern]!)),
    } satisfies UADEPatternLayout,
  };
}

/** The bytes of smp.<name> among the files loaded beside the module. */
function sampleFile(moduleName: string, companionFiles?: Map<string, ArrayBuffer>): Uint8Array | null {
  const wanted = `smp.${moduleName}`.toLowerCase();
  for (const [key, data] of companionFiles ?? []) if ((key.split('/').pop() ?? key).toLowerCase() === wanted) return new Uint8Array(data);
  return null;
}

/** Instruments 1..n. The sample file holds their samples one after another; the long before each record is the sample's length. */
function readInstruments(buf: Uint8Array, samples: Uint8Array | null): InstrumentConfig[] {
  const out: InstrumentConfig[] = [];
  let at = 0;
  for (let id = 1; id <= thmInstrumentCount(buf); id++) {
    const record = THM_INSTRUMENTS + id * THM_INSTRUMENT_SIZE;
    if (record + THM_INSTRUMENT_SIZE > buf.length) break;
    const name = readString(buf, record + 0xe, 20);
    const bytes = u32BE(buf, record - 2);
    const pcm = samples?.slice(at, at + bytes);
    at += bytes;
    if (!pcm || bytes === 0 || pcm.length < bytes) {
      out.push({ id, name, type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 0, pan: 0 } as InstrumentConfig);
      continue;
    }
    const loops = buf[record + 0x23] !== 0;
    const loopStart = loops ? u16BE(buf, record + 8) : 0;
    const loopEnd = loops ? loopStart + u16BE(buf, record + 0xa) : 0;
    out.push(createSamplerInstrument(id, name, pcm, buf[record + 2]!, AMIGA_RATE_AT_C2, loopStart, Math.min(loopEnd, bytes)));
  }
  return out;
}
