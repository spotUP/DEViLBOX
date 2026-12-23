/**
 * Visual Composer (.rol): the exact register writes of the real player (the shipped AdPlug WASM) in every player update, next
 * to what the grid's cells say, as loaded and after an edit of each kind. ROL_CORPUS=1 runs every song of the folder.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Pattern, TrackerCell } from '@/types';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseModuleToSong } from '../../parseModuleToSong';
import { adplugModuleForPlay, exportRol } from '@/lib/export/CmfExporter';
import { selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { restoreFromStoredBytes } from '@/lib/song/restoreFromStoredBytes';
import { NOTE_OFF_VALUE, noteValueToMidi } from '@/lib/tracker/noteValue';
import { CMF_FX, cmfEffectToString } from '../cmfEffectGlyphs';
import { joEffectsOf, joSetEffects } from '../jesperOlsenCells';
import { readBank, rolBank, rolNotice } from '../rolBank';
import { ROL_FORMAT_ID, rolGrid, type RolGrid } from '../rolGrid';
import { adplugLoudness, adplugRun, adplugUpdates, editOnce, effectEdit, ROOT } from './cmfAdPlugTicks';

const DIR = path.join(ROOT, 'public/data/songs/ad-lib/Visual Composer');
const every = (readdirSync(DIR, { recursive: true }) as string[]).filter((f) => /\.rol$/i.test(f)).sort();
/** Songs with an instrument the bank does not have. */
const SILENT = ['entrtain', 'hrtsol3', 'barrica', 'channels', 'straw'].map((n) => `_unknown/${n}.rol`);
const PLAIN = '_unknown/romanza.rol';
const SONGS = process.env.ROL_CORPUS ? every : [...new Set([PLAIN, ...SILENT, ...every.filter((_, i) => i % 16 === 0)])];
const read = (f: string) => new Uint8Array(readFileSync(path.join(DIR, f)));
const load = (f: string) => parseModuleToSong(new File([read(f)], path.basename(f))) as Promise<TrackerSong>;
const gridOf = (bytes: Uint8Array, file: string): RolGrid => rolGrid(bytes, file, new Set(rolBank().keys()))!;

