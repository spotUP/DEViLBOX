/**
 * Pure planners: turn a progression + rhythm into the cells one write mode would write.
 * No store access. A mode that cannot work says why in one line; it never falls back silently.
 */
import { getPresetById } from '@/constants/arpeggioPresets';
import type { NoteColumnCell } from '@/lib/tracker/noteColumns';
import { EMPTY_CELL, type TrackerCell } from '@/types/tracker';
import { chordColumnsPatch } from './noteColumnChord';
import { progressionRows, voiceProgression, type Progression, type Rhythm, type VoicedChord } from './theory';

export type WriteMode = 'channels' | 'bakedSample' | 'arpeggioEffect' | 'noteColumns';

export const WRITE_MODES: WriteMode[] = ['channels', 'bakedSample', 'arpeggioEffect', 'noteColumns'];

export const WRITE_MODE_LABELS: Record<WriteMode, string> = {
  channels: 'One Note Per Channel',
  bakedSample: 'Baked Chord Sample',
  arpeggioEffect: 'Arpeggio Effect',
  noteColumns: 'Note Columns',
};

/** What the current format can do. The dialog fills this from the song / editor state. */
export interface FormatFacts {
  /** Channels can show more than one note column. */
  noteColumns: boolean;
  /** Effect 0xy plays an arpeggio. */
  arpeggioEffect: boolean;
  /** The chosen instrument is a sample (Bake Chord needs a synth). */
  instrumentIsSample: boolean;
}

export type CellLike = Pick<Partial<TrackerCell>, 'note' | 'instrument' | 'volume' | 'effTyp' | 'eff' | 'effTyp2' | 'eff2' | 'extraNotes'>;

export interface PatternSnapshot {
  /** Rows in the target pattern. */
  rows: number;
  /** Every channel of the pattern, in order. */
  channels: Array<{ rows: readonly CellLike[]; noteCols?: number }>;
  facts: FormatFacts;
}

export interface PlanInput {
  progression: Progression;
  rhythm: Rhythm;
  startRow: number;
  startChannel: number;
  /** Instrument number written into every note (one instrument for the whole progression). */
  instrument: number;
  snapshot: PatternSnapshot;
}

export interface CellWrite {
  channel: number;
  row: number;
  /** Full replacement for the cell's note / instrument / volume / effect / note-column fields. */
  cell: Partial<TrackerCell>;
  /** Mode bakedSample: index into `bakes`; apply puts the baked instrument number here. */
  bakeIndex?: number;
}

export interface BakeRequest {
  notes: number[];
  /** Chord short name for the instrument name, e.g. "m7" or "Maj". */
  chordShort: string;
  rootNote: number;
}

export type ChordPlan =
  | { available: false; mode: WriteMode; reason: string }
  | {
    available: true;
    mode: WriteMode;
    /** Undo label. */
    label: string;
    writes: CellWrite[];
    channels: number[];
    startRow: number;
    /** Exclusive. */
    endRow: number;
    /** Non-empty cells in the region that the write replaces. */
    replacedCount: number;
    instrument: number;
    bakes: BakeRequest[];
    /** Mode noteColumns: columns each target channel must show. */
    noteColumnsNeeded?: number;
  };

const NOTE_OFF = 97;
const BAKED_NOTE = 49; // C-4: the baked sample's base note

/** Fields a write clears, so every target cell ends up holding only what the plan writes. */
const CLEARED: Partial<TrackerCell> = { ...EMPTY_CELL, extraNotes: undefined };

function isEmpty(c: CellLike | undefined): boolean {
  if (!c) return true;
  return !c.note && !c.instrument && !c.volume && !c.effTyp && !c.eff && !c.effTyp2 && !c.eff2
    && !(c.extraNotes ?? []).some((x) => !!x.note);
}

/** Rows (relative to the slot start) where the rhythm hits, and the arpeggio step index for each. */
function hitRows(rhythm: Rhythm, length: number): number[] {
  const step = rhythm.kind === 'retrigger' ? rhythm.everyRows : rhythm.kind === 'arpeggio' ? rhythm.stepRows : length;
  const out: number[] = [];
  for (let r = 0; r < length; r += Math.max(1, step)) out.push(r);
  return out;
}

/** The note sequence an arpeggio rhythm cycles through for one chord. */
function arpSequence(rhythm: Extract<Rhythm, { kind: 'arpeggio' }>, notes: number[]): number[] {
  const preset = rhythm.presetId ? getPresetById(rhythm.presetId) : undefined;
  const seq = preset
    ? preset.steps.map((s) => notes[0] + s.noteOffset).filter((n) => n >= 1 && n <= 96)
    : [...notes];
  return rhythm.direction === 'down' ? seq.reverse() : seq;
}

function chordShortOf(v: VoicedChord): string {
  return v.chord.short || 'Maj';
}

function rhythmIsValid(rhythm: Rhythm): string | null {
  if (rhythm.kind === 'retrigger' && !(rhythm.everyRows >= 1)) return 'Re-hit needs a step of at least 1 row';
  if (rhythm.kind === 'arpeggio' && !(rhythm.stepRows >= 1)) return 'Arpeggio needs a step of at least 1 row';
  return null;
}

