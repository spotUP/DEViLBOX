/**
 * SunTronic raw rips (replayer generations A, B, C): the grid against the original 68k replayer.
 *
 * Three links, per song: nuade's port writes the period UADE writes to Paula on every tick; the port's pitch on each
 * row is the grid's sounded note, at the tick the grid gives the row; and the bytes behind each cell are the file's.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types';
import { nuadeImportModule } from '@/engine/nuade/nuadeProbe';
import { SUN_ITEM, sunWalkIn, type SunRawWalk } from '@/engine/nuade/nuadeSunWalk';
import { parseSunTronicSong } from '@/lib/import/formats/SunTronicParser';
import { exportAsSunTronic } from '@/lib/export/SunTronicExporter';
import { soundedGridNote } from '@/engine/uade/soundedGridNote';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { timeOrderPositions } from '@/lib/tracker/orderWalk';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { openUade, PAULA_REG, PaulaSession } from './gridOracle';

const DIR = 'public/data/songs/suntronic';
const SONGS = ['msx-cracktro 2.sun', 'msx-cracktro.sun', 'msx-intro.sun', 'shades.sun', 'shades2.sun'];
const MAX_COMPARED = 12000;

const read = (name: string): Uint8Array => new Uint8Array(readFileSync(join(DIR, name)));
const parse = (bytes: Uint8Array, name: string): Promise<TrackerSong> => parseSunTronicSong(bytes.slice().buffer as ArrayBuffer, name);

/**
 * Shades 2 plays notes past the 72 entries of its period table. The words behind it are the synth instruments' pointers, so the
 * period depends on where the module lies in memory: 0xf000 in the port, 0x26000 in UADE. Every pair "port period, UADE period"
 * the 68k lookup gives for the same table index and fraction at those two addresses.
 */
function shades2AddressPairs(file: Uint8Array): Set<string> {
  const PERIODS = 0x742, SYNTHS = 0x7d2, SAMPLES = 0x8f2, STEPS = 0x912, LINKED_AT = 0x50136;
  const loadedAt = (base: number): DataView => {
    const view = new DataView(file.slice().buffer);
    const move = (at: number): void => {
      const value = view.getUint32(at);
      if (value >= LINKED_AT && value <= LINKED_AT + file.length) view.setUint32(at, value - LINKED_AT + base);
    };
    for (let at = SYNTHS; at < SAMPLES; at += 0x24) for (const field of [0, 8, 0x12, 0x1a, 0x1e]) move(at + field);
    for (let at = SAMPLES; at < STEPS; at += 4) move(at);
    for (let at = STEPS; ![0, 0xffffffff].includes(view.getUint32(at)); at += 20) for (let v = 0; v < 4; v++) move(at + 4 * v);
    return view;
  };
  const period = (view: DataView, index: number, fraction: number): number => {
    const first = view.getUint16(PERIODS + 2 * index), second = view.getUint16(PERIODS + 2 * index + 2);
    return (first + ((((second - first) & 0xffff) * fraction) >>> 8)) & 0xffff;
  };
  const port = loadedAt(0xf000), uade = loadedAt(0x26000), pairs = new Set<string>();
  for (let i = 71; i < 256; i++) for (let f = 0; f < 256; f++) pairs.add(`${period(port, i, f)} ${period(uade, i, f)}`);
  return pairs;
}