type Write = [number, number];
const OPERATOR = [0, 1, 2, 8, 9, 10, 16, 17, 18];
const DRUM_OPERATOR = [0x14, 0x12, 0x15, 0x11];
/** The player's own pitch table, 25 rows of 12, read from its source. */
const PITCH = (() => {
  const source = readFileSync(path.join(ROOT, 'wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src/composer.cpp'), 'utf8');
  const from = source.indexOf('{', source.search(/skFNumNotes\s*\[[^=;]*=/)), numbers = source.slice(from, source.indexOf(';', from)).match(/\b\d+\b/g)!.map(Number);
  if (numbers.length !== 300) throw new Error(`pitch table of ${numbers.length} numbers`);
  return Array.from({ length: 25 }, (_, r) => numbers.slice(r * 12, r * 12 + 12));
})();

/** The register writes the cells call for, update by update: the cells and the bank, no song bytes. */
function cellUpdates(patterns: Pattern[], names: string[], rhythm: boolean): { writes: Write[][]; notes: number } {
  const bank = rolBank(), silent = Array.from({ length: 11 }, () => 0);
  const voice = patterns[0].channels.map(() => ({ note: 0, on: false, high: 0, half: 0, row: PITCH[0], volume: 127, level: 0 }));
  let drums = rhythm ? 0x20 : 0, notes = 0, out: Write[] = [];
  let lastBend = -1, lastRow = PITCH[0], lastHalf = 0;

  const pitch = (v: number, note: number, on: boolean): void => {
    const s = voice[v], n = Math.max(0, Math.min(95, note + s.half)), f = s.row[n % 12];
    Object.assign(s, { note, on, high: Math.floor(n / 12) << 2 | f >> 8 & 3 });
    out.push([0xa0 + v, f & 0xff], [0xb0 + v, s.high | (on ? 0x20 : 0)]);
  };
  const level = (v: number): number => {
    const s = voice[v], t = s.volume * (63 - (s.level & 63));
    // A volume above 7F (rush.rol) takes this below zero; the chip register keeps the low 8 bits.
    return (63 - Math.trunc((2 * t + 127) / 254) | s.level & 0xc0) & 0xff;
  };
  const isDrum = (v: number, from: number): boolean => rhythm && v >= from;
  const play = (v: number, note: number): void => {
    if (!isDrum(v, 6)) {
      out.push([0xb0 + v, voice[v].high]);
      voice[v].on = false;
      if (note !== -12) pitch(v, note, true);
      return;
    }
    const bit = 1 << 10 - v;
    drums &= ~bit;
    out.push([0xbd, drums]);
    voice[v].on = false;
    if (note === -12) return;
    if (v === 8) { pitch(8, note, false); pitch(7, note + 7, false); } else if (v === 6) pitch(6, note, false);
    voice[v].on = true;
    drums |= bit;
    out.push([0xbd, drums]);
  };
  const bend = (v: number, value: number): void => {
    if (isDrum(v, 6)) return;
    const s = voice[v], by = (value - 0x2000) * 25;
    if (by !== lastBend) {
      // The middle value is unsigned in the player, so a bend down is divided as a large positive number.
      const step = Math.floor((by >>> 0) / 0x2000) << 16 >> 16;
      let fine: number;
      if (step < 0) {
        const down = 24 - step;
        lastHalf = -Math.trunc(down / 25);
        fine = (down - 24) % 25;
        if (fine) fine = 25 - fine;
      } else { lastHalf = Math.trunc(step / 25); fine = step % 25; }
      lastRow = PITCH[fine];
      lastBend = by;
    }
    s.row = lastRow; s.half = lastHalf;
    pitch(v, s.note, s.on);
  };

  if (rhythm) { pitch(8, 24, false); pitch(7, 31, false); }
  const writes: Write[][] = [];
  for (const p of patterns) for (let r = 0; r < p.length; r++) {
    out = [];
    p.channels.forEach((channel, v) => {
      const cell = channel.rows[r], s = voice[v], fx = new Map(joEffectsOf(cell)), drum = isDrum(v, 7);
      if (cell.instrument) {
        const i = bank.get(names[cell.instrument - 1].toLowerCase()) ?? silent;
        s.level = drum ? i[2] : i[3];
        const op = drum ? DRUM_OPERATOR[v - 7] : OPERATOR[v];
        out.push([0x20 + op, i[0]], [0x40 + op, drum ? level(v) : i[2]], [0x60 + op, i[4]], [0x80 + op, i[6]]);
        if (!drum) out.push([0xc0 + v, i[10]]);
        out.push([0xe0 + op, i[8]]);
        if (!drum) out.push([0x23 + op, i[1]], [0x43 + op, level(v)], [0x63 + op, i[5]], [0x83 + op, i[7]], [0xe3 + op, i[9]]);
      }
      const volume = fx.get(CMF_FX.channelVolume);
      if (volume !== undefined) { s.volume = volume; out.push([0x40 + (drum ? DRUM_OPERATOR[v - 7] : OPERATOR[v] + 3), level(v)]); }
      const number = fx.get(CMF_FX.noteByte) ?? noteValueToMidi(cell.note);
      if (cell.note === NOTE_OFF_VALUE) play(v, -12); else if (number !== null) { notes++; play(v, number - 12); }
      const high = fx.get(CMF_FX.bendHigh);
      if (high !== undefined) bend(v, high << 7 | (fx.get(CMF_FX.bendLow) ?? 0));
    });
    writes.push(out);
  }
  return { writes, notes };
}

async function compare(bytes: Uint8Array, file: string, grid = gridOf(bytes, file)): Promise<{ wrong: string | null; notes: number; updates: number; count: number }> {
  const cells = cellUpdates(grid.patterns, grid.instruments, grid.header.rhythm), player = await adplugUpdates(bytes, grid.rowCount, 'song.rol');
  const at = player.findIndex((w, i) => JSON.stringify(w) !== JSON.stringify(cells.writes[i]));
  return {
    wrong: at < 0 ? null : `update ${at + 1}: player ${JSON.stringify(player[at])}, cells ${JSON.stringify(cells.writes[at])}`,
    notes: cells.notes, updates: player.length, count: player.reduce((n, w) => n + w.length, 0),
  };
}

const PLAYED = (c: TrackerCell) => noteValueToMidi(c.note) !== null;
const EDITS: Record<string, (c: TrackerCell) => TrackerCell | null> = {
  note: (c) => (PLAYED(c) ? { ...c, note: c.note + 1 } : null),
  'note off': (c) => (PLAYED(c) ? { ...c, note: NOTE_OFF_VALUE } : null),
  'note on a rest': (c) => (c.note === NOTE_OFF_VALUE ? { ...c, note: 49 } : null),
  instrument: (c) => (c.instrument ? { ...c, instrument: c.instrument === 1 ? 2 : 1 } : null),
  volume: (c) => effectEdit(c, [CMF_FX.channelVolume], (v) => (v === 0x35 ? 0x36 : 0x35)),
  bend: (c) => effectEdit(c, [CMF_FX.bendHigh], (v) => (v === 0x47 ? 0x48 : 0x47)),
  tempo: (c) => effectEdit(c, [CMF_FX.tempoPart], (v) => v ^ 0x40),
};
/** Cells with the instrument by name: another first use of a name renumbers the list. */
const cellsOf = (patterns: Pattern[], names: string[]) => patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument ? names[r.instrument - 1].toLowerCase() : '', joEffectsOf(r)])));

