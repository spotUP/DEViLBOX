/**
 * tingTranspose.ts - transpose of an Up Rough Ting note. Its cell note names a pad and effect K the key the pad plays at,
 * so transpose moves K and never the note. Every transpose of the pattern grid asks here first.
 */
import type { ChannelData, TrackerCell } from '@typedefs';
import { TING_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { noteValueToMidi } from '@/lib/tracker/noteValue';
import { UP_ROUGH_TING_BLOCKS, UP_ROUGH_TING_FIRST_NOTE } from '@engine/upRoughTing/upRoughTingParams';
import { tingValue } from '@engine/upRoughTing/upRoughTingKit';
import { useInstrumentStore } from '../useInstrumentStore';

const COLUMNS = [
  ['effTyp', 'eff'], ['effTyp2', 'eff2'], ['effTyp3', 'eff3'], ['effTyp4', 'eff4'],
  ['effTyp5', 'eff5'], ['effTyp6', 'eff6'], ['effTyp7', 'eff7'], ['effTyp8', 'eff8'],
] as const;
const KEY_MAX = 127;

/**
 * What transpose writes into the note cell at `row`: K moved, or a new K from the root note of the pad. Null: no Ting note,
 * the caller moves the note. An empty patch: a Ting note with no room for K, or no pad; it stays as it is.
 * shortcut: a note without an instrument number looks up to the top of its pattern only, extend when a Ting note is reported to move its pad
 * shortcut: K takes the first free effect column, which the grid may not show when the first ones are in use
 */
export function tingTransposePatch(channel: Pick<ChannelData, 'rows'>, row: number, semitones: number): Partial<TrackerCell> | null {
  const cell = channel.rows[row];
  let above = row;
  while (above > 0 && !channel.rows[above].instrument) above--;
  const id = channel.rows[above].instrument;
  const instrument = id ? useInstrumentStore.getState().instruments.find((i) => i.id === id) : undefined;
  const key = COLUMNS.find(([typ]) => cell[typ] === TING_FX.key);
  // K belongs to Ting alone, so a note that has it is one even when no instrument number is found
  if (instrument ? instrument.synthType !== 'UpRoughTing' : !key) return null;

  const column = key ?? COLUMNS.find(([typ, eff]) => !cell[typ] && !cell[eff]);
  const pad = (noteValueToMidi(cell.note) ?? -1) - UP_ROUGH_TING_FIRST_NOTE;
  if (!column || !semitones || pad < 0 || pad >= UP_ROUGH_TING_BLOCKS.pad) return {};
  const from = key ? cell[key[1]] ?? 0 : tingValue(instrument?.upRoughTing ?? {}, 'pad', pad, 'rootNote');
  return { [column[0]]: TING_FX.key, [column[1]]: Math.min(KEY_MAX, Math.max(0, from + semitones)) };
}
