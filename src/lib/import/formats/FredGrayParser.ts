/**
 * FredGrayParser.ts — Fred Gray detection and editable note grid.
 *
 * Detection (from eagleplayer.conf: FredGray  prefixes=gray):
 *   Magic: "FREDGRAY" (8 bytes) at byte offset 0x24 (36 decimal).
 *   Files are prefixed: gray.songname
 *
 * Grid: a Fred Gray module is a one-hunk executable whose track routines read one note byte per step from a table
 * (nuade fredgray.c track()). nuade's replayer walks the first subsong that plays (nw_fg_walk) and reports every table
 * byte it reads; each read is one cell, at the row of its tick. There is no editor (the notes are tables a compiled
 * driver reads, the track offsets are code operands), so docs/FORMAT_TYPED_NOTE_GRID.md does not apply: the cell shows
 * the note the byte sounds: the pitch of the Paula period the replayer sets for it (track offset, note mask and song
 * transpose applied; the walk reports it), raised by audibleShift for the length of the wave the voice loops (soundShift). The stored byte is that note minus the cell's shift (storeNote /
 * playedNote). Saving writes each edited cell's byte back in place, so an unedited save is the loaded file.
 */

import { createSamplerInstrument } from './AmigaUtils';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { fredGrayWalk, type FgSound, type FgWalk } from '@/engine/nuade/nuadeFredGrayWalk';
import { audibleShift } from '@/lib/amiga/audibleShift';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';

const MAGIC_OFFSET = 0x24; // 36
const MAGIC = 'FREDGRAY';
const MIN_FILE_SIZE = MAGIC_OFFSET + MAGIC.length; // 44

/**
 * Detect Fred Gray format.
 * Primary check: 8 bytes at offset 0x24 == "FREDGRAY".
 * Secondary check: prefix gray.* for files without the magic.
 */
export function isFredGrayFormat(
  buffer: ArrayBuffer | Uint8Array,
  filename?: string,
): boolean {
  const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  if (buf.length >= MIN_FILE_SIZE) {
    let match = true;
    for (let i = 0; i < MAGIC.length; i++) {
      if (buf[MAGIC_OFFSET + i] !== MAGIC.charCodeAt(i)) { match = false; break; }
    }
    if (match) return true;
  }

  // Prefix fallback
  if (!filename) return false;
  const base = (filename.split('/').pop() ?? filename).split('\\').pop()!.toLowerCase();
  return base.startsWith('gray.');
}

const ROWS = 64;
const MAX_SUBSONGS = 32;
const NOTE_OFF = 97;
const REST_BIT = 0x40;

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

/** The stored note of a byte (the replayer's note number before the track offset): 0 = no note, NOTE_OFF = a rest. */
function noteOfByte(byte: number, nibble: boolean, w: FgWalk): number {
  if (nibble) return byte & 0x0f;
  if (byte === 0) return 0;
  if (w.hasRest && (byte & REST_BIT)) return NOTE_OFF;
  return byte;
}

/** The stored byte for a typed note, over the stored byte; null when the byte has no room for it. */
function byteOfNote(note: number, stored: number, nibble: boolean, w: FgWalk): number | null {
  if (nibble) return note >= 0 && note <= 0x0f ? (stored & 0xf0) | note : null;
  if (note === 0) return 0;
  if (note === NOTE_OFF) return w.hasRest ? REST_BIT : null;
  if (note > 0xff || (w.hasRest && (note & REST_BIT))) return null;
  return note;
}

/** The longest loop heard as one cycle: every wave table entry is 16 bytes, the drums and the per-tick noise are longer. */
const LONGEST_CYCLE = 64;
/** Semitones a sound is heard above the name of its period; 0 for a sample. */
const soundShift = (sound: FgSound | undefined): number => (sound && sound.pcm.length <= LONGEST_CYCLE ? audibleShift(sound.pcm.length) : 0);