afterEach(() => setGridBaseline(null));

describe('Visual Composer: the grid is what the player plays', () => {
  it('has the songs the test names, and reads the bank the player is built with', () => {
    expect(every).toHaveLength(247);
    expect(SONGS.filter((f) => !every.includes(f))).toEqual([]);
    expect([...rolBank()]).toEqual([...readBank(new Uint8Array(readFileSync(path.join(DIR, '_unknown/standard.bnk'))))]);
  });

  it('every register write of every update', async () => {
    const wrong: string[] = [], total = { songs: 0, updates: 0, notes: 0, writes: 0 };
    for (const file of SONGS) {
      const res = await compare(read(file), file);
      if (res.wrong) wrong.push(`${file}: ${res.wrong.slice(0, 600)}`);
      total.songs++; total.updates += res.updates; total.notes += res.notes; total.writes += res.count;
    }
    console.log('compared', total, 'wrong songs', wrong.length);
    expect(wrong).toEqual([]);
    expect(total.notes).toBeGreaterThan(0);
  }, 900_000);

  it('the reported row is the row that sounds, so the cursor is not one row ahead of the notes', async () => {
    for (const file of [...new Set([...SONGS, '_unknown/startrek.rol'])]) {
      const song = await load(file), rows = song.patterns.reduce((n, p) => n + p.length, 0);
      expect(song.patterns.slice(0, -1).every((p) => p.length === 64), file).toBe(true);
      // Update k + 1 writes the cells of row k (the test above); the reported row must be k too.
      const run = await adplugRun(read(file), rows, 'song.rol', song.adplugTicksPerRow);
      expect(run.findIndex((u, k) => u.row !== k), file).toBe(-1);
    }
    // A Creative Music File grid starts with an empty row, so there update k is row k.
    const dir = path.join(ROOT, 'public/data/songs/ad-lib'), cmf = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.cmf$/i.test(f)).sort()[0];
    const run = await adplugRun(new Uint8Array(readFileSync(path.join(dir, cmf))), 100, 'song.cmf');
    expect(run.map((u) => u.row), cmf).toEqual(run.map((_, k) => k + 1));
  }, 900_000);

  it('a voice soloed after another voice was soloed sounds, though the song sets its level only once', async () => {
    const bytes = read('_unknown/startrek.rol');
    const alone = await adplugLoudness(bytes, 9, 'song.rol', () => 1);
    const after = await adplugLoudness(bytes, 9, 'song.rol', (s) => (s < 3 ? 0x7ff : s < 6 ? 2 : 1));
    for (const s of [7, 8]) {
      expect(alone[s]).toBeGreaterThan(500);
      expect(after[s] / alone[s], `second ${s}`).toBeCloseTo(1, 1);
    }
  });

  it('solo of a melodic voice silences the drums, and a drum column sounds alone', async () => {
    // The song of the folder with the most drum hits, and its drum column with the most.
    const best = SONGS.map((file) => {
      const grid = gridOf(read(file), file);
      const hits = Array.from({ length: 11 }, (_, c) => (grid.header.rhythm ? grid.patterns.slice(0, 4).flatMap((p) => p.channels[c].rows).filter(PLAYED).length : 0));
      return { file, column: hits.indexOf(Math.max(...hits.slice(6)), 6), most: Math.max(...hits.slice(6)) };
    }).sort((a, b) => b.most - a.most)[0];
    expect(best.most, best.file).toBeGreaterThan(8);
    // Not the first seconds: the chip still rings from the song before.
    const total = async (mask: number) => (await adplugLoudness(read(best.file), 10, 'song.rol', () => mask)).slice(4).reduce((a, b) => a + b, 0);
    expect(await total(1 << best.column), `${best.file} column ${best.column + 1}`).toBeGreaterThan(100);
    expect(await total(1 << 11), `${best.file} with no column on`).toBeLessThan(10);
  });

  it('an instrument the bank does not have makes no sound, also when its key is released', async () => {
    const song = (name: string): string => SILENT.find((f) => f.endsWith(`${name}.rol`))!;
    // Every note of straw.rol is on such an instrument.
    const straw = await adplugLoudness(read(song('straw')), 30, 'straw.rol', () => 0x3ffff);
    expect(straw.length).toBe(30);
    expect(Math.max(...straw)).toBeLessThan(10);
    // channels.rol is one song: piano1, with fmair in rows 22-53, 78-109 and from 138 on (8 rows a second, end at 186).
    const channels = await adplugLoudness(read(song('channels')), 25, 'channels.rol', () => 0x3ffff);
    const silent = channels.flatMap((level, second) => (level < 10 ? [second] : []));
    expect(silent).toEqual([3, 4, 5, 10, 11, 12, 18, 19, 20, 21, 22, 23, 24]);
  }, 60_000);

  it('sees one changed note', async () => {
    const bytes = read(PLAIN), grid = gridOf(bytes, PLAIN);
    grid.patterns[0].channels.flatMap((c) => c.rows).find(PLAYED)!.note++;
    expect((await compare(bytes, PLAIN, grid)).wrong).toMatch(/^update /);
  });

  it('every register write after one edit of each kind, through the exporter and a reload', async () => {
    const made: Record<string, number> = {};
    for (const file of SONGS.filter((f) => !SILENT.includes(f)).slice(0, 24)) for (const [kind, change] of Object.entries(EDITS)) {
      const song = await load(file), names = gridOf(read(file), file).instruments;
      setGridBaseline(baselineOf(song.patterns));
      if (!editOnce(song, change)) continue;
      const out = await exportRol(song), label = `${kind} in ${file}`, grid = gridOf(out.data, file);
      expect(out.warnings, label).toEqual([]);
      expect(Buffer.compare(out.data, read(file)), label).not.toBe(0);
      expect(cellsOf(grid.patterns, grid.instruments), label).toEqual(cellsOf(song.patterns, names));
      expect((await compare(out.data, file)).wrong, label).toBeNull();
      expect(Buffer.compare(new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!)), out.data), label).toBe(0);
      made[kind] = (made[kind] ?? 0) + 1;
    }
    console.log('edits made', made);
    expect(Object.keys(made).sort()).toEqual(Object.keys(EDITS).sort());
  }, 900_000);
});