export function planChordProgression(mode: WriteMode, input: PlanInput): ChordPlan {
  const { progression, rhythm, startRow, startChannel, instrument, snapshot } = input;
  const no = (reason: string): ChordPlan => ({ available: false, mode, reason });

  if (progression.slots.length === 0) return no('The progression has no chords');
  if (progression.slots.some((s) => !(s.rows >= 1))) return no('Every chord needs a length of at least 1 row');
  const badRhythm = rhythmIsValid(rhythm);
  if (badRhythm) return no(badRhythm);
  const total = progressionRows(progression);
  const left = snapshot.rows - startRow;
  if (total > left) return no(`Progression needs ${total} rows, ${left} left from row ${startRow}`);

  let voiced: VoicedChord[];
  try {
    voiced = voiceProgression(progression);
  } catch (e) {
    return no(e instanceof Error ? e.message : 'The progression has an invalid chord');
  }
  const maxNotes = Math.max(...voiced.map((v) => v.notes.length));
  const arp = rhythm.kind === 'arpeggio' ? rhythm : null;

  // Mode-specific checks.
  if (mode === 'bakedSample') {
    if (arp) return no('A baked chord sample plays the whole chord: pick Sustained or Re-hit');
    if (snapshot.facts.instrumentIsSample) return no('Bake Chord needs a synth instrument, this one is a sample');
  }
  if (mode === 'arpeggioEffect') {
    if (!snapshot.facts.arpeggioEffect) return no('This format has no 0xy arpeggio effect');
    if (arp) return no('The arpeggio effect is the arpeggio: pick Sustained or Re-hit');
    const big = voiced.find((v) => v.notes.length > 3);
    if (big) return no(`The arpeggio effect plays at most 3 notes, ${big.label} has ${big.notes.length}`);
    const wide = voiced.find((v) => v.notes[v.notes.length - 1] - v.notes[0] > 15);
    if (wide) return no(`The arpeggio effect reaches 15 semitones, ${wide.label} spans ${wide.notes[wide.notes.length - 1] - wide.notes[0]}`);
  }
  if (mode === 'noteColumns') {
    if (!snapshot.facts.noteColumns) return no('This format has no note columns');
    if (arp) return no('An arpeggio plays one note at a time: use One Note Per Channel');
  }

  const channelCount = mode === 'channels' && !arp ? maxNotes : 1;
  const free = snapshot.channels.length - startChannel;
  if (channelCount > free) return no(`Needs ${channelCount} channel${channelCount === 1 ? '' : 's'}, ${free} free`);
  const channels = Array.from({ length: channelCount }, (_, i) => startChannel + i);

  // Clear the whole region first; later writes to the same cell merge over the cleared cell.
  const cells = new Map<string, CellWrite>();
  const put = (channel: number, row: number, cell: Partial<TrackerCell>, bakeIndex?: number) => {
    const key = `${channel}:${row}`;
    const prev = cells.get(key);
    cells.set(key, { channel, row, cell: { ...(prev?.cell ?? CLEARED), ...cell }, bakeIndex: bakeIndex ?? prev?.bakeIndex });
  };
  let replacedCount = 0;
  for (const ch of channels) {
    for (let r = startRow; r < startRow + total; r++) {
      if (!isEmpty(snapshot.channels[ch].rows[r])) replacedCount++;
      put(ch, r, {});
    }
  }

  const bakes: BakeRequest[] = [];
  let sounding = 0; // voices / columns left ringing by the previous chord
  let row = startRow;
  for (const v of voiced) {
    const length = progression.slots[v.slotIndex].rows;
    const hits = hitRows(rhythm, length);
    if (mode === 'channels' && arp) {
      const seq = arpSequence(arp, v.notes);
      hits.forEach((h, i) => put(channels[0], row + h, { note: seq[i % seq.length], instrument }));
    } else if (mode === 'channels') {
      for (const h of hits) v.notes.forEach((note, i) => put(channels[i], row + h, { note, instrument }));
      for (let i = v.notes.length; i < sounding; i++) put(channels[i], row, { note: NOTE_OFF });
      sounding = v.notes.length;
    } else if (mode === 'bakedSample') {
      let bakeIndex = bakes.findIndex((b) => b.notes.join() === v.notes.join());
      if (bakeIndex < 0) bakeIndex = bakes.push({ notes: v.notes, chordShort: chordShortOf(v), rootNote: v.rootNote }) - 1;
      for (const h of hits) put(channels[0], row + h, { note: BAKED_NOTE, instrument: 0 }, bakeIndex);
    } else if (mode === 'arpeggioEffect') {
      const x = (v.notes[1] ?? v.notes[0]) - v.notes[0];
      const y = (v.notes[2] ?? v.notes[0]) - v.notes[0];
      for (const h of hits) put(channels[0], row + h, { note: v.notes[0], instrument });
      for (let r = 0; r < length; r++) put(channels[0], row + r, { effTyp: 0, eff: (x << 4) | y });
    } else {
      for (const h of hits) {
        const patch = chordColumnsPatch(v.notes, instrument);
        const extraNotes: NoteColumnCell[] = [...patch.extraNotes];
        // Columns the previous chord used but this one does not: stop them.
        for (let i = v.notes.length; i < sounding && h === 0; i++) extraNotes[i - 1] = { note: NOTE_OFF };
        put(channels[0], row + h, { note: patch.note, instrument, extraNotes });
      }
      sounding = v.notes.length;
    }
    row += length;
  }

  // The last chord ends with the progression: note-off on the row after it (writeToPattern /
  // PianoRoll convention), else sustained instruments ring on. Never over a note already there.
  // Progression fills the pattern (the default): the off goes on its own last row instead, so the
  // last chord loses one row but still ends. A note starting on that row keeps it (shortcut: that
  // voice then rings into the next pattern; upgrade by writing row 0 of the next pattern in order).
  const endRow = startRow + total;
  const offRow = endRow < snapshot.rows ? endRow : endRow - 1;
  for (const ch of channels) {
    const old = offRow === endRow ? snapshot.channels[ch].rows[endRow] ?? {} : cells.get(`${ch}:${offRow}`)?.cell ?? {};
    const cell: Partial<TrackerCell> = { ...old, note: old.note ? old.note : NOTE_OFF };
    if (mode === 'noteColumns') {
      const extra: NoteColumnCell[] = [...(old.extraNotes ?? [])];
      for (let i = 1; i < sounding; i++) if (!extra[i - 1]?.note) extra[i - 1] = { ...extra[i - 1], note: NOTE_OFF };
      cell.extraNotes = extra;
    }
    cells.set(`${ch}:${offRow}`, { channel: ch, row: offRow, cell, bakeIndex: cells.get(`${ch}:${offRow}`)?.bakeIndex });
  }

  return {
    available: true,
    mode,
    label: `Chord Progression (${WRITE_MODE_LABELS[mode]})`,
    writes: [...cells.values()],
    channels,
    startRow,
    endRow: startRow + total,
    replacedCount,
    instrument,
    bakes,
    noteColumnsNeeded: mode === 'noteColumns' ? maxNotes : undefined,
  };
}

