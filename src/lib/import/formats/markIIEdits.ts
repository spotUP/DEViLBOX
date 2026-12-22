/**
 * markIIEdits.ts - writes the grid's edits into the steps of a Mark II module, in place.
 *
 * A sequence is written as the grid reads it: a blank step carries the note, sample and volume of the step before it on.
 * The file stores those bytes in every step, so an edited note is also written to the blank steps behind it (without that
 * the old note comes back one step later). A note typed on a blank step clears its keep-DMA bit, so the sample starts; a
 * removed note becomes a blank step. Flags (bit 7 of sample, note and volume, the rest of the parameter) and every byte
 * no edit reaches stay as they are. What a step has no place for comes back as a warning.
 */
import type { Pattern, TrackerCell } from '@/types';
import {
  buildMarkIIGrid, identifyMarkII, markIIPeriodCount, markIISamples, MARK_II_HOLD_NOTE, MARK_II_MAX_NOTE_BYTE,
} from './MarkIIParser';
import { EFFECT_SLOTS } from './paulRobothamGrid';

const STEP_BYTES = 4;
const VOLUME_BASE = 0x10;
const MAX_VOLUME = 64;

interface Stored { note: number; sample: number; volume: number; keep: boolean }

const sameNoteColumns = (a: TrackerCell, b: TrackerCell): boolean =>
  (a.note || 0) === (b.note || 0) && (a.instrument || 0) === (b.instrument || 0) && (a.volume || 0) === (b.volume || 0);
const sameEffects = (a: TrackerCell, b: TrackerCell): boolean =>
  EFFECT_SLOTS.every(([typ, value]) => (a[typ] ?? 0) === (b[typ] ?? 0) && (a[value] ?? 0) === (b[value] ?? 0));

export function applyMarkIIGridEdits(source: Uint8Array, edited: readonly Pattern[]): { data: Uint8Array; patched: number; warnings: string[] } {
  const data = source.slice();
  const warnings: string[] = [];
  const version = identifyMarkII(source);
  const grid = buildMarkIIGrid(source);
  if (!version || !grid) return { data, patched: 0, warnings: ['Mark II: the module could not be read; no edit was written'] };
  const periods = markIIPeriodCount(source, version);
  const samples = markIISamples(source, version);
  const sampleMask = version.masksSample ? 0x7f : 0xff;

  for (const [start, steps] of grid.sequences) {
    const plays = grid.plays.filter((p) => p.start === start);
    const refuse = (play: { row: number; channel: number }, step: number, reason: string): void => {
      warnings.push(`Mark II voice ${play.channel + 1}, pattern ${play.row}, row ${step}: ${reason}; it is not written`);
    };
    // The edits of all plays of the sequence, by step: every play shows the same stored step.
    const edits = new Map<number, { cell: TrackerCell; plays: typeof plays }>();
    for (const play of plays) {
      const before = grid.patterns[play.row].channels[play.channel].rows;
      const after = edited[play.row]?.channels[play.channel]?.rows;
      if (!after || after === before) continue;
      steps.forEach(({ cell: base }, step) => {
        const cell = after[step];
        if (!cell) return;
        if (!sameEffects(cell, before[step])) { refuse(play, step, 'the commands of this format cannot change'); return; }
        if (sameNoteColumns(cell, base)) return;
        const first = edits.get(step);
        if (!first) edits.set(step, { cell, plays: [play] });
        else if (sameNoteColumns(first.cell, cell)) first.plays.push(play);
        else refuse(play, step, 'another play of the same sequence holds another value');
      });
    }
    if (edits.size === 0) continue;

    let prior: Stored | null = null;
    steps.forEach(({ cell: base, plain }, step) => {
      const p = start + step * STEP_BYTES;
      const old: Stored = { note: source[p + 1], sample: source[p] & sampleMask, volume: source[p + 2] & 0x7f, keep: (source[p + 3] & 1) !== 0 };
      // Where the note byte before this step carries on: not from a slide, a hold or the step before the sequence.
      const carried = step > 0 && steps[step - 1].plain ? prior : null;

      /** The bytes a cell asks for, or why the step cannot hold them. */
      const encode = (cell: TrackerCell): Stored | string => {
        const note = cell.note || 0, instrument = cell.instrument || 0, volume = cell.volume || 0;
        const out: Stored = { ...old };
        if (volume === (base.volume || 0) && volume) out.volume = old.volume;
        else if (volume) {
          if (volume < VOLUME_BASE || volume > VOLUME_BASE + MAX_VOLUME) return 'the volume of a step is 0 to 64';
          out.volume = volume - VOLUME_BASE;
        } else if (prior) out.volume = prior.volume;
        else return 'the first step of a sequence needs a volume';

        const removed = note === 0 && base.note > 0;
        if (instrument && !(removed && instrument === base.instrument)) {
          if (plain && note === 0) return 'an instrument needs a note here';
          if (instrument - 1 !== old.sample && (instrument - 1 > sampleMask || !samples.has(instrument))) return `the song has no sample ${instrument}`;
          out.sample = instrument - 1;
        } else if (prior) out.sample = prior.sample;
        else return 'the first step of a sequence needs an instrument';

        if (!plain) return note ? 'this step slides or holds the note before it and has no note of its own' : out;
        if (note === 0) {
          if (!carried) return 'there is no note before this one that could carry on, so it cannot be removed';
          if (removed && old.keep) return 'the command on this step needs its note';
          return { ...out, note: carried.note, keep: true };
        }
        out.note = note - 1;
        if (base.note === 0) out.keep = false;
        if (out.note === old.note) return out;
        if (note < 1 || out.note > MARK_II_MAX_NOTE_BYTE) return 'the player has no such note';
        if (version.holdsNote && out.note === MARK_II_HOLD_NOTE) return 'the player reads this note as a command that holds the note before it';
        const sounds = (byte: number, transpose: number): boolean => ((byte + transpose) & 0xff) < periods;
        if (plays.some((x) => sounds(old.note, x.transpose) && !sounds(out.note, x.transpose))) return 'the note is outside the period table of the song';
        return out;
      };

      const edit = edits.get(step);
      let now = encode(edit?.cell ?? base);
      if (typeof now === 'string') {
        const reason = now;
        edit?.plays.forEach((play) => refuse(play, step, reason));
        now = encode(base);
      }
      if (typeof now === 'string') now = old; // an unedited cell always encodes; keep the stored bytes if not
      data[p] = (source[p] & ~sampleMask & 0xff) | now.sample;
      data[p + 1] = now.note;
      data[p + 2] = (source[p + 2] & 0x80) | now.volume;
      data[p + 3] = (source[p + 3] & 0xfe) | (now.keep ? 1 : 0);
      prior = now;
    });
  }
  return { data, patched: data.reduce((n, byte, i) => n + (byte !== source[i] ? 1 : 0), 0), warnings };
}
