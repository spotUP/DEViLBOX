import { afterEach, describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flowRules, breakRow } from '../flowRules';
import { orderSubsongsOf, orderSubsongStarts, playedRowsOf, timeOrderPositions, type WalkedSong } from '../orderWalk';
import { songStateAtMs } from '../timeToPosition';
import { parseDigiBoosterFile } from '@/lib/import/formats/DigiBoosterParser';
import { parseEMSFile } from '@/lib/import/formats/EMSParser';
import { parseMODFile } from '@/lib/import/formats/MODParser';
import { parseDigitalSoundStudioFile } from '@/lib/import/formats/DigitalSoundStudioParser';
import { parseSynTrackerFile } from '@/lib/import/formats/SynTrackerParser';
import { parseS3MFile } from '@/lib/import/formats/S3MParser';
import type { Pattern, TrackerCell } from '@/types/tracker';
import { TrackerReplayer, type TrackerSong } from '@/engine/TrackerReplayer';
import { TrackerCanvas2DRenderer } from '@/engine/renderer/TrackerCanvas2DRenderer';
import { analyzeSong } from '@/bridge/analysis/songAnalyzer';
import { useFormatStore } from '@stores/useFormatStore';
import { useTrackerStore } from '@stores/useTrackerStore';

/** The row the grid marks as the pattern's end (its amber line; the rows below it are dimmed), drawn by the real 2D renderer. */
function breakLineRow(cells: Record<number, TrackerCell>, flowFormatId: string | undefined): number | null {
  const H = 20;
  let line: number | null = null;
  const ctx = new Proxy({ canvas: { width: 400, height: 640 } } as Record<string, unknown>, {
    get: (t, k) => {
      if (k in t) return t[k as string];
      if (k === 'fillRect') return (_x: number, y: number) => { if (t.fillStyle === 'rgba(233,180,69,0.7)') line = (y - H + 2) / H; };
      return () => undefined;
    },
    set: (t, k, v) => { t[k as string] = v; return true; },
  });
  const canvas = { width: 400, height: 640, getContext: () => ctx } as unknown as HTMLCanvasElement;
  const rows = Array.from({ length: 16 }, (_, r) => ({ ...(cells[r] ?? empty) }));
  new TrackerCanvas2DRenderer(canvas).render({
    patterns: [{ id: 'p', length: 16, channels: [{ id: 'c', effectCols: 1, rows }] }],
    currentPatternIndex: 0, scrollX: 0,
    cursor: { rowIndex: 0, channelIndex: 0, columnType: 'note', digitIndex: 0, noteColumnIndex: 0 },
    selection: null,
    playback: { row: 0, smoothOffset: 0, patternIndex: 0, isPlaying: false },
    theme: new Proxy({}, { get: () => '#000' }) as never,
    ui: { rowHeight: H, rowHighlightInterval: 4, columnVisibility: {}, flowFormatId } as never,
    layout: { offsets: [0], widths: [300], totalWidth: 300 },
    dragOver: null,
  } as never);
  return line;
}

// The order walk (Auto Dub analysis) and songStateAtMs (TrackerReplayer seek) both read flowRules,
// so the two agree on where a song goes. Speed 6 at 125 BPM = 120 ms per row.
const empty = { effTyp: 0, eff: 0 } as unknown as TrackerCell;
const fx = (effTyp: number, eff: number) => ({ effTyp, eff }) as unknown as TrackerCell;
function pattern(len: number, cells: Record<number, TrackerCell>) {
  const rows = Array.from({ length: len }, (_, r) => cells[r] ?? empty);
  return { id: 'p', name: 'p', length: len, channels: [{ rows }] };
}
function song(format: string, cells: Record<number, TrackerCell>): WalkedSong {
  return {
    format, initialSpeed: 6, initialBPM: 125, songLength: 2, songPositions: [0, 1],
    patterns: [pattern(32, cells), pattern(32, {})],
  } as unknown as WalkedSong;
}
/** Where the walk and the seek helper each say the song is after the first order's rows. */
function both(s: WalkedSong) {
  const walk = timeOrderPositions(s);
  const firstRows = walk.rowTimes[0].length;
  const seek = songStateAtMs(s, firstRows * 120 + 1, flowRules(s));
  return { walkOrders: walk.positions.length, firstRows, seek: [seek.songPos, seek.pattPos] };
}