/** `waveNames` false: the names of songs saved before 2026-12-24, which left the wave length out (moduleNoteNames.ts). */
export async function parseFredGrayFile(buffer: ArrayBuffer, filename: string, waveNames = true): Promise<TrackerSong | null> {
  const buf = new Uint8Array(buffer);
  if (!isFredGrayFormat(buf, filename)) throw new Error('Not a Fred Gray module');

  // The first subsong that reads notes (eco.gray subsong 0 is a stub that ends at once).
  let walk: FgWalk | null = null;
  for (let s = 0; s < MAX_SUBSONGS; s++) {
    const w = await fredGrayWalk(buf, s);
    if (!w) break;
    if (w.events.length > 0) { walk = w; break; }
  }
  if (!walk) return null;
  const w = walk;

  // One row per replayer step: a tick at which any voice reads a note byte (stepRowClock.ts: 1 grid row = 1 song step).
  // The song speed is the most common step length; a step of another length carries a speed command (Fxx) on its row,
  // and the next row sets the speed back, so grid time equals audio time. A voice's first read at a tick is its cell.
  const ticks = [...new Set(w.events.map((e) => e.tick))].sort((a, b) => a - b);
  const rowOfTick = new Map(ticks.map((t, i) => [t, i]));
  const rowTicks = ticks.map((t, i) => (i + 1 < ticks.length ? ticks[i + 1] - t : 0));
  const tally = new Map<number, number>();
  for (const d of rowTicks) if (d > 0) tally.set(d, (tally.get(d) ?? 0) + 1);
  const speed = [...tally].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 6;
  const numChannels = Math.max(...w.events.map((e) => e.voice)) + 1;
  const numPatterns = Math.ceil(ticks.length / ROWS);
  // Counted in pitches: the grid's values skip 0 between b_1 (-1) and C-0 (1).
  const pitchOf = (note: number): number => noteValueToPitch(note) ?? note;
  // shift: grid note minus stored note at this cell (null when the replayer gives the note no period).
  const cells = new Map<number, { at: number; nibble: boolean; shift: number | null }>();
  const key = (pat: number, row: number, ch: number) => (pat * ROWS + row) * numChannels + ch;
  const patterns: Pattern[] = Array.from({ length: numPatterns }, (_, pat) => ({
    id: `pattern-${pat}`,
    name: `Pattern ${pat}`,
    length: ROWS,
    channels: Array.from({ length: numChannels }, (_, ch) => ({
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
  for (const e of w.events) {
    const r = rowOfTick.get(e.tick)!;
    const pat = Math.floor(r / ROWS), row = r % ROWS;
    if (cells.has(key(pat, row, e.voice))) continue;
    const stored = noteOfByte(e.byte, e.nibble, w);
    const base = stored === NOTE_OFF ? 0 : stored;
    const heard = e.period > 0 ? pitchToNoteValue(periodToPitch(e.period) + (waveNames ? soundShift(w.sounds[e.sound]) : 0)) : 0;
    // shortcut: a pitch below the grid's lowest note (eco.gray voice 3 byte 2, one semitone under c_1) shows its stored
    // byte and stores it back as typed; upgrade when the grid grows a lower octave.
    const shift = heard !== 0 ? pitchOf(heard) - base : base !== 0 ? 0 : null;
    cells.set(key(pat, row, e.voice), { at: e.at, nibble: e.nibble, shift });
    const cell = patterns[pat].channels[e.voice].rows[row];
    cell.note = stored === 0 || stored === NOTE_OFF || heard === 0 ? stored : heard;
    if (e.sound >= 0) cell.instrument = e.sound + 1;
  }

  // Speed commands on channel 1 (display only: playback is the replayer's own).
  let inForce = speed;
  rowTicks.forEach((d, r) => {
    if (d <= 0 || d === inForce || d > 0x1f) return;
    const cell = patterns[Math.floor(r / ROWS)].channels[0].rows[r % ROWS];
    cell.effTyp = 0x0f; cell.eff = d; inForce = d;
  });

  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^gray\./i, '').replace(/\.gray$/i, '') || baseName;
  // One Sampler per sound the voices play (wave table entries, the per-tick noise wave, samples), looped whole: the
  // replayer writes one (pointer, length) pair and the DMA repeats it. A key plays at the sound's envelope peak, the
  // loudest volume the replayer gives it (a sound never played above 0 keeps the full volume).
  const instruments: InstrumentConfig[] = w.sounds.length > 0
    ? w.sounds.map((snd, i) => {
      const inst = createSamplerInstrument(i + 1, '', snd.pcm, snd.volume || 64, 8287, 0, snd.pcm.length);
      const shift = waveNames ? soundShift(snd) : 0;
      if (shift && inst.metadata?.modPlayback) inst.metadata.modPlayback.relativeNote = -shift;
      return inst;
    })
    : [{ id: 1, name: '', type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 64, pan: 0 } as InstrumentConfig];
  const cellAt = (pat: number, row: number, ch: number) => cells.get(key(pat, row, ch));
  const nibbleAt = new Set([...cells.values()].filter((c) => c.nibble).map((c) => c.at));

  return {
    name: `${moduleName} [Fred Gray]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: patterns.map((_, i) => i),
    songLength: numPatterns,
    restartPosition: 0,
    numChannels,
    initialSpeed: speed,
    initialBPM: 125,
    linearPeriods: false,
    // The playhead counts the player's interrupts; the walk's ticks are the same interrupts (tick 0 = the first), so
    // row 0 plays at the walk tick of its first note read.
    uadePlayerTickGrid: true,
    uadePlayerFirstTick: ticks[0],
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'fredGray',
      patternDataFileOffset: 0,
      bytesPerCell: 1,
      rowsPerPattern: ROWS,
      numChannels,
      numPatterns,
      moduleSize: buffer.byteLength,
      getCellFileOffset: (pat, row, ch) => cellAt(pat, row, ch)?.at ?? -1,
      encodeOverStored: true,
      // shortcut: a note the byte has no room for keeps the stored byte; upgrade when the exporter reports refused notes.
      encodeCell: (cell, stored, ch, pat, row) => {
        const s = stored?.[0] ?? 0;
        const nibble = ch !== undefined && pat !== undefined && row !== undefined ? cellAt(pat, row, ch)?.nibble ?? false : false;
        return Uint8Array.of(byteOfNote(cell.note ?? 0, s, nibble, w) ?? s);
      },
      // A nibble cell keeps its note in the low four bits; the chip RAM reader decodes by file offset.
      decodeCell: (bytes, at) => ({ ...emptyCell(), note: noteOfByte(bytes[0], at !== undefined && nibbleAt.has(at), w) }),
      // Grid note = stored note + the cell's shift; a note the byte has no room for is refused.
      storeNote: (pat, row, ch, gridNote) => {
        const c = cellAt(pat, row, ch);
        if (!c || c.shift === null) return null;
        const note = pitchOf(gridNote) - c.shift;
        const max = c.nibble ? 0x0f : Math.min(0xff, w.noteMask);
        return note >= 1 && note <= max && !(!c.nibble && w.hasRest && (note & REST_BIT)) ? { note } : null;
      },
      playedNote: (pat, row, ch, stored) => {
        const c = cellAt(pat, row, ch);
        return c && c.shift !== null && (stored.note ?? 0) > 0 ? pitchToNoteValue((stored.note ?? 0) + c.shift) || null : null;
      },
      // A table byte is read at every step that replays it.
      propagateSharedCells: true,
    } satisfies UADEPatternLayout,
  };
}
