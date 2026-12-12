/**
 * FCBSIParser.ts - Future Composer BSI ("FUCO") editable note grid.
 *
 * Layout (thoughts/shared/research/2026-12-12-fc-bsi-format.md, from nuade fcbsi.c): "FUCO", four 256-byte voice
 * sequences, 64 patterns of 256 bytes, the instrument table and the samples. A pattern byte below 0x30 is a note.
 *
 * Grid: nuade's replayer walks the song (nw_fcbsi_walk) and reports every sequencer step and every note byte a voice
 * starts. Grid time equals audio time at ONE row speed: 6 ticks (owner rule 2026-12-12, "fixed 6 ticks + EDx"). Each note
 * sits on the row its tick falls in with a note delay (EDx) of its offset into the row; silence is empty rows. No Fxx:
 * the playhead's tick follow ignores it, and the row clock already counts step lengths in ticks. The cell shows the note the byte plays (periodToGridNote of byte + sequence transpose); the
 * stored note is byte + 1 (byte 0 is a note). Saving writes each edited cell's byte back in place, so an unedited save
 * is the loaded file. Playback stays on the replayer (UADE / nuade), never this grid.
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { fcBsiWalk } from '@/engine/nuade/nuadeFcBsiWalk';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { makeRowClock, setNoteDelay } from './stepRowClock';
import { createSamplerInstrument } from './AmigaUtils';

const ROWS = 64;
const CHANNELS = 4;
const NOTE_BYTES = 0x30;
const MAX_INDEX = 83; // fcbsi_periods has 84 entries; byte + transpose must stay inside

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

export function isFCBSIFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return b.length >= 4 && b[0] === 0x46 && b[1] === 0x55 && b[2] === 0x43 && b[3] === 0x4f; // "FUCO"
}

export async function parseFCBSIFile(buffer: ArrayBuffer, filename: string): Promise<TrackerSong | null> {
  const buf = new Uint8Array(buffer);
  if (!isFCBSIFormat(buf)) throw new Error('Not a Future Composer BSI module');
  const w = await fcBsiWalk(buf);
  if (!w || w.steps.length === 0) return null;

  const first = w.steps[0].tick;
  const last = w.steps[w.steps.length - 1];
  const endTick = last.tick + last.ticks - first;
  // Fixed 6 ticks a row (owner rule 2026-12-12); a note between rows carries EDx (ED1..ED5) for its offset.
  const speed = 6;
  const clock = makeRowClock([{ tick: 0, speed }]);
  const numPatterns = Math.ceil(clock.rowsForTicks(endTick) / ROWS);
  // shift: grid note minus stored note (byte + 1); maxStored: the highest stored note the transpose leaves room for.
  const cells = new Map<number, { at: number; shift: number | null; maxStored: number }>();
  const key = (pat: number, row: number, ch: number) => (pat * ROWS + row) * CHANNELS + ch;
  const patterns: Pattern[] = Array.from({ length: numPatterns }, (_, pat) => ({
    id: `pattern-${pat}`,
    name: `Pattern ${pat}`,
    length: ROWS,
    channels: Array.from({ length: CHANNELS }, (_, ch) => ({
      id: `channel-${ch}`,
      name: `Channel ${ch + 1}`,
      muted: false,
      solo: false,
      collapsed: false,
      volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50,
      instrumentId: null,
      color: null,
      rows: Array.from({ length: ROWS }, emptyCell),
    })),
  }));
  for (const e of w.notes) {
    const { row: r, offset } = clock.tickToRow(e.tick - first);
    const pat = Math.floor(r / ROWS), row = r % ROWS;
    if (cells.has(key(pat, row, e.voice))) continue; // a step shorter than the row: the voice's first note keeps the cell
    const stored = e.byte + 1;
    const heard = periodToGridNote(e.period);
    const shift = heard !== 0 ? heard - stored : null;
    cells.set(key(pat, row, e.voice), { at: e.at, shift, maxStored: Math.min(NOTE_BYTES, MAX_INDEX - e.transpose + 1) });
    const cell = patterns[pat].channels[e.voice].rows[row];
    cell.note = heard !== 0 ? heard : stored;
    cell.instrument = e.instrument + 1; // display only: the instrument is its own pattern byte
    setNoteDelay(cell, offset);
  }

  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^bsi\./i, '').replace(/\.(bsi|bfc)$/i, '') || baseName;
  // Each instrument is a plain sample (fcbsi_instrument_pcm), so a sampler plays it from the keyboard too.
  const instruments: InstrumentConfig[] = Array.from({ length: Math.max(1, ...w.notes.map((e) => e.instrument + 1)) }, (_, i) => {
    const s = w.samples[i];
    if (!s) return { id: i + 1, name: '', type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 64, pan: 0 } as InstrumentConfig;
    const loopEnd = s.loopLength > 0 ? s.loopStart + s.loopLength : 0;
    // 8287 Hz: the Amiga C-3 rate the grid's period notes (periodToGridNote) are measured against.
    return createSamplerInstrument(i + 1, '', buf.slice(s.at, s.at + s.length), 64, 8287, s.loopLength > 0 ? s.loopStart : 0, loopEnd);
  });
  const cellAt = (pat: number, row: number, ch: number) => cells.get(key(pat, row, ch));

  return {
    name: `${moduleName} [Future Composer BSI]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: patterns.map((_, i) => i),
    songLength: numPatterns,
    restartPosition: 0,
    numChannels: CHANNELS,
    initialSpeed: speed,
    initialBPM: 125,
    linearPeriods: false,
    uadePlayerTickGrid: true,
    uadePlayerFirstTick: first,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'fcBsi',
      patternDataFileOffset: 0,
      bytesPerCell: 1,
      rowsPerPattern: ROWS,
      numChannels: CHANNELS,
      numPatterns,
      moduleSize: buffer.byteLength,
      getCellFileOffset: (pat, row, ch) => cellAt(pat, row, ch)?.at ?? -1,
      encodeOverStored: true,
      // shortcut: a note the byte has no room for (and note removal: the byte stream has no empty step) keeps the
      // stored byte; upgrade when the writer re-encodes patterns.
      encodeCell: (cell, stored) => {
        const s = stored?.[0] ?? 0;
        const n = cell.note ?? 0;
        return Uint8Array.of(n >= 1 && n <= NOTE_BYTES ? n - 1 : s);
      },
      decodeCell: (bytes) => ({ ...emptyCell(), note: bytes[0] < NOTE_BYTES ? bytes[0] + 1 : 0 }),
      // Grid note = stored note + the cell's shift; byte + transpose must stay inside the period table.
      storeNote: (pat, row, ch, gridNote) => {
        const c = cellAt(pat, row, ch);
        if (!c || c.shift === null) return null;
        const note = gridNote - c.shift;
        return note >= 1 && note <= c.maxStored ? { note } : null;
      },
      playedNote: (pat, row, ch, stored) => {
        const c = cellAt(pat, row, ch);
        return c && c.shift !== null && (stored.note ?? 0) > 0 ? (stored.note ?? 0) + c.shift : null;
      },
      // A pattern byte plays at every step that replays the pattern.
      propagateSharedCells: true,
    } satisfies UADEPatternLayout,
  };
}