describe.each(SONGS)('SunTronic raw rip %s', (name) => {
  const bytes = read(name);
  let song: TrackerSong;
  let walk: SunRawWalk;
  beforeAll(async () => {
    song = await parse(bytes, name);
    walk = sunWalkIn(await nuadeImportModule(), bytes)!;
  });

  it('shows its patterns, no notice', () => {
    expect(song.gridUnmatchedReason).toBeUndefined();
    const cells = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows));
    expect(cells.filter((c) => c.note !== 0).length).toBeGreaterThan(20);
    expect(song.instruments.every((i) => i.name === '')).toBe(true);
  });

  it('plays what the 68k replayer writes to Paula, tick by tick', { timeout: 300_000 }, async () => {
    const mod = await openUade();
    const want = Math.min(MAX_COMPARED, walk.ticks.length);
    const session = new PaulaSession(mod, bytes, name);
    const heard: number[][] = [[], [], [], []], loud: boolean[][] = [[], [], [], []], volume = [0, 0, 0, 0];
    for (let c = 0; c < 200_000 && Math.min(...heard.map((a) => a.length)) < want + 6; c++) {
      const writes = session.step();
      if (!writes) break;
      for (const w of writes) {
        if (w.voice >= 4) continue;
        if (w.reg === PAULA_REG.VOL) {
          volume[w.voice] = w.value;
          if (w.value) loud[w.voice][Math.max(0, heard[w.voice].length - 1)] = true;
        }
        if (w.reg === PAULA_REG.PER) { heard[w.voice].push(w.value); loud[w.voice].push(volume[w.voice] > 0); }
      }
    }
    session.close();
    const addressPairs = name === 'shades2.sun' ? shades2AddressPairs(bytes) : new Set<string>();
    const verdicts = [0, 1, 2, 3, 4, 5, 6].map((shift) => {
      let same = 0, moved = 0, foreign = 0, first = '';
      const end = Math.min(want, ...heard.map((a) => a.length - shift));
      for (let v = 0; v < 4; v++) for (let t = 0; t < end; t++) {
        const mine = walk.ticks[t][v].period;
        if (mine === heard[v][t + shift]) same++;
        else if (addressPairs.has(`${mine} ${heard[v][t + shift]}`)) moved++;
        // Step 83 of Shades 2 reads voice 2 from the 68k vectors: an instrument with no record, never heard.
        else if (walk.ticks[t][v].instrument < 0 && !loud[v][t + shift]) foreign++;
        else first ||= `voice ${v + 1} tick ${t}: ${mine}, UADE ${heard[v][t + shift]}`;
      }
      return { shift, compared: end * 4, same, moved, foreign, first };
    });
    const best = verdicts.reduce((a, b) => (b.same > a.same ? b : a));
    console.log(`${name}: ${best.same}/${best.compared} periods equal, ${best.moved} differ by the load address alone, ${best.foreign} silent with no instrument, shift ${best.shift}, song ${walk.ticks.length} ticks ${best.first}`);
    expect(best.compared).toBeGreaterThan(4 * 1000);
    expect(best.same + best.moved + best.foreign, best.first).toBe(best.compared);
    expect([best.moved, best.foreign]).toEqual(name === 'shades2.sun' ? [95, 202] : [0, 0]);
    // Rows the file does not hold are shown empty: nothing in them may be heard.
    for (const { tick, step, row } of walk.rows) walk.steps[step].voices.forEach((voice, v) => {
      if (voice[row].length === 1 || voice[row].some((i) => i.at >= 0)) return;
      expect(loud[v][tick + best.shift], `voice ${v + 1} tick ${tick}`).toBe(false);
    });
  });

  it('has every row at the player\'s tick, with the player\'s note and instrument', () => {
    const times = timeOrderPositions(song).rowTicks.flat();
    expect(times).toEqual(walk.rows.map((r) => r.tick - walk.rows[0].tick));
    let notes = 0;
    walk.rows.forEach(({ tick, row }, n) => {
      const p = song.songPositions[Math.floor(n / 16)];
      for (let ch = 0; ch < 4; ch++) {
        const cell = song.patterns[p].channels[ch].rows[row];
        const voice = walk.ticks[tick][ch];
        if (cell.instrument) expect(voice.instrument, `row ${n} voice ${ch + 1}`).toBe(cell.instrument - 1);
        if (!cell.note || voice.slide) continue;
        notes++;
        expect(soundedGridNote(song.uadePatternLayout, cell.note, p, row, ch), `row ${n} voice ${ch + 1}`)
          .toBe(periodToGridNote(walk.periods[voice.pitch >> 8] ?? 0));
      }
    });
    console.log(`${name}: ${walk.rows.length} rows, ${notes} notes, ${song.patterns.length} patterns, ${song.instruments.length} instruments, generation ${walk.generation}`);
    expect(notes).toBeGreaterThan(20);
  });

  it('reads each cell from the file\'s own bytes and exports them unchanged', () => {
    for (const step of walk.steps) for (const voice of step.voices) for (const row of voice) for (const item of row) {
      if (item.at >= 0) expect(bytes[item.at]).toBe(item.kind === SUN_ITEM.rowEnd ? 0 : item.value);
    }
    setGridBaseline(baselineOf(song.patterns));
    expect(new Uint8Array(exportAsSunTronic(song).data as Uint8Array)).toEqual(bytes);
  });

  it('writes an edited note, instrument and effect value, and refuses what has no byte', async () => {
    const edited = await parse(bytes, name);
    setGridBaseline(baselineOf(edited.patterns));
    const layout = edited.uadePatternLayout!;
    const find = (ok: (c: TrackerCell) => boolean) => {
      for (let p = 0; p < edited.patterns.length; p++) for (let ch = 0; ch < 4; ch++) for (let r = 0; r < 16; r++) {
        if (ok(edited.patterns[p].channels[ch].rows[r])) return { p, r, ch, cell: edited.patterns[p].channels[ch].rows[r] };
      }
      return null;
    };
    const target = find((c) => c.note > 0 && c.instrument > 0)!;
    const note = target.cell.note === 36 ? 35 : 36;
    const instrument = target.cell.instrument === 1 ? Math.min(2, edited.instruments.length) : 1;
    const next: TrackerCell = { ...target.cell, note, instrument };
    expect(layout.effectPatches!(target.p, target.r, target.ch, next).refusal).toBeNull();
    for (const s of layout.sharedCells!(target.p, target.r, target.ch, target.cell, next, edited.patterns)) {
      Object.assign(edited.patterns[s.pattern].channels[s.channel].rows[s.row], s.values);
    }
    edited.patterns[target.p].channels[target.ch].rows[target.r] = next;
    const out = new Uint8Array(exportAsSunTronic(edited).data as Uint8Array);
    expect(out.length).toBe(bytes.length);
    expect(out.reduce((n, b, i) => n + (b === bytes[i] ? 0 : 1), 0)).toBeLessThanOrEqual(2);
    const again = await parse(out, name);
    expect(again.gridUnmatchedReason).toBeUndefined();
    expect(again.patterns.map((p) => p.channels.map((c) => c.rows))).toEqual(edited.patterns.map((p) => p.channels.map((c) => c.rows)));

    // The row's own bytes decide: one the player reads from outside the file is never written.
    const order = [...new Set(walk.steps.map((s) => s.index))].sort((a, b) => a - b);
    for (const step of walk.steps) step.voices.forEach((voice, ch) => voice.forEach((row, r) => {
      if (row.every((i) => i.at >= 0)) return;
      const p = order.indexOf(step.index);
      expect(layout.effectPatches!(p, r, ch, edited.patterns[p].channels[ch].rows[r])).toMatchObject({ patches: [], refusal: expect.stringMatching(/outside the file/) });
    }));

    const empty = find((c) => !c.note && !c.instrument && !c.effTyp)!;
    expect(layout.effectPatches!(empty.p, empty.r, empty.ch, { ...empty.cell, note: 36 }).refusal).toMatch(/no room/);
    expect(layout.effectPatches!(target.p, target.r, target.ch, { ...target.cell, note: 0 }).refusal).toMatch(/not removed/);
    const fx = find((c) => c.effTyp > 0)!;
    expect(layout.effectPatches!(fx.p, fx.r, fx.ch, { ...fx.cell, effTyp: 0, eff: 0 }).refusal).toMatch(/only their values/);
  });
});
