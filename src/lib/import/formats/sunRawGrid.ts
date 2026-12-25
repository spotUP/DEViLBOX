/**
 * sunRawGrid.ts - the tracker grid of a SunTronic raw rip (replayer generations A, B and C) from nuade's walk of the
 * module (nuadeSunWalk.ts). One grid pattern per step of the song's table, 16 rows, four voices.
 *
 * A cell shows what the row stores: the note typed (the step's transpose is the layout's playTranspose, period-index
 * steps the replayer subtracts), the instrument, and every command as an effect. An edit is written over the bytes the
 * row already has; one the row has no byte for is refused with the reason, because the replayer finds every later row
 * by reading through this one.
 */
import type { TrackerFormat, TrackerSong } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { SUN_ITEM, type SunRawWalk, type SunWalkItem } from '@/engine/nuade/nuadeSunWalk';
import { soundedGridNote } from '@/engine/uade/soundedGridNote';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { timeOrderPositions } from '@/lib/tracker/orderWalk';
import { isPitchedNote } from '@/lib/tracker/noteValue';
import { createSamplerInstrument } from './AmigaUtils';
import { joEffectsOf, joEmptyCell, joInstrumentRefusal, joSetEffects, type JoEdit, type JoEffect } from './jesperOlsenCells';
import { SUN_EFFECT_BY_OP, opcodeParamBytes, sunEncodeEffect } from './sunEffectMap';
import type { SunCmdWidths } from './SunTronicV13';

const ROWS = 16;
const VOICES = 4;
const SAMPLE_RATE = 8287;
/** Instrument bytes from here on select a synth record; below it a sampled one, which the replayer loads from another file. */
const FIRST_SYNTH = 0x40;
const SET_PITCH = 0x94;
const SPEED = 0x98;
/** Effect F from 32 up is a tempo in BPM on the grid's clock. */
const LAST_SPEED = 31;

export type SunRawGrid = Pick<TrackerSong,
  'patterns' | 'instruments' | 'songPositions' | 'songLength' | 'restartPosition' | 'initialSpeed' | 'uadePatternLayout' | 'uadePlayerTickGrid' | 'uadePlayerFirstTick'>;