/** Plan every write mode at once, so the dialog can show each one's availability and reason. */
export function planAllModes(input: PlanInput): Record<WriteMode, ChordPlan> {
  return Object.fromEntries(WRITE_MODES.map((m) => [m, planChordProgression(m, input)])) as Record<WriteMode, ChordPlan>;
}


/** One sounding event of the progression, for the dialog's Play loop: notes start at `row` and last `rows`. */
export interface PreviewHit {
  row: number;
  notes: number[];
  rows: number;
}

/** The hits the chosen rhythm plays, in progression rows. Same timing as the planners; writes nothing. */
export function progressionPreviewHits(progression: Progression, rhythm: Rhythm): PreviewHit[] {
  const voiced = voiceProgression(progression);
  const out: PreviewHit[] = [];
  let slotStart = 0;
  voiced.forEach((v, i) => {
    const length = Math.max(1, progression.slots[i].rows);
    const hits = hitRows(rhythm, length);
    const seq = rhythm.kind === 'arpeggio' ? arpSequence(rhythm, v.notes) : [];
    hits.forEach((r, k) => {
      const next = hits[k + 1] ?? length;
      const notes = rhythm.kind === 'arpeggio' ? (seq.length ? [seq[k % seq.length]] : []) : v.notes;
      if (notes.length) out.push({ row: slotStart + r, notes, rows: next - r });
    });
    slotStart += length;
  });
  return out;
}

/**
 * What the format can do, from the editor mode and the chosen instrument. Shortcut: classic editor =
 * XM-style grid with note columns and 0xy; other editors get neither until formats declare it.
 * One source for the Chord Progression dialog and the MCP build_chord_progression tool.
 */
export function chordFormatFacts(editorMode: string, instrument: { synthType: string }): FormatFacts {
  return {
    noteColumns: editorMode === 'classic',
    arpeggioEffect: editorMode === 'classic',
    instrumentIsSample: instrument.synthType === 'Sampler',
  };
}

/** Rows each of `count` chords gets when they share the rest of the pattern from `startRow`. */
export function rowsPerChordFor(patternRows: number, startRow: number, count: number): number {
  const rowsLeft = Math.max(1, patternRows - startRow);
  return Math.max(1, Math.floor(rowsLeft / Math.max(1, count)));
}

/** Snapshot of a tracker pattern for the planners. */
export function patternSnapshot(
  pattern: { length: number; channels: Array<{ rows: readonly CellLike[]; channelMeta?: { noteCols?: number } }> },
  facts: FormatFacts,
): PatternSnapshot {
  return {
    rows: pattern.length,
    channels: pattern.channels.map((c) => ({ rows: c.rows, noteCols: c.channelMeta?.noteCols })),
    facts,
  };
}
