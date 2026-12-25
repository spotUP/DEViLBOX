/**
 * Ken's AdLib Music (.ksm with insts.dat): every grid row next to the register writes of the real player (the shipped AdPlug
 * WASM) in the player updates of that row, for every song in public/data/songs as loaded, and after an edit of each kind.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TrackerCell } from '@/types';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { noteValueToMidi } from '@/lib/tracker/noteValue';
import { adplugModuleForPlay, exportKsm } from '@/lib/export/CmfExporter';
import { selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { liveEditRoute } from '@/engine/replayer/liveCellEdits';
import { restoreFromStoredBytes } from '@/lib/song/restoreFromStoredBytes';
import { parseModuleToSong } from '../../parseModuleToSong';
import { invalidateAdPlugModule } from '../AdPlugWasmExtractor';
import { CMF_FX } from '../cmfEffectGlyphs';
import { joEffectsOf } from '../jesperOlsenCells';
import { KSM_FORMAT_ID, ksmGrid, ksmNotesNotPlayed, type KsmGrid } from '../ksmGrid';
import { adplugLoudness, adplugRun, editOnce, effectEdit, noteStarts, ROOT } from './cmfAdPlugTicks';

const DIR = path.join(ROOT, "public/data/songs/ad-lib/Ken's AdLib Music");
const SONGS = readdirSync(DIR, { recursive: true }).map(String).filter((f) => f.endsWith('.ksm')).sort();
const EDITED = SONGS.filter((_, i) => i % 5 === 0);
const PLAIN = SONGS.find((f) => f.endsWith('wingame1.ksm'))!;

const read = (f: string): Uint8Array => new Uint8Array(readFileSync(path.join(DIR, f)));
const bankOf = (f: string) => ({ name: 'insts.dat', data: read(path.join(path.dirname(f), 'insts.dat')) });
const gridOf = (f: string, bytes = read(f)): KsmGrid => ksmGrid(bytes, path.basename(f), bankOf(f).data)!;
const load = (f: string, bytes = read(f), bank: Uint8Array | null = bankOf(f).data): Promise<TrackerSong> =>
  parseModuleToSong(new File([bytes.slice()], path.basename(f)), 0, undefined, undefined, bank ? new Map([['insts.dat', bank.slice().buffer as ArrayBuffer]]) : undefined) as Promise<TrackerSong>;

/** Drum columns 6-10 as ksm.cpp plays tracks 11-15: chip voice, rhythm bit, level register, and where the sound's level bits are. */
const DRUM = [
  { voice: 6, bit: 16, level: 0x53, bits: 3 }, { voice: 7, bit: 8, level: 0x54, bits: 3 }, { voice: 8, bit: 4, level: 0x52, bits: 2 },
  { voice: 8, bit: 2, level: 0x55, bits: 3 }, { voice: 7, bit: 1, level: 0x51, bits: 2 },
];
const has = (cell: TrackerCell, id: number): number | undefined => joEffectsOf(cell).find(([t]) => t === id)?.[1];
const midiOf = (low: number, high: number): number => 69 + 12 * Math.log2(((high & 3) << 8 | low) * 2 ** ((high >> 2 & 7) - 20) * 49716 / 440);

