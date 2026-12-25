/**
 * An AdLib Tracker 2 project saved before 2026-12-25 lost most of its song's commands on the first export: its cells hold the
 * numbers of an older effect table, and each one that differs from the file was written over it as if typed.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { extractAdPlugPatterns, invalidateAdPlugModule } from '@/lib/import/formats/AdPlugWasmExtractor';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { playerCells } from '@/lib/import/formats/__tests__/adplugPlayerCells';
import { exportA2m, type CreateA2mEdit } from '@/lib/export/A2mExporter';
import { xmEffectToString } from '@/lib/xmConversions';
import { baselineOf, type GridBaseline } from '../gridBaseline';
import { restoreFromStoredBytes } from '../restoreFromStoredBytes';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { Pattern } from '@/types/tracker';

const warning = vi.hoisted(() => vi.fn());
vi.mock('@stores/useNotificationStore', async (original) => {
  const real = await original<typeof import('@stores/useNotificationStore')>();
  return { ...real, notify: { ...real.notify, warning } };
});

const root = path.resolve(__dirname, '../../../..');
const KULJE = 'AdLib Tracker 2/Nula/kulje.a2m', FRESH = 'AdLib Tracker 2/Nula/fresh.a2m', RAID = 'Boom Tracker/Fabe/raid.cff';
const create: CreateA2mEdit = async () => (await import('../../../../public/a2m/A2mEdit.js')).default({ locateFile: (f: string) => path.join(root, 'public/a2m', f) });

function bytesOf(rel: string): ArrayBuffer {
  const b = readFileSync(path.join(root, 'public/data/songs/ad-lib', rel));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

/** cmodCmdToXM as committed before the change (git show 71d14c52ef). */
function before(cmd: number, param: number): [number, number] {
  const table: Record<number, [number, number]> = {
    1: [1, param], 2: [2, param], 3: [3, param], 4: [4, param], 5: [5, param], 6: [6, param], 7: [0, param], 8: [14, param],
    9: [10, param << 4], 10: [10, param & 0x0f], 11: [13, param], 12: [11, param], 13: [15, param], 14: [15, param], 15: [12, param],
  };
  return table[cmd] ?? [0, 0];
}

interface Saved { song: TrackerSong; baseline: GridBaseline }
async function saved(rel: string, table?: typeof before): Promise<Saved> {
  const song = (await extractAdPlugPatterns(bytesOf(rel), path.basename(rel), undefined, undefined, table, !!table))!;
  return { song, baseline: baselineOf(song.patterns) };
}

async function reopen({ song, baseline }: { song: TrackerSong; baseline: GridBaseline | null }) {
  const { patterns, instruments, songPositions, ...engine } = song;
  const out = await restoreFromStoredBytes({
    patterns, instruments, order: songPositions, bpm: song.initialBPM, speed: song.initialSpeed, metadata: {}, originalModuleData: null, engine,
  } as unknown as Parameters<typeof restoreFromStoredBytes>[0], baseline);
  return { ...out, tracker: { ...song, ...out.song.engine, patterns: out.song.patterns, instruments: out.song.instruments, songPositions: out.song.order } as TrackerSong };
}

type Command = { command: number; param: number };
async function commands(file: ArrayBuffer, name: string, shape: readonly Pattern[]): Promise<Map<string, Command>> {
  const at = await playerCells(file, name), out = new Map<string, Command>();
  shape.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((_, r) => {
    const cell = at(p, c, r);
    if (cell.command || cell.param) out.set(`${p}:${c}:${r}`, cell);
  })));
  return out;
}

/** The player's commands of the file that the exported song no longer holds, or holds differently. */
async function lost(rel: string, song: TrackerSong): Promise<string[]> {
  const data = (await exportA2m(song, create)).data;
  const want = await commands(bytesOf(rel), 'a.a2m', song.patterns);
  const have = await commands(data.slice().buffer as ArrayBuffer, 'a.a2m', song.patterns);
  expect(want.size).toBeGreaterThan(500);
  return [...want].filter(([k, v]) => have.get(k)?.command !== v.command || have.get(k)?.param !== v.param).map(([k]) => k);
}

const shown = (p: Pattern, c: number, r: number): string => xmEffectToString(p.channels[c].rows[r].effTyp, p.channels[c].rows[r].eff);
/** The first place whose player command the two tables show differently. */
async function find(rel: string, song: TrackerSong): Promise<[number, number, number]> {
  const hit = [...await commands(bytesOf(rel), path.basename(rel), song.patterns)].find(([, v]) => v.command > 6 && v.param);
  if (!hit) throw new Error(`${rel} has no such command`);
  return hit[0].split(':').map(Number) as [number, number, number];
}