describe('flowRules', () => {
  it('F00 stops only where the playing engine stops (libpt4, hively), not under libopenmpt', () => {
    expect(flowRules({ format: 'MOD' }).f00Stops).toBe(false);
    expect(flowRules({ format: 'XM' }).f00Stops).toBe(false);
    expect(flowRules({ format: 'S3M' }).f00Stops).toBe(false);
    expect(flowRules({ format: 'IT' }).f00Stops).toBe(false);
    expect(flowRules({ format: 'HVL' }).f00Stops).toBe(true);
    expect(flowRules({ format: 'MOD', uadePatternLayout: { formatId: 'pt41' } as never }).f00Stops).toBe(true);
  });

  it('walk and seek agree on F00: MOD plays on, HVL stops on the row', () => {
    const mod = both(song('MOD', { 4: fx(0xF, 0) }));
    expect(mod).toEqual({ walkOrders: 2, firstRows: 32, seek: [1, 0] });
    const hvl = both(song('HVL', { 4: fx(0xF, 0) }));
    expect(hvl.walkOrders).toBe(1);
    expect(hvl.firstRows).toBe(4);
    expect(songStateAtMs(song('HVL', { 4: fx(0xF, 0) }), 10_000, flowRules({ format: 'HVL' }))).toMatchObject({ songPos: 0, pattPos: 4 });
  });

  it('Dxx is BCD for S3M, XM and HVL, hex for IT; walk and seek land on the same row', () => {
    expect(breakRow(flowRules({ format: 'S3M' }), 0x10)).toBe(10);
    expect(breakRow(flowRules({ format: 'XM' }), 0x10)).toBe(10);
    expect(breakRow(flowRules({ format: 'HVL' }), 0x10)).toBe(10);
    expect(breakRow(flowRules({ format: 'IT' }), 0x10)).toBe(16);
    for (const format of ['S3M', 'XM', 'IT']) {
      const s = song(format, { 2: fx(0xD, 0x10) });
      const walk = timeOrderPositions(s);
      const want = format === 'IT' ? 16 : 10;
      expect(walk.positions[1]).toMatchObject({ startRow: want });
      expect(songStateAtMs(s, 3 * 120 + 1, flowRules(s))).toMatchObject({ songPos: 1, pattPos: want });
    }
  });

  it('EEx pattern delay runs for MOD in walk and seek', () => {
    const s = song('MOD', { 1: fx(0xE, 0xE2) });
    expect(flowRules(s).patternDelay).toBe(true);
    expect(timeOrderPositions(s).rowTimes[0][2]).toBeCloseTo(4 * 0.12, 6);
    expect(songStateAtMs(s, 4 * 120 - 1, flowRules(s))).toMatchObject({ songPos: 0, pattPos: 1 });
    expect(songStateAtMs(s, 4 * 120, flowRules(s))).toMatchObject({ songPos: 0, pattPos: 2 });
  });

  it('real songs: the walk on Startrekker and S3M songs matches the seek helper at the song end', async () => {
    const load = (p: string) => { const b = readFileSync(resolve(p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
    const st = await parseMODFile(load('public/data/songs/startrekker-am/silent sleep.mod'), 'silent sleep.mod');
    const s3m = parseS3MFile(load('public/data/songs/ad-lib/Screamtracker 3 AdLib/Falcon (PL)/voices and visions vol.1.s3m'), 'voices and visions vol.1.s3m');
    for (const s of [st, s3m]) {
      const walk = timeOrderPositions(s);
      const last = walk.positions[walk.positions.length - 1];
      const lastTimes = walk.rowTimes[walk.rowTimes.length - 1];
      const at = songStateAtMs(s, lastTimes[lastTimes.length - 1] * 1000 + 1, flowRules(s));
      expect(at.songPos).toBe(last.index);
      console.log(`[flow] ${s.format} ${s.name}: ${walk.positions.length} positions, last ${last.index}:${last.startRow}`);
    }
  });

  // SEEK-LOOP-TO-ROW-0: the seek took the loop's return to row 0 for a second visit of the order and stopped there.
  it('an E6x loop back to row 0 plays on: seek and walk end on the same row', () => {
    const s = song('MOD', { 0: fx(0xE, 0x60), 3: fx(0xE, 0x62) });
    expect(both(s)).toMatchObject({ walkOrders: 4, firstRows: 4 }); // the walk lists each loop pass
    expect(songStateAtMs(s, 4 * 120 + 1, flowRules(s))).toMatchObject({ songPos: 0, pattPos: 0 });
    expect(songStateAtMs(s, 11 * 120 + 1, flowRules(s))).toMatchObject({ songPos: 0, pattPos: 3 }); // third pass
    expect(songStateAtMs(s, 12 * 120 + 1, flowRules(s))).toMatchObject({ songPos: 0, pattPos: 4 });
    expect(songStateAtMs(s, 1e9, flowRules(s))).toMatchObject({ songPos: 1, pattPos: 31 }); // and the song still ends
  });

  it('real song: ff2 mysidia theme.s3m loops its first order to row 0 and seeks to its end', () => {
    const path = 'public/data/songs/ad-lib/Screamtracker 3 AdLib/Bisqwit/ff2 mysidia theme.s3m';
    const b = readFileSync(resolve(path));
    const s = parseS3MFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), 'ff2 mysidia theme.s3m');
    const walk = timeOrderPositions(s);
    walk.positions.forEach((p, i) => walk.rowTimes[i].slice(0, p.rows).forEach((t, r) => {
      expect(songStateAtMs(s, t * 1000 + 1, flowRules(s))).toMatchObject({ songPos: p.index, pattPos: p.startRow + r });
    }));
    expect(walk.positions.at(-1)?.index).toBe(4);
  });

  // ems.c play_effect: the cells keep EMS's own numbers, which ProTracker's walk read as jumps, breaks and speeds.
  it('EMS: 8 breaks to a hex row, 9 lasts param + 1 ticks (32 and up too), slide up B, volume E and restart F do not move the song', () => {
    const ems = (cells: Record<number, TrackerCell>) => ({ ...song('MOD', cells), initialSpeed: 7, uadePatternLayout: { formatId: 'ems' } }) as unknown as WalkedSong;
    const s = ems({ 1: fx(9, 0x27), 2: fx(9, 0), 4: fx(8, 0x10) });
    const walk = timeOrderPositions(s);
    expect(walk.rowTicks[0]).toEqual([0, 7, 47, 87, 127]);
    expect(walk.positions[1]).toMatchObject({ index: 1, startRow: 16 });
    expect(songStateAtMs(s, 167 * 20 + 1, flowRules(s))).toEqual({ songPos: 1, pattPos: 16, speed: 40, bpm: 125 });
    const still = ems({ 1: fx(0xB, 0), 2: fx(0xE, 0x40), 3: fx(0xE, 0xE2), 4: fx(0xF, 3), 5: fx(0xD, 4) });
    expect(playedRowsOf(still)).toBeNull();
    expect(songStateAtMs(still, 32 * 140 + 1, flowRules(still))).toEqual({ songPos: 1, pattPos: 0, speed: 7, bpm: 125 });
  });

  // Auto Dub, the order subsongs and the dimmed rows read the cells without the layout, so as ProTracker's.
  describe('EMS cells outside the player', () => {
    const layout = { formatId: 'ems' } as unknown as NonNullable<TrackerSong['uadePatternLayout']>;
    const patternsOf = (cells: Record<number, TrackerCell>) => {
      const s = song('MOD', cells);
      return { order: s.songPositions, patterns: s.patterns.map((p) => ({ ...p, importMetadata: { sourceFormat: 'MOD' } })) as unknown as Pattern[] };
    };
    afterEach(() => useFormatStore.setState({ uadePatternLayout: null, orderSubsongs: null }));

    it('a slide up (B) splits no order into subsongs', () => {
      const { patterns, order } = patternsOf({ 1: fx(0xB, 0) });
      expect(orderSubsongsOf(patterns, order)?.starts.length).toBeGreaterThan(1); // ProTracker's B00
      expect(orderSubsongsOf(patterns, order, 0, layout)).toBeNull();
      useFormatStore.setState({ uadePatternLayout: layout });
      useTrackerStore.setState({ patterns, patternOrder: order });
      expect(useFormatStore.getState().orderSubsongs).toBeNull();
    });

    it('Auto Dub hears the notes after a slide up, no arpeggio in effect 0, and reads 9 as the speed', () => {
      const note = (effTyp: number, eff: number): TrackerCell => ({ ...fx(effTyp, eff), note: 49, instrument: 1 });
      const { patterns, order } = patternsOf({ 0: note(0, 0x37), 1: fx(0xB, 0), 2: note(9, 2), 4: note(0, 0) });
      const analyse = () => analyzeSong(patterns, order, new Map());
      const asMod = analyse();
      useFormatStore.setState({ uadePatternLayout: layout });
      const asEms = analyse();
      expect(asEms).not.toBe(asMod); // the layout is in the cache key
      expect(asMod.onsets.filter((o) => o.row > 1)).toEqual([]);
      expect(asMod.onsets[0]!.arp).toBe(true);
      expect(asEms.onsets.filter((o) => o.position === 0).map((o) => o.row)).toEqual([0, 2, 4]);
      expect(asEms.onsets.some((o) => o.arp)).toBe(false);
      expect(asEms.onsets[0]!.rowsPerBeat).toBe(8); // 3 ticks a row from row 2 on
    });

    it('the grid dims the rows after 8, not after a slide up (B) or vibrato (D)', () => {
      const top = breakLineRow({ 0: fx(0xB, 1) }, undefined)!; // where row 0 is drawn
      expect(breakLineRow({ 3: fx(0xB, 1), 5: fx(0xD, 1) }, undefined)! - top).toBe(3);
      expect(breakLineRow({ 3: fx(0xB, 1), 5: fx(0xD, 1) }, 'ems')).toBeNull();
      expect(breakLineRow({ 3: fx(0xB, 1), 5: fx(8, 0) }, 'ems')! - top).toBe(5);
    });
  });

  it('a line loop ends at the row EMS breaks on (8), not at a D, in any effect column', () => {
    const lengthOf = (cells: Record<number, TrackerCell>, formatId?: string): number => {
      const s = { ...song('MOD', cells), ...(formatId ? { uadePatternLayout: { formatId } } : {}) } as unknown as TrackerSong;
      return TrackerReplayer.prototype.getEffectivePatternLength.call(
        { song: s, songPos: 0, flow: flowRules(s), getCurrentPatternLength: () => 32 } as unknown as TrackerReplayer);
    };
    const second = { ...empty, effTyp2: 0xD, eff2: 0 } as TrackerCell;
    expect(lengthOf({ 3: fx(0xD, 1), 9: second })).toBe(3);
    expect(lengthOf({ 9: second })).toBe(9);
    expect(lengthOf({ 3: fx(0xD, 1), 5: fx(8, 0) }, 'ems')).toBe(5);
    expect(lengthOf({ 3: fx(0xD, 1) }, 'davidHanney')).toBe(32);
  });

  // davidhanney.c play_cell and fashiontracker.c run_arpeggio: no effect of theirs touches the position or the speed.
  it.each(['davidHanney', 'fashionTracker'])('%s: no cell effect jumps, breaks, delays or sets the speed', (formatId) => {
    const cells = { 1: fx(0xB, 0), 2: fx(0xD, 4), 3: fx(0xE, 0xE2), 4: fx(0xF, 3), 5: fx(0xF, 0) };
    const s = { ...song('MOD', cells), uadePatternLayout: { formatId } } as unknown as WalkedSong;
    expect(playedRowsOf(song('MOD', cells))).not.toBeNull(); // read as ProTracker's
    expect(playedRowsOf(s)).toBeNull();
    expect(songStateAtMs(s, 32 * 120 + 1, flowRules(s))).toEqual({ songPos: 1, pattPos: 0, speed: 6, bpm: 125 });
    expect(breakLineRow({ 3: fx(0xB, 1), 5: fx(0xD, 1) }, formatId)).toBeNull();
  });

  // libopenmpt plays DigiBooster 1: Snd_fx.cpp SetSpeed ignores 0.
  it('DigiBooster 1: F00 plays on, in walk and seek', () => {
    expect(both(song('DIGI', { 4: fx(0xF, 0) }))).toEqual({ walkOrders: 2, firstRows: 32, seek: [1, 0] });
  });

  it('EMS real songs: the walk plays every position once and goes round, as ems.c does', () => {
    for (const [name, orders] of [['je taime.ems', 13], ['ballade.song.ems', 8]] as const) {
      const b = readFileSync(resolve('public/data/songs/ems', name));
      const s = parseEMSFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, name);
      expect(timeOrderPositions(s).positions.map((p) => p.index), name).toEqual(Array.from({ length: orders }, (_, i) => i));
      expect(s.initialSpeed).toBe(7);
      expect(orderSubsongStarts(s), name).toEqual([0]);
    }
  });

  const load = (dir: string, name: string): ArrayBuffer => new Uint8Array(readFileSync(resolve('public/data/songs', dir, name))).buffer;

  // Player seconds: third-party/nuade/players/{syntracker,dss} rendered headless until the song goes round (2026-12-24).
  it('SynTracker real songs: S sets the ticks per row, B jumps, so the shown length is the player\'s', () => {
    for (const [name, seconds, loopTo] of [['billich (it-03).synmod', 63.98, 13], ['curious thoughts.synmod', 65.7, 1]] as const) {
      const s = parseSynTrackerFile(load('syntracker', name), name);
      const walk = timeOrderPositions(s);
      expect(Math.abs(walk.positions.at(-1)!.end - seconds), name).toBeLessThan(0.15);
      expect(walk.loopTo, name).toEqual({ pos: loopTo, row: 0 });
      expect(orderSubsongStarts(s), name).toEqual([0]);
    }
  });

  it('SynTracker: B00 goes to the next position, S00 does nothing, in walk and seek', () => {
    const own = (cells: Record<number, TrackerCell>) => ({ ...song('MOD', cells), uadePatternLayout: { formatId: 'synTracker' } }) as unknown as WalkedSong;
    expect(both(own({ 2: fx(0x653, 0), 4: fx(0x642, 0) }))).toEqual({ walkOrders: 2, firstRows: 5, seek: [1, 0] });
  });

  it('Digital Sound Studio real song: BFF goes to the next position, B counts from 1', () => {
    const s = parseDigitalSoundStudioFile(new Uint8Array(load('digital-sound-studio', 'doxtro3.dss')), 'doxtro3.dss')!;
    const walk = timeOrderPositions(s);
    expect(walk.positions.map((p) => p.index)).toEqual(Array.from({ length: 15 }, (_, i) => i));
    expect(Math.abs(walk.positions.at(-1)!.end - 54.7)).toBeLessThan(0.15);
    expect(walk.loopTo).toEqual({ pos: 5, row: 0 });
    expect(both(song('DSS', { 2: fx(0xF, 0), 4: fx(0xB, 0) }))).toEqual({ walkOrders: 2, firstRows: 5, seek: [1, 0] });
  });

  it('Digital Sound Studio: a loop jumps back to its start, without a start it does nothing, in walk and seek', () => {
    const rowsOf = (s: WalkedSong) => timeOrderPositions(s).positions.at(-1)!.end / 0.12;
    const at = (s: WalkedSong, row: number) => { const p = songStateAtMs(s as unknown as TrackerSong, row * 120 + 60, flowRules(s)); return [p.songPos, p.pattPos]; };
    const looped = song('DSS', { 2: fx(0xE, 0x60), 5: fx(0xE, 0x62) }); // rows 2-5 play three times
    expect(rowsOf(looped)).toBeCloseTo(64 + 8, 6);
    expect(at(looped, 40)).toEqual([1, 0]);
    const second = song('DSS', { 2: fx(0xE, 0x60), 5: fx(0xE, 0x62), 8: fx(0xE, 0x61) }); // the finished loop cleared the start
    expect(rowsOf(second)).toBeCloseTo(64 + 8, 6);
    expect(at(second, 40)).toEqual([1, 0]);
    const noStart = song('DSS', { 5: fx(0xE, 0x62) });
    expect(rowsOf(noStart)).toBeCloseTo(64, 6);
    expect(at(noStart, 32)).toEqual([1, 0]);
    expect(rowsOf(song('MOD', { 5: fx(0xE, 0x62) }))).toBeCloseTo(64 + 12, 6); // ProTracker goes back to row 0
  });

  it('EEx pattern delay is in the tempo seconds (the Song Metadata length), as in the header length', () => {
    const real = parseDigiBoosterFile(load('digibooster', 'the day after.digi'), 'the day after.digi');
    for (const s of [real, song('MOD', { 4: fx(0xE, 0xE3) })]) {
      const walk = timeOrderPositions(s);
      expect(walk.tempoSeconds.reduce((n, t) => n + t.seconds, 0)).toBeCloseTo(walk.positions.at(-1)!.end, 6);
    }
  });
});
