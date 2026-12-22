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
import { fcBsiWalkIn } from '@/engine/nuade/nuadeFcBsiWalk';
import type { NuadeModule } from '@/engine/nuade/nuadeModule';
import { nuadeImportModule } from '@/engine/nuade/nuadeProbe';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { makeRowClock, setNoteDelay } from './stepRowClock';
import { createSamplerInstrument } from './AmigaUtils';

const ROWS = 64;
const CHANNELS = 4;
const NOTE_BYTES = 0x30;
const MAX_INDEX = 83; // fcbsi_periods has 84 entries; byte + transpose must stay inside
const PATTERN_OFFSET = 4 + 4 * 256; // "FUCO" + four voice sequences
const PATTERN_BYTES = 256;
const END = 0xff; // pattern end byte; position 0xFF also ends the pattern (fcbsi.c)

/** The notes of one pattern's bytes as fcbsi.c reads them: each lasts the duration (0x80-0xBF) in force at its fetch. */
function decodeFcBsiPattern(buf: Uint8Array, base: number, entryD: number) {
  const notes: { pos: number; start: number; d: number }[] = [];
  let d = entryD, start = 0, pos = 0;
  for (; pos < END && buf[base + pos] !== END; pos++) {
    const b = buf[base + pos];
    if (b < NOTE_BYTES) { notes.push({ pos, start, d }); start += d; }
    else if (b >= 0x80 && b < 0xc0) d = (b & 0x3f) || 64;
  }
  return { notes, end: pos };
}

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

export function isFCBSIFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return b.length >= 4 && b[0] === 0x46 && b[1] === 0x55 && b[2] === 0x43 && b[3] === 0x4f; // "FUCO"
}

export async function parseFCBSIFile(buffer: ArrayBuffer, filename: string): Promise<TrackerSong | null> {
  if (!isFCBSIFormat(new Uint8Array(buffer))) throw new Error('Not a Future Composer BSI module');
  return readFcBsi(await nuadeImportModule(), buffer, filename);
}

function readFcBsi(nuade: NuadeModule, buffer: ArrayBuffer, filename: string): TrackerSong | null {
  const buf = new Uint8Array(buffer);
  const w = fcBsiWalkIn(nuade, buf);
  if (!w || w.steps.length === 0) return null;

  const first = w.steps[0].tick;
  const last = w.steps[w.steps.length - 1];
  const endTick = last.tick + last.ticks - first;
  // Fixed 6 ticks a row (owner rule 2026-12-12); a note between rows carries EDx (ED1..ED5) for its offset.
  const speed = 6;
  const clock = makeRowClock([{ tick: 0, speed }]);
  const numPatterns = Math.ceil(clock.rowsForTicks(endTick) / ROWS);
  // shift: grid note minus stored note (byte + 1); maxStored: the highest stored note the transpose leaves room for.
  const cells = new Map<number, { at: number; shift: number | null; maxStored: number; sounds: boolean }>();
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
    // Steps shorter than the row put several notes of a voice in one cell: the first one heard keeps it. The replayer
    // starts nothing for a note on an empty instrument (fcbsi_start_note: length 0), so such a note gives way.
    const sounds = !!w.samples[e.instrument];
    const taken = cells.get(key(pat, row, e.voice));
    if (taken && (taken.sounds || !sounds)) continue;
    const stored = e.byte + 1;
    const heard = periodToGridNote(e.period);
    const shift = heard !== 0 ? heard - stored : null;
    cells.set(key(pat, row, e.voice), { at: e.at, shift, maxStored: Math.min(NOTE_BYTES, MAX_INDEX - e.transpose + 1), sounds });
    const cell = patterns[pat].channels[e.voice].rows[row] = emptyCell();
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

  // Insert plan (thoughts/shared/research/2026-12-13-fcbsi-add-on-empty-row.md): a note on an empty row splits the note
  // the voice holds there. The held note's D steps become k + (D-k): `0x80|k, held, 0x80|(D-k), new, 0x80|D`. The last
  // byte restores D, so later notes and later patterns keep their timing. Steps are counted from the walk, per voice.
  const stepTicks = w.steps.map((s) => s.tick);
  const stepIndex = (tick: number) => {
    let lo = 0, hi = stepTicks.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (stepTicks[mid] <= tick) lo = mid; else hi = mid - 1; }
    return lo;
  };
  interface VoiceNote { tick: number; pat: number; playStart: number; shift: number | null; maxStored: number }
  const voiceNotes: VoiceNote[][] = Array.from({ length: CHANNELS }, () => []);
  // Per file pattern: the duration in force when a play of it starts, or null when plays disagree (insert refused).
  const entryD = new Map<number, number | null>();
  for (let v = 0; v < CHANNELS; v++) {
    const own = w.notes.filter((e) => e.voice === v);
    let playStart = -1, prevAt = -1, prevPat = -1;
    own.forEach((e, i) => {
      const pat = (e.at - PATTERN_OFFSET) >> 8;
      if (pat !== prevPat || e.at <= prevAt) {
        playStart = e.tick; // the first note of a play starts at the play's first step
        const next = own[i + 1];
        if (next) {
          const d = stepIndex(next.tick) - stepIndex(e.tick);
          const known = entryD.get(pat);
          entryD.set(pat, known === undefined || known === d ? d : null);
        }
      }
      prevAt = e.at; prevPat = pat;
      const heard = periodToGridNote(e.period);
      voiceNotes[v].push({ tick: e.tick, pat, playStart, shift: heard !== 0 ? heard - (e.byte + 1) : null,
        maxStored: Math.min(NOTE_BYTES, MAX_INDEX - e.transpose + 1) });
    });
  }
  const insertNote = (bytes: Uint8Array, pat: number, row: number, ch: number, cell: TrackerCell): Uint8Array | null => {
    const from = first + (pat * ROWS + row) * speed;
    const target = stepTicks.find((t) => t >= from && t < from + speed);
    if (target === undefined) return null;
    const held = voiceNotes[ch].filter((n) => n.tick < target).pop();
    if (!held || held.shift === null) return null;
    const d0 = entryD.get(held.pat);
    if (d0 === undefined || d0 === null) return null; // plays of this pattern enter with different durations
    const note = (cell.note ?? 0) - held.shift;
    if (note < 1 || note > held.maxStored) return null;
    const t = stepIndex(target) - stepIndex(held.playStart);
    const base = PATTERN_OFFSET + held.pat * PATTERN_BYTES;
    const { notes, end } = decodeFcBsiPattern(bytes, base, d0);
    const split = notes.find((n) => n.start < t && t < n.start + n.d);
    // shortcut: no room for 4 more bytes (or no terminator) refuses the insert; upgrade by moving the pattern to a free slot.
    if (!split || end >= END || end + 4 > END) return null;
    const k = t - split.start;
    const out = bytes.slice();
    const p = base + split.pos;
    out.set(bytes.subarray(p + 1, base + end), p + 5);
    out.set([0x80 | k, bytes[p], 0x80 | ((split.d - k) & 0x3f), note - 1, 0x80 | (split.d & 0x3f)], p);
    out[base + end + 4] = END;
    return out;
  };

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
      insertNote,
      // An inserted note moves the bytes behind it in its pattern: a live edit reads the offsets of the module that plays.
      relayout: (module) => readFcBsi(nuade, new Uint8Array(module).buffer, filename)?.uadePatternLayout,
    } satisfies UADEPatternLayout,
  };
}