/** What differs between the player's registers and the cells. It reads cells only, and the sounds they name. */
async function compare(f: string, bytes: Uint8Array, grid: KsmGrid): Promise<{ notes: number; drums: number; wrong: string[] }> {
  const { ticksPerRow, voices } = grid.stream;
  const rows = grid.patterns.flatMap((p, pi) => Array.from({ length: p.length }, (_, r) => p.channels.map((c, ci) => ({ cell: c.rows[r], transpose: grid.layout.playTranspose?.(pi, r, ci) ?? 0 }))));
  const updates = await adplugRun(bytes, grid.stream.updates, path.basename(f), ticksPerRow, bankOf(f));
  const regs = new Uint8Array(256), on = new Array<boolean>(voices).fill(false), wrong: string[] = [];
  let notes = 0, drums = 0;
  // The song starts over in its last update, so the last row holds more than its own events.
  for (let k = 0; k < Math.floor(grid.stream.updates / ticksPerRow); k++) {
    const keyed = new Set<number>(), hit = new Set<number>(), writes: Array<[number, number]> = [];
    const say = (text: string): void => { wrong.push(`row ${k}: ${text}`); };
    for (let u = Math.max(1, k * ticksPerRow); u < (k + 1) * ticksPerRow; u++) {
      if (updates[u - 1].row !== k) say(`the cursor is on row ${updates[u - 1].row} in update ${u}`);
      writes.push(...updates[u - 1].writes);
    }
    for (const [reg, v] of writes) {
      if (reg >= 0xb0 && reg < 0xb0 + voices && v & 0x20) keyed.add(reg - 0xb0);
      if (reg === 0xbd) DRUM.forEach((d, i) => { if (v & ~regs[0xbd] & d.bit) hit.add(voices + i); });
      regs[reg] = v;
    }
    const wrote = (reg: number, v: number): boolean => writes.some(([r, w]) => r === reg && w === v);
    rows[k].forEach(({ cell, transpose }, ch) => {
      const midi = noteValueToMidi(cell.note);
      if (midi !== null) {
        const type = has(cell, CMF_FX.velocity)!, stored = has(cell, CMF_FX.channelVolume)!, d = ch >= voices ? DRUM[ch - voices] : null;
        const volume = type === 2 ? Math.max(stored - 4, 0) : type === 3 ? Math.min(stored + 4, 63) : stored;
        const level = (grid.sounds[cell.instrument - 1].registers[d?.bits ?? 3] & 0xc0) + (volume ^ 63);
        if (!wrote(d?.level ?? 0x43 + Math.floor(ch / 3) * 8 + ch % 3, level)) say(`column ${ch} level ${level} is not written`);
        if (d) {
          drums++;
          if (!hit.delete(ch)) say(`drum ${ch} is not hit`);
          const low = writes.filter(([r]) => r === 0xa0 + d.voice), high = writes.filter(([r]) => r === 0xb0 + d.voice);
          if (!low.some(([, v], i) => Math.abs(midiOf(v, high[i]?.[1] ?? 0) - midi - transpose) < 0.5)) say(`drum ${ch} never sounds MIDI ${midi + transpose}`);
        } else {
          notes++;
          if (!keyed.delete(ch)) say(`voice ${ch} is not keyed`);
          if (Math.abs(midiOf(regs[0xa0 + ch], regs[0xb0 + ch]) - midi) > 0.5) say(`voice ${ch} sounds MIDI ${midiOf(regs[0xa0 + ch], regs[0xb0 + ch])}, the cell is ${midi}`);
          on[ch] = has(cell, CMF_FX.keyOff) === undefined;
        }
      } else if (cell.note) on[ch] = false;
      if (ch < voices && !!(regs[0xb0 + ch] & 0x20) !== on[ch]) say(`voice ${ch} key ${regs[0xb0 + ch] & 0x20}, cells ${on[ch]}`);
    });
    for (const v of [...keyed, ...hit]) say(`the player starts column ${v}, no cell shows it`);
  }
  return { notes, drums, wrong };
}