describe('a project saved with the old AdPlug effect table', () => {
  beforeAll(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', async (url: string) => {
      const file = path.join(root, 'public', url.split('?')[0]);
      return new Response(readFileSync(file), { headers: { 'Content-Type': file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' } });
    });
  });
  beforeEach(() => { warning.mockClear(); });
  afterAll(() => { invalidateAdPlugModule(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it.each([KULJE, FRESH])('%s keeps every command of the file, with and without a baseline', async (rel) => {
    const old = await saved(rel, before);
    for (const baseline of [old.baseline, null]) {
      const out = await reopen({ song: old.song, baseline });
      const gone = await lost(rel, out.tracker);
      expect(gone, `${gone.length} commands of the file are gone`).toEqual([]);
      expect(out.redecoded).toBe(true);
      const exported = (await exportA2m(out.tracker, create)).data;
      expect(Buffer.from(exported).equals(Buffer.from(bytesOf(rel)))).toBe(true);
    }
    expect(warning).not.toHaveBeenCalled();
  }, 120_000);

  it('raid.cff shows the effects its player plays, and the instruments and engine fields of a fresh load', async () => {
    const out = await reopen(await saved(RAID, before));
    const now = await parseModuleToSong(new File([bytesOf(RAID)], 'raid.cff'));
    expect(shown(out.song.patterns[0], 0, 0)).toBe('037');
    expect(out.song.patterns.map((p) => p.channels.map((ch) => ch.rows))).toEqual(now.patterns.map((p) => p.channels.map((ch) => ch.rows)));
    expect(out.song.instruments).toEqual(now.instruments);
    expect(Object.keys(out.song.engine).sort()).toEqual(expect.arrayContaining(['adplugFileData', 'adplugFileName']));
  }, 60_000);

  it.each([true, false])('keeps an edit, in today\'s numbers (baseline: %s)', async (hasBaseline) => {
    const { song, baseline } = await saved(KULJE, before);
    const [p, c, r] = await find(KULJE, song);
    const rows = song.patterns[p].channels[c].rows;
    const empty = song.patterns[0].channels[1].rows.map((cell, i) => ({ cell, i })).filter(({ cell }) => !cell.note && !cell.effTyp && !cell.eff);
    const [typed, unclear] = empty;
    rows[r] = { ...rows[r], note: 37, instrument: 2 }; // only the note: the effect is still the file's
    Object.assign(typed.cell, { note: 40, instrument: 1, effTyp: 13, eff: 2 }); // the old number of a position jump
    Object.assign(unclear.cell, { note: 41, instrument: 1, effTyp: 15, eff: 6 }); // two commands showed as F
    const out = await reopen({ song, baseline: hasBaseline ? baseline : null });
    const now = (await saved(KULJE)).song;
    expect(out.song.patterns[p].channels[c].rows[r]).toMatchObject({ note: 37, instrument: 2, effTyp: now.patterns[p].channels[c].rows[r].effTyp, eff: now.patterns[p].channels[c].rows[r].eff });
    expect(out.song.patterns[0].channels[1].rows[typed.i]).toMatchObject({ note: 40, instrument: 1, effTyp: 11, eff: 2 });
    const file = now.patterns[0].channels[1].rows[unclear.i];
    expect(out.song.patterns[0].channels[1].rows[unclear.i]).toMatchObject({ note: 41, instrument: 1, effTyp: file.effTyp, eff: file.eff });
    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning.mock.calls[0][0]).toContain('1 edited effect');
    expect(await lost(KULJE, out.tracker)).toEqual((await commands(bytesOf(KULJE), 'a.a2m', now.patterns)).has(`0:1:${typed.i}`) ? [`0:1:${typed.i}`] : []);
  }, 60_000);

  it.each([true, false])('keeps the commands of a song with a pattern added at the front (baseline: %s)', async (hasBaseline) => {
    const { song, baseline } = await saved(FRESH, before);
    const now = (await saved(FRESH)).song;
    const patterns = [structuredClone(song.patterns[2]), ...song.patterns];
    const out = await reopen({ song: { ...song, patterns }, baseline: hasBaseline ? baseline : null });
    const cells = (list: readonly Pattern[]) => list.map((pat) => pat.channels.map((ch) => ch.rows));
    expect(cells(out.song.patterns)).toEqual(cells([now.patterns[2], ...now.patterns]));
    expect(warning).not.toHaveBeenCalled();
  }, 60_000);

  it.each([true, false])('takes the filled in instrument off a row whose note was edited (baseline: %s)', async (hasBaseline) => {
    const DFM = 'Digital FM/Silent Mode/smkerem.dfm';
    const { song, baseline } = await saved(DFM, before), now = (await saved(DFM)).song;
    // Not in the file: the instrument of an earlier row on a row with an effect, which Digital-FM cannot store together.
    const [p, c, r] = song.patterns.flatMap((pat, i) => pat.channels.flatMap((ch, v) => ch.rows.map((cell, row) => ({ cell, at: [i, v, row] }))))
      .find(({ cell, at: [i, v, row] }) => { const is = now.patterns[i].channels[v].rows[row]; return cell.note > 12 && cell.note < 90 && cell.instrument && !is.instrument && is.effTyp; })!.at;
    song.patterns[p].channels[c].rows[r].note++;
    const out = await reopen({ song, baseline: hasBaseline ? baseline : null });
    const want = structuredClone(now.patterns);
    want[p].channels[c].rows[r].note++;
    expect(out.song.patterns.map((pat) => pat.channels.map((ch) => ch.rows))).toEqual(want.map((pat) => pat.channels.map((ch) => ch.rows)));
    expect(out.redecoded).toBe(true);
  }, 60_000);

  it('a project saved with today\'s table reopens unchanged and exports byte-identical', async () => {
    const { song, baseline } = await saved(KULJE);
    const first = await reopen({ song, baseline });
    expect(first.song.patterns).toEqual(song.patterns);
    expect(Buffer.from((await exportA2m(first.tracker, create)).data).equals(Buffer.from(bytesOf(KULJE)))).toBe(true);
    // An F typed today is a speed and stays one; so does everything on the second reopening.
    Object.assign(first.song.patterns[0].channels[0].rows[3], { effTyp: 15, eff: 6 });
    const second = await reopen({ song: first.tracker, baseline: first.baseline });
    expect(second.song.patterns).toEqual(first.song.patterns);
    // A pattern added today: nothing is translated.
    const more = { ...first.tracker, patterns: [...first.song.patterns, structuredClone(first.song.patterns[0])] };
    expect((await reopen({ song: more, baseline: first.baseline })).song.patterns).toEqual(more.patterns);
    expect(warning).not.toHaveBeenCalled();
  }, 60_000);
});