describe('Visual Composer: loading, saving and refusals', () => {
  it('opens with its own grid and saves unedited byte-identical', async () => {
    for (const file of SONGS.slice(0, 24)) {
      const song = await load(file);
      expect(song.uadePatternLayout?.formatId, file).toBe(ROL_FORMAT_ID);
      expect(selectNativeExporter(song)?.id, file).not.toBe('adPlug');
      setGridBaseline(baselineOf(song.patterns));
      const out = await exportRol(song);
      expect(Buffer.compare(out.data, read(file)), file).toBe(0);
      expect(out.warnings, file).toEqual([]);
    }
  }, 240_000);

  it('shows the tempo with letters of its own', () => {
    expect([cmfEffectToString(CMF_FX.tempoWhole, 1), cmfEffectToString(CMF_FX.tempoPart, 0x80)]).toEqual(['T01', 'M80']);
  });

  it('keeps a song with an instrument the bank does not have read-only, and says which', async () => {
    expect(every.filter((f) => rolNotice(read(f), f))).toEqual([...SILENT].sort());
    const file = SILENT[1], song = await load(file);
    expect(rolNotice(read(file), file)).toMatch(/does not have voxsynth\..*read-only/i);
    expect(Object.values(EDITS).some((change) => editOnce(song, change))).toBe(false);
  });

  it('gets its layout back from a saved session, with the edited cell kept', async () => {
    const song = await load(PLAIN), patterns = structuredClone(song.patterns), baseline = baselineOf(patterns);
    patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).find(PLAYED)!.note++;
    const restored = await restoreFromStoredBytes({
      patterns, instruments: song.instruments, order: song.songPositions, bpm: song.initialBPM, speed: song.initialSpeed,
      metadata: { name: song.name }, originalModuleData: null,
      engine: { adplugFileData: song.adplugFileData, adplugFileName: song.adplugFileName },
    } as unknown as Parameters<typeof restoreFromStoredBytes>[0], baseline);
    expect(restored.reason).toBeUndefined();
    expect((restored.song.engine as unknown as TrackerSong).uadePatternLayout?.formatId).toBe(ROL_FORMAT_ID);
    const names = gridOf(read(PLAIN), PLAIN).instruments;
    expect(cellsOf(restored.song.patterns, names)).toEqual(cellsOf(patterns, names));
  });

  it('refuses what the file has no bytes for, with the reason', () => {
    const { patterns, layout } = gridOf(read(PLAIN), PLAIN);
    const places = patterns.flatMap((p, pi) => p.channels.flatMap((c, ch) => c.rows.map((cell, r) => ({ pi, ch, r, cell }))));
    const refusal = (at: (typeof places)[number], change: Partial<TrackerCell>) => layout.effectPatches!(at.pi, at.r, at.ch, { ...at.cell, ...change }).refusal;
    const played = places.find((p) => PLAYED(p.cell) && !joEffectsOf(p.cell).length && !p.cell.instrument)!;
    const held = places.find((p) => !p.cell.note && !p.cell.instrument && !joEffectsOf(p.cell).length)!;
    expect(refusal(held, { note: 49 })).toMatch(/holds the row above/);
    expect(refusal(played, { instrument: 1 })).toMatch(/stores no instrument/);
    expect(refusal(played, { effTyp: CMF_FX.channelVolume, eff: 5 })).toMatch(/no room for one/);
    expect(refusal(played, { volume: 20 })).toMatch(/no volume column/);
    expect(refusal(played, {})).toBeNull();
    const loud = places.find((p) => joEffectsOf(p.cell).some(([t]) => t === CMF_FX.channelVolume))!, cell = { ...loud.cell };
    joSetEffects(cell, joEffectsOf(cell).map(([t, v]) => [t, t === CMF_FX.channelVolume ? 0x80 : v]));
    expect(refusal(loud, cell)).toMatch(/00 to 7F/);
  });

  it('refuses a file that ends inside a list', () => {
    expect(rolGrid(read(PLAIN).subarray(0, 600), PLAIN, null)).toBeNull();
  });
});