type Change = (c: TrackerCell) => TrackerCell | null;
const higher: Change = (c) => (c.note > 0 && c.note < 90 ? { ...c, note: c.note + 1 } : null);
const EDITS: Record<string, (song: TrackerSong) => Change> = {
  note: () => higher,
  drum: (song) => { const drums = new Set(song.patterns.flatMap((p) => p.channels.slice(6).flatMap((c) => c.rows))); return (c) => (drums.has(c) ? higher(c) : null); },
  clear: () => (c) => (c.note > 0 && c.note < 97 ? { ...c, note: 0, instrument: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 } : null),
  instrument: () => (c) => (c.instrument ? { ...c, instrument: c.instrument === 1 ? 2 : 1 } : null),
  loudness: () => (c) => effectEdit(c, [CMF_FX.velocity], (v) => v % 3 + 1),
  volume: () => (c) => effectEdit(c, [CMF_FX.channelVolume], (v) => (v > 40 ? v - 9 : v + 9)),
};

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (url: string) => {
    const file = path.join(ROOT, 'public', url.split('?')[0]);
    return new Response(readFileSync(file), { headers: { 'Content-Type': file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' } });
  });
});
afterEach(() => setGridBaseline(null));
afterAll(() => { invalidateAdPlugModule(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Ken's AdLib Music: the grid is what the player plays", () => {
  it('every row of every song as loaded', async () => {
    expect(SONGS).toHaveLength(41);
    const wrong: Record<string, string[]> = {}, hidden: Record<string, number> = {}, steps: Record<number, number> = {};
    let notes = 0, drums = 0;
    for (const f of SONGS) {
      const grid = gridOf(f), res = await compare(f, read(f), grid);
      if (res.wrong.length) wrong[f] = [`${res.wrong.length}`, ...res.wrong.slice(0, 3)];
      if (!res.notes) (wrong[f] ??= []).push('no notes');
      if (grid.hidden) hidden[f] = grid.hidden;
      steps[grid.stream.ticksPerRow] = (steps[grid.stream.ticksPerRow] ?? 0) + 1;
      notes += res.notes;
      drums += res.drums;
    }
    process.stdout.write(`[ksm] ${notes} notes and ${drums} drums in ${SONGS.length} songs, hidden ${JSON.stringify(hidden)}, updates a row ${JSON.stringify(steps)}\n`);
    expect(wrong).toEqual({});
  }, 180_000);

  it('every row after an edit of each kind, through the exporter', async () => {
    const made: Record<string, number> = {};
    for (const f of EDITED) for (const [kind, change] of Object.entries(EDITS)) {
      const song = await load(f), label = `${kind} in ${f}`;
      expect(song.uadePatternLayout?.formatId, label).toBe(KSM_FORMAT_ID);
      setGridBaseline(baselineOf(song.patterns));
      if (!editOnce(song, change(song))) continue;
      const out = await exportKsm(song);
      expect(out.warnings, label).toEqual([]);
      expect(Buffer.compare(out.data, read(f)), label).not.toBe(0);
      const grid = gridOf(f, out.data), loaded = gridOf(f).sounds;
      expect((await compare(f, out.data, grid)).wrong, label).toEqual([]);
      expect(noteStarts(grid, (i) => grid.sounds[i - 1].registers.join()), label).toEqual(noteStarts(song, (i) => loaded[i - 1].registers.join()));
      expect(Buffer.compare(new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!)), out.data), label).toBe(0);
      made[kind] = (made[kind] ?? 0) + 1;
    }
    process.stdout.write(`[ksm] edits ${JSON.stringify(made)} in ${EDITED.length} songs\n`);
    for (const kind of Object.keys(EDITS)) expect(made[kind], kind).toBe(EDITED.length);
  }, 180_000);

  it('an instrument edit changes the sound', async () => {
    const song = await load(PLAIN), loudness = (b: Uint8Array): Promise<number[]> => adplugLoudness(b, 8, 'song.ksm', () => 0x3ffff);
    setGridBaseline(baselineOf(song.patterns));
    expect(editOnce(song, EDITS.instrument(song))).toBe(true);
    const before = await loudness(read(PLAIN)), after = await loudness(new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!)));
    expect(Math.max(...before.map((v, i) => Math.abs(after[i] - v) / v))).toBeGreaterThan(0.02);
  });
});