/** The grid, or a thrown Error with the reason when the grid cannot say what the replayer plays. */
export function sunRawGrid(walk: SunRawWalk, bytes: Uint8Array, filename: string): SunRawGrid {
  // Generation C enters the song through a step number of its own that plays step 0: one stored step, one pattern.
  const steps = [...new Map(walk.steps.map((s) => [s.index, s])).values()].sort((a, b) => a.index - b.index);
  const patternOf = walk.steps.map((s) => steps.findIndex((t) => t.index === s.index));
  const widths: SunCmdWidths = { arpShift: walk.generation === 'A' ? 4 : 3, volSlideRateFromStream: false };
  const noteOf = (index: number): number => periodToGridNote(walk.periods[index] ?? 0);
  const typedIndex = (byte: number): number => ~byte & 0xff;
  /** Generation C stores transposes but its note routine does not add them. */
  const transposeOf = (p: number, ch: number): number => walk.generation === 'C' ? 0 : steps[p].transpose[ch];
  const itemsOf = (p: number, r: number, ch: number): SunWalkItem[] => steps[p].voices[ch][r];

  // Of several notes or instruments in one row the last one plays.
  const last = (items: SunWalkItem[], kind: number) => items.filter((i) => i.kind === kind).pop();
  const commandsOf = (items: SunWalkItem[]) => items
    .filter((i) => i.kind === SUN_ITEM.command && SUN_EFFECT_BY_OP.has(i.value))
    .map((i) => ({ at: i.at + 1, op: i.value, args: i.args.slice(0, opcodeParamBytes(i.value, widths)) }));
  const effectOf = (op: number, args: number[]): JoEffect => {
    const { effTyp, param } = SUN_EFFECT_BY_OP.get(op)!.decode(args);
    return [effTyp, param];
  };

  const cellOf = (items: SunWalkItem[]): TrackerCell => {
    const cell = joEmptyCell();
    // A step may point past the file or into the 68k vectors; what stands in memory there is not the song's data.
    if (items.every((i) => i.at < 0)) return cell;
    const note = last(items, SUN_ITEM.note), instrument = last(items, SUN_ITEM.instrument);
    if (note) {
      cell.note = noteOf(typedIndex(note.value));
      if (!cell.note) throw new Error(`note byte ${note.value} has no note name`);
    }
    if (instrument) {
      const record = instrument.value - FIRST_SYNTH;
      if (record < 0 || record >= walk.samples.length) throw new Error(`instrument byte ${instrument.value} selects no synth instrument`);
      cell.instrument = record + 1;
    }
    joSetEffects(cell, commandsOf(items).map((c) => effectOf(c.op, c.args)));
    return cell;
  };

  // The grid places each stored row plays at: a pattern address can stand in several steps and voices.
  const places = new Map<number, Array<{ pattern: number; row: number; channel: number }>>();
  const at = (p: number, r: number, ch: number): number => itemsOf(p, r, ch)[0].at;
  steps.forEach((_, pattern) => {
    for (let channel = 0; channel < VOICES; channel++) for (let row = 0; row < ROWS; row++) {
      const key = at(pattern, row, channel);
      places.set(key, [...(places.get(key) ?? []), { pattern, row, channel }]);
    }
  });

  const noteEdit = (p: number, r: number, ch: number, note: number): JoEdit => {
    const stored = last(itemsOf(p, r, ch), SUN_ITEM.note);
    if (!stored) return { patches: [], refusal: note ? 'this row stores no note and has no room for one' : null };
    if (note === noteOf(typedIndex(stored.value))) return { patches: [[stored.at, stored.value]], refusal: null };
    if (!isPitchedNote(note)) return { patches: [], refusal: 'this row stores a note; it can be changed, not removed' };
    const index = walk.periods.findIndex((period) => periodToGridNote(period) === note);
    const plays = (places.get(at(p, r, ch)) ?? []).every((q) => walk.periods[index - transposeOf(q.pattern, q.channel)] !== undefined);
    if (index < 0 || !plays) return { patches: [], refusal: 'the player has no pitch for this note where the row is played' };
    return { patches: [[stored.at, ~index & 0xff]], refusal: null };
  };

  const effectEdit = (items: SunWalkItem[], shown: JoEffect[]): JoEdit => {
    const stored = commandsOf(items);
    const next = shown.map(([type, value]) => sunEncodeEffect(type, value, widths));
    if (next.length !== stored.length || next.some((e, i) => e?.op !== stored[i].op)) {
      return { patches: [], refusal: stored.length > 0
        ? 'this row has no room for other effects than the ones it stores; only their values can change'
        : 'this row stores no effect and has no room for one' };
    }
    const patches: Array<[number, number]> = [];
    for (let i = 0; i < stored.length; i++) {
      const { op, argBytes } = next[i]!;
      const [type, value] = effectOf(op, argBytes);
      if (type !== shown[i][0] || value !== shown[i][1]) return { patches: [], refusal: 'the value does not fit the byte this effect stores' };
      if (op === SPEED && (value < 1 || value > LAST_SPEED)) return { patches: [], refusal: `the speed is 1 to ${LAST_SPEED} ticks a row` };
      argBytes.forEach((b, k) => patches.push([stored[i].at + k, b]));
    }
    return { patches, refusal: null };
  };

  const edit = (p: number, r: number, ch: number, cell: TrackerCell): JoEdit => {
    const items = itemsOf(p, r, ch);
    if (items.some((i) => i.at < 0)) return { patches: [], refusal: 'the player reads this row from memory outside the file' };
    if (cell.volume) return { patches: [], refusal: 'the format has no volume column' };
    const instrument = last(items, SUN_ITEM.instrument);
    const refusal = joInstrumentRefusal(cell.instrument, instrument ? instrument.value - FIRST_SYNTH + 1 : 0, (n) => n <= walk.samples.length);
    const note = noteEdit(p, r, ch, cell.note), effects = effectEdit(items, joEffectsOf(cell));
    const reason = refusal ?? note.refusal ?? effects.refusal;
    if (reason) return { patches: [], refusal: reason };
    const patches = [...note.patches, ...effects.patches];
    if (instrument) patches.push([instrument.at, cell.instrument - 1 + FIRST_SYNTH]);
    return { patches, refusal: null };
  };

  const uadePatternLayout: UADEPatternLayout = {
    formatId: 'sunTronic',
    patternDataFileOffset: 0,
    bytesPerCell: 1,
    rowsPerPattern: ROWS,
    numChannels: VOICES,
    numPatterns: steps.length,
    moduleSize: bytes.length,
    // effectPatches answers for the whole cell (noteUnchanged), so no writer comes here.
    encodeCell: () => { throw new Error('SunTronic raw rip cells are written through effectPatches'); },
    getCellFileOffset: at,
    effectPatches: (p, r, ch, cell) => ({ ...edit(p, r, ch, cell), noteUnchanged: true }),
    playTranspose: (p, _r, ch) => transposeOf(p, ch),
    propagateSharedCells: true,
    sharedCells: (pattern, row, channel, before, after) => {
      if (edit(pattern, row, channel, after).refusal) return [];
      const changed = (Object.keys(after) as Array<keyof TrackerCell>).filter((k) => after[k] !== before[k]);
      const values = Object.fromEntries(changed.map((k) => [k, after[k]])) as Partial<TrackerCell>;
      return changed.length === 0 ? [] : (places.get(at(pattern, row, channel)) ?? [])
        .filter((q) => q.pattern !== pattern || q.row !== row || q.channel !== channel)
        .map((q) => ({ ...q, values }));
    },
  };

  const patterns = steps.map((step, p): Pattern => ({
    id: `pattern-${p}`,
    name: `Step ${step.index}`,
    length: ROWS,
    channels: step.voices.map((voice, ch) => {
      const rows = voice.map(cellOf);
      const effectCols = Math.max(2, ...rows.map((c) => joEffectsOf(c).length));
      return {
        id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false, solo: false, collapsed: false, volume: 100,
        pan: ch === 0 || ch === 3 ? -50 : 50,
        instrumentId: null, color: null, channelMeta: { importedFromMOD: false, effectCols }, rows,
      };
    }),
    importMetadata: {
      sourceFormat: 'MOD', sourceFile: filename, importedAt: new Date().toISOString(),
      originalChannelCount: VOICES, originalPatternCount: steps.length, originalInstrumentCount: walk.samples.length,
    },
  }));

  const instruments = walk.samples.map((s, i): InstrumentConfig => s
    ? createSamplerInstrument(i + 1, '', bytes.slice(s.at, s.at + s.length), 64, SAMPLE_RATE, s.loopStart, s.loopStart + s.loopLength)
    : { id: i + 1, name: '', type: 'synth', synthType: 'Synth', effects: [], volume: 0, pan: 0 } as InstrumentConfig);
  const songPositions = walk.rows.filter((r) => r.row === 0).map((r) => patternOf[r.step]);
  const grid: SunRawGrid = {
    patterns, instruments, songPositions, songLength: songPositions.length,
    restartPosition: Math.floor(walk.loopRow / ROWS),
    initialSpeed: walk.generation === 'B' ? 5 : 6,
    uadePatternLayout,
    // The playhead counts UADE's player interrupts. Measured on five rips, both generations: the replayer's
    // tick 0 is the second interrupt (sunTronicPlayheadFollowsUade.test.ts).
    uadePlayerTickGrid: true,
    uadePlayerFirstTick: 1 + walk.rows[0].tick,
  };

  // The grid must say what the replayer did, row by row; a file where it does not gets no grid.
  const times = timeOrderPositions({ format: 'SunTronic' as TrackerFormat, initialBPM: 125, ...grid }).rowTicks.flat();
  walk.rows.forEach(({ tick, step, row }, n) => {
    const where = `position ${Math.floor(n / ROWS)} row ${row}`;
    if (times[n] !== tick - walk.rows[0].tick) throw new Error(`${where}: the grid is at tick ${times[n]}, the player at ${tick - walk.rows[0].tick}`);
    const p = patternOf[step];
    for (let ch = 0; ch < VOICES; ch++) {
      const items = itemsOf(p, row, ch);
      const pitched = items.filter((i) => i.kind === SUN_ITEM.note || (i.kind === SUN_ITEM.command && i.value === SET_PITCH)).pop();
      if (!pitched) continue;
      const isNote = pitched.kind === SUN_ITEM.note;
      const index = (typedIndex(isNote ? pitched.value : pitched.args[0]) - transposeOf(p, ch)) & 0xff;
      const voice = walk.ticks[tick][ch];
      if (voice.pitch !== index << 8 && voice.pitch !== ((index << 8) + voice.slide & 0xffff)) throw new Error(`${where} voice ${ch + 1}: the player's pitch is not the stored note`);
      if (isNote && soundedGridNote(uadePatternLayout, patterns[p].channels[ch].rows[row].note, p, row, ch) !== noteOf(index)) {
        throw new Error(`${where} voice ${ch + 1}: the note does not sound at the player's pitch`);
      }
    }
  });
  return grid;
}
