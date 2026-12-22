/**
 * Hover text for a SunVox event's two effect columns, CCEE and XXYY. The two columns are one command:
 * CC is a controller of the module, EE an effect, XXYY the value both use. Names and meanings are those of
 * SunVox's own player (third-party/sunvox_sources-master/sunvox_engine/sunvox_engine.cpp, the controller
 * block and the effect switch after it). An effect that source does not handle is shown as not described.
 */
import type { EffectCellDescription } from '@/utils/effectCellDescription';

const hex = (n: number, digits: number) => n.toString(16).toUpperCase().padStart(digits, '0');

const EFFECTS: Record<number, [name: string, meaning: string, value: (v: number) => string]> = {
  0x01: ['Pitch Slide Up', 'Slides the pitch up on every tick.', (v) => (v ? `Speed ${v}` : 'Speed of the last slide')],
  0x02: ['Pitch Slide Down', 'Slides the pitch down on every tick.', (v) => (v ? `Speed ${v}` : 'Speed of the last slide')],
  0x03: ['Slide To Note', 'Slides the pitch to the note of this row.', (v) => (v ? `Speed ${v}` : 'Speed of the last slide')],
  0x08: ['Arpeggio', 'Cycles through the note, the note plus XX and the note plus YY, one per tick.', (v) => `+${v >> 8} and +${v & 0xff} semitones`],
  0x09: ['Sample Offset', 'Starts the sample from this position.', (v) => `Frame ${v * 256}`],
  // The player reads XX first and lets YY replace it.
  0x0a: ['Velocity Slide', 'Changes the velocity on every tick: XX up, YY down.', (v) => (v & 0xff ? `Down ${v & 0xff}` : `Up ${v >> 8}`)],
  0x0f: ['Speed / Tempo', 'Below 20 hexadecimal sets the ticks per line, from there on the beats per minute.', (v) => (v < 32 ? `${Math.max(1, v)} ticks per line` : `${v} BPM`)],
};

/** Both effect columns show the whole command, so the description is the same for either one. */
export function sunVoxDescribeCell(cell: object | undefined): EffectCellDescription | null {
  const { note = 0, instrument = 0, effTyp: controller = 0, eff: effect = 0, effTyp2 = 0, eff2 = 0 } = (cell ?? {}) as Record<string, number | undefined>;
  const value = (effTyp2 << 8) | eff2;
  if (!controller && !effect && !value) return null;
  const known = EFFECTS[effect];
  const names: string[] = [], meanings: string[] = [], values: string[] = [];
  if (controller) {
    names.push(`Controller ${controller}`);
    // A module number without a note addresses the module itself; otherwise the note on this track.
    meanings.push(instrument && !note ? `Sets controller ${controller} of module ${hex(instrument, 2)}.` : `Sets controller ${controller} for the note on this track.`);
    values.push(`Value ${hex(value, 4)} (a sliding controller is full at 8000)`);
  }
  if (effect) {
    names.push(known?.[0] ?? `Effect ${hex(effect, 2)}`);
    meanings.push(known?.[1] ?? 'A SunVox effect this program has no description for. SunVox plays it as written.');
    values.push(known?.[2](value) ?? `Value ${hex(value, 4)}`);
  }
  if (!controller && !effect) { names.push('Value Only'); meanings.push('No controller or effect uses this value.'); values.push(`Value ${hex(value, 4)}`); }
  return { command: `${hex(controller, 2)}${hex(effect, 2)} ${hex(value, 4)}`, name: names.join(' + '), meaning: meanings.join(' '), value: values.join(', ') };
}