describe("Ken's AdLib Music: loading, saving and refusals", () => {
  it('opens every song with its own grid and saves it unedited byte-identical', async () => {
    for (const f of SONGS) {
      const song = await load(f);
      expect(song.uadePatternLayout?.formatId, f).toBe(KSM_FORMAT_ID);
      expect(song.uadeCompanionFiles?.has('insts.dat'), f).toBe(true);
      expect(liveEditRoute(song), f).toEqual({ route: 'adplug-module', engine: null });
      expect(selectNativeExporter(song)?.id, f).not.toBe('adPlug');
      setGridBaseline(baselineOf(song.patterns));
      const out = await exportKsm(song);
      expect(Buffer.compare(out.data, read(f)), f).toBe(0);
      expect(out.warnings, f).toEqual([]);
    }
  }, 120_000);

  it('opens a song alone with the standard instrument file, and with a broken one without a grid of its own', async () => {
    const alone = await load(PLAIN, read(PLAIN), null);
    expect(alone.uadePatternLayout?.formatId).toBe(KSM_FORMAT_ID);
    expect(alone.instruments.map((i) => i.name)).toEqual((await load(PLAIN)).instruments.map((i) => i.name));
    expect(ksmGrid(read(PLAIN), PLAIN, new Uint8Array(100))).toBeNull();
    expect((await load(PLAIN, read(PLAIN), new Uint8Array(100)))?.uadePatternLayout?.formatId).not.toBe(KSM_FORMAT_ID);
  });

  it('plays the edit of a saved project after it is opened again', async () => {
    const song = await load(PLAIN), baseline = baselineOf(song.patterns);
    setGridBaseline(baseline);
    expect(editOnce(song, higher)).toBe(true);
    const played = new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!));
    expect(Buffer.compare(played, read(PLAIN))).not.toBe(0);
    const { patterns, instruments, adplugFileData, adplugFileName, adplugTicksPerRow, uadeCompanionFiles } = song;
    const back = await restoreFromStoredBytes({ patterns, instruments, engine: { adplugFileData, adplugFileName, adplugTicksPerRow, uadeCompanionFiles } } as unknown as Parameters<typeof restoreFromStoredBytes>[0], baseline);
    expect(back.reason).toBeUndefined();
    const reopened = { ...song, ...(back.song.engine as unknown as TrackerSong), patterns: back.song.patterns };
    expect((back.song.engine as unknown as TrackerSong).uadePatternLayout?.formatId).toBe(KSM_FORMAT_ID);
    setGridBaseline(back.baseline);
    expect(Buffer.compare(new Uint8Array(adplugModuleForPlay(reopened, reopened.adplugFileData!)), played)).toBe(0);
  });

  it('refuses what the song has no bytes for', () => {
    const { layout, patterns, sounds } = gridOf(PLAIN);
    const cells = patterns.flatMap((p, pi) => p.channels.flatMap((c, ci) => c.rows.map((cell, r) => ({ pi, r, ci, cell }))));
    const empty = cells.find((c) => !c.cell.note)!, note = cells.find((c) => c.cell.note > 0 && c.cell.note < 97)!;
    const on = (at: typeof note, cell: Partial<TrackerCell>) => layout.effectPatches!(at.pi, at.r, at.ci, { ...at.cell, ...cell }).refusal;
    expect(on(empty, { note: 49 })).toMatch(/stores no byte|stores no note/);
    expect(on(note, { instrument: sounds.length + 1 })).toBe(`the song has no instrument ${sounds.length + 1}`);
    expect(on(note, { note: 1 })).toMatch(/no pitch for this note/);
    expect(on(note, effectEdit(note.cell, [CMF_FX.velocity], () => 4)!)).toMatch(/loudness of a note/);
    expect(on(note, effectEdit(note.cell, [CMF_FX.channelVolume], () => 0x40)!)).toMatch(/00 to 3F/);
    expect(on(note, {})).toBeNull();
  });

  it('names a note the player would not play as the grid shows', () => {
    const bytes = read(PLAIN), patterns = structuredClone(gridOf(PLAIN).patterns);
    expect(ksmNotesNotPlayed(bytes, bytes, patterns)).toEqual([]);
    patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).find((c) => c.note > 0 && c.note < 95)!.note++;
    expect(ksmNotesNotPlayed(bytes, bytes, patterns)).toHaveLength(1);
  });
});
