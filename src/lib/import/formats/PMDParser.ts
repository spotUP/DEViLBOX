/**
 * PMDParser.ts - PC-98 Professional Music Driver songs (.m, .m2, .mz) by M. Kajihara (KAJA).
 *
 * The driver itself plays the file (pmdFileData, the Pmdmini engine). The grid is read by PMDGrid.ts the way the driver
 * reads it; the voices come from the song's own voice table, the title and composer from its memo table.
 */
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import { DEFAULT_FURNACE, type FurnaceConfig, type InstrumentConfig } from '@/types/instrument';
import { fmDetuneFromRegister } from '@lib/furnace/fmOperatorModel';
import { buildPmdGrid, pmdHeader, PMD_ROWS_PER_PATTERN, type PmdInstrument } from './PMDGrid';
import { emptyCell } from './SeanConnollyGrid';

export function isPMDFormat(data: ArrayBuffer): boolean {
  return pmdHeader(new Uint8Array(data)) !== null;
}

/** One memo of the song (1 title, 2 composer), read as PMDWIN::getmemo does; empty when the song has none. */
function readMemo(file: Uint8Array, index: number): string {
  const header = pmdHeader(file);
  if (!header || header.voices < 4) return '';
  const word = (o: number): number => (file[1 + o] ?? 0) | ((file[2 + o] ?? 0) << 8);
  const at = header.voices - 4, version = file[1 + at + 2];
  if (version !== 0x40 && (file[1 + at + 3] !== 0xfe || version < 0x41)) return '';
  const slot = index + (version >= 0x42 ? 1 : 0) + (version >= 0x48 ? 1 : 0), table = word(at);
  let text = 0;
  for (let i = 0; i <= slot; i++) {
    text = word(table + i * 2);
    if (text === 0 || text + 1 >= file.length || file[1 + text] === 0x2f) return '';
  }
  const end = file.indexOf(0, 1 + text);
  return new TextDecoder('shift_jis').decode(file.subarray(1 + text, end < 0 ? file.length : end)).trim();
}

/** The 25 register bytes of a voice, in the order the driver writes them, or null when the song does not carry it. */
function voiceBytes(file: Uint8Array, number: number): Uint8Array | null {
  const header = pmdHeader(file);
  if (!header || header.voices < 0) return null;
  for (let at = 1 + header.voices; at + 26 <= file.length; at += 26) {
    if (file[at] === number) return file.subarray(at + 1, at + 26);
    if (file[at] === 0 && file[at + 1] === 0xff) break;
  }
  return null;
}

function toInstrument(file: Uint8Array, source: PmdInstrument, id: number): InstrumentConfig {
  const square = source.kind === 'ssg' || source.kind === 'rhythm';
  const furnace: FurnaceConfig = { ...DEFAULT_FURNACE, chipType: square ? 6 : 1, ops: square ? 2 : 4 };
  const v = source.kind === 'fm' ? voiceBytes(file, source.number) : null;
  if (v) {
    furnace.algorithm = v[24] & 7;
    furnace.feedback = (v[24] >> 3) & 7;
    furnace.operators = [0, 1, 2, 3].map((op) => {
      return {
        enabled: true, mult: v[op] & 15, dt: fmDetuneFromRegister(v[op] >> 4), tl: v[4 + op] & 0x7f,
        rs: v[8 + op] >> 6, ar: v[8 + op] & 31, am: (v[12 + op] & 0x80) !== 0, dr: v[12 + op] & 31,
        d2r: v[16 + op] & 31, sl: v[20 + op] >> 4, rr: v[20 + op] & 15,
      };
    });
  }
  return { id, name: source.name, type: 'synth', synthType: square ? 'FurnaceAY' : 'FurnaceOPNA', furnace, effects: [], volume: 0, pan: 0 };
}

export function parsePMDFile(buffer: ArrayBuffer): TrackerSong {
  const file = new Uint8Array(buffer);
  if (!pmdHeader(file)) throw new Error('Not a valid PMD file');
  const grid = buildPmdGrid(file);
  const author = readMemo(file, 2);
  const common = {
    name: readMemo(file, 1) || 'PMD Song', ...(author ? { author } : {}),
    format: 'PMD' as TrackerFormat, linearPeriods: false, pmdFileData: buffer.slice(0),
  };
  if (!grid) {
    return {
      ...common,
      patterns: [{
        id: 'pattern-0', name: 'Pattern 0', length: PMD_ROWS_PER_PATTERN,
        channels: [{
          id: 'channel-0', name: 'FM 1', muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
          rows: Array.from({ length: PMD_ROWS_PER_PATTERN }, emptyCell),
        }],
      }],
      instruments: [], songPositions: [0], songLength: 1, restartPosition: 0, numChannels: 1, initialSpeed: 6, initialBPM: 125,
      gridUnmatchedReason: 'this PMD song plays no notes',
    };
  }
  return {
    ...common,
    patterns: grid.patterns,
    instruments: grid.instruments.map((x, i) => toInstrument(file, x, i + 1)),
    songPositions: grid.patterns.map((_, i) => i), songLength: grid.patterns.length,
    restartPosition: grid.loopTick / grid.rowTicks / PMD_ROWS_PER_PATTERN,
    numChannels: grid.layout.numChannels, initialSpeed: grid.speed, initialBPM: grid.bpm,
    uadeVariableLayout: grid.layout,
  };
}
