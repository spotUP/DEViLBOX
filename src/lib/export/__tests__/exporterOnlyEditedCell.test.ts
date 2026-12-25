/**
 * The app's own path for one keystroke, per format: open the song, type into a cell (setCell), Export, open the result.
 *   - a changed note comes back, and no cell but the edited one (and the cells the grid changed with it) differs;
 *   - an instrument or an effect typed alone on an empty row comes back, or was refused, or the export names it: never silently lost.
 *
 * Not part of the normal run (see runIf below). Single formats: ROW=id1,id2. ONLY_CELL_OUT=<file>: every verdict as JSON lines (kept as each format finishes).
 */
import { describe, it, expect, vi } from 'vitest';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

// Opening some songs asks for the shared audio context; nothing plays here.
vi.mock('@/utils/audio-context', async (real) => {
  const any: unknown = new Proxy(() => undefined, { get: (_t, k) => (k === 'then' || typeof k === 'symbol' ? undefined : any), apply: () => any });
  return { ...(await real<object>()), getDevilboxAudioContext: () => any };
});

import type { Pattern, TrackerCell } from '@/types';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { importSong } from '@/engine/__tests__/helpers/liveSwapCheck';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { loadP40aCodec } from '@/lib/import/formats/thePlayer40Codec';
import { exportNativeSong, selectNativeExporter, resolveNativeExportSong } from '../nativeExportRouter';
import { LAYOUT_FIXTURES, NAMED_EXPORTERS } from './exporterFixtures.map';
import known from './exporterOnlyEditedCell.known.json';

const first = (dir: string, ext: RegExp = /./): string | undefined => {
  const at = `public/data/songs/${dir}`;
  const f = existsSync(at) ? readdirSync(at).filter((n) => !n.startsWith('.') && ext.test(n)).sort()[0] : undefined;
  return f && `${at}/${f}`;
};
/** Router entries the exporter fixture map has no song for. */
const EXTRA: Record<string, string | undefined> = {
  startrekkerAM: first('startrekker-am', /\.(mod|adsc)$/i), buz: first('jeskola', /\.buz$/i), t0ast: first('t0ast'), pt3: first('pt3', /\.pt3$/i), strc: first('ay-strc'),
  beRoTracker: first('berotracker'), proTrekkr: first('protrekkr-2', /\.ptk$/i), voices8: first('8 Voices'), v2m: first('v2', /\.v2m$/i),
  ansiMusic: first('ansi-music'), musicMaker: first('musicmaker-v8'), tfmMusicMaker: first('tfm-music-maker', /\.tfe$/i), dss: first('digital-sound-studio'),
  ned: first('nerdtracker-2', /\.ned$/i), dtm: first('digital-tracker-dtm'), gdmNative: first('general-digimusic'), rtmNative: first('real-tracker'),
  xrnsNative: first('renoise', /\.xrns$/i), psmNative: first('psm'), amfDsmi: first('advanced-music-format'), maxTrax: first('maxtrax'), mdx: first('mdx', /\.mdx$/i),
  hippel: first('hippel-coso'), midiLoriciel: first('midi-loriciel'),
};
const SONGS: Record<string, string> = Object.fromEntries(
  [...Object.entries(LAYOUT_FIXTURES), ...NAMED_EXPORTERS.map((n) => [n.id, n.fixture] as const), ...Object.entries(EXTRA)]
    .filter((e): e is [string, string] => !!e[1] && (!process.env.ROW || process.env.ROW.split(',').includes(e[0]))));

const FIELDS = ['note', 'instrument', 'volume', 'effTyp', 'eff', 'effTyp2', 'eff2'] as const satisfies ReadonlyArray<keyof TrackerCell>;
type At = { p: number; c: number; r: number };
const show = (x: TrackerCell | undefined): string => (x ? FIELDS.map((f) => x[f] ?? 0).join('/') : 'none');
const cellAt = (g: readonly Pattern[], { p, c, r }: At): TrackerCell | undefined => g[p]?.channels[c]?.rows[r];
const cellsOf = (g: readonly Pattern[]): At[] => g.flatMap((pat, p) => pat.channels.flatMap((ch, c) => ch.rows.map((_, r) => ({ p, c, r }))));
const isPitch = (n: number): boolean => n >= 1 && n <= 96;
const grid = (): Pattern[] => useTrackerStore.getState().patterns;

/** The files a two-file song needs next to it. */
function companionsOf(file: string): string[] {
  const [dir, name] = [dirname(file), basename(file)];
  const names = [name.replace(/\.spm$/i, '.sps'), /\.dtl$/i.test(name) ? 'db.lib' : name, /\.kh$/i.test(name) ? 'songplay' : name,
    name.replace(/^mdat\./i, 'smpl.'), name.replace(/^(jpn|qpa|tw|dns|sjs)\./i, 'smp.'), name.replace(/\.(4v|sng)$/i, '.set'), name.replace(/\.sng$/i, '.ins'),
    /\.sci$/i.test(name) ? `${name.slice(0, 3)}patch.003` : name, /\.ksm$/i.test(name) ? 'insts.dat' : name];
  return [...new Set(names)].filter((n) => n !== name && existsSync(join(dir, n))).map((n) => join(dir, n));
}

const scratch = mkdtempSync(join(tmpdir(), 'only-cell-'));

interface Trip { grid: Pattern[] | null; warnings: string[]; error?: string }
/** Export what the stores hold and open the result as the app does. */
async function trip(id: string, file: string): Promise<Trip> {
  let warnings: string[] = [];
  try {
    const out = await exportNativeSong(null, {});
    if (!out) return { grid: null, warnings, error: 'no export' };
    warnings = out.warnings;
    // A song saved in another format than it was loaded from is opened under the name it was saved with.
    const ext = (n: string): string => n.split('.').pop()!.toLowerCase();
    const converted = ['xm', 'it', 's3m', 'mod'].includes(ext(out.filename)) && ext(out.filename) !== ext(file);
    const at = join(scratch, id, converted ? out.filename : basename(file));
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, out.data);
    await importSong(at, companionsOf(file));
    return { grid: structuredClone(grid()), warnings };
  } catch (e) { return { grid: null, warnings, error: (e as Error).message }; }
}

type Verdict = 'ok' | 'refused' | 'named' | 'LOST' | 'OTHER CELLS' | 'WRONG REFUSAL' | 'not measured';
interface Probe { verdict: Verdict; detail: string }

/** `at` typed with `patch`: what the grid, the export and the reload make of it. `noise`: cells an unedited export already changes. */
async function probe(id: string, file: string, at: At, patch: Partial<TrackerCell>, noise: Set<string>): Promise<Probe> {
  await importSong(file, companionsOf(file));
  const was = structuredClone(cellAt(grid(), at)!);
  useTrackerStore.getState().setCell(at.c, at.r, patch, at.p);
  await vi.dynamicImportSettled(); // Hively writes the native step after a dynamic import
  const typed = cellAt(grid(), at)!;
  const fields = Object.keys(patch) as Array<typeof FIELDS[number]>;
  const refused = fields.every((f) => (typed[f] ?? 0) === (was[f] ?? 0));
  // Refused: the same edit past the refusal, to see whether the export would have held it.
  if (refused) useTrackerStore.setState((s) => { Object.assign(s.patterns[at.p].channels[at.c].rows[at.r], patch); });
  const want = structuredClone(grid());
  const back = await trip(id, file);
  const where = `p${at.p} c${at.c} r${at.r} ${show(was)} -> ${show(cellAt(want, at))}`;
  if (!back.grid) return { verdict: refused ? 'refused' : 'named', detail: `${where}: ${back.error}` };
  const got = cellAt(back.grid, at);
  const kept = fields.every((f) => (got?.[f] ?? 0) === (cellAt(want, at)![f] ?? 0));
  // The same change and nothing else on a cell that was not typed: the format plays one stored cell at several places
  // (a transposed play moves the note by the same step). Counted in the detail, not a fault.
  const shared = (x: At): boolean => {
    const [a, b] = [cellAt(want, x), cellAt(back.grid!, x)];
    return !!a && !!b && !!got && FIELDS.every((f) => (b[f] ?? 0) === (a[f] ?? 0)
      || (fields.includes(f) && (f === 'note' ? b.note - a.note === got.note - was.note : (a[f] ?? 0) === (was[f] ?? 0) && (b[f] ?? 0) === (got[f] ?? 0))));
  };
  const changed = cellsOf(want).filter((x) => !(x.p === at.p && x.c === at.c && x.r === at.r) && !noise.has(`${x.p}:${x.c}:${x.r}`) && show(cellAt(want, x)) !== show(cellAt(back.grid!, x)));
  const others = changed.filter((x) => !shared(x));
  const other = others[0] && `; ${others.length} other cells, first p${others[0].p} c${others[0].c} r${others[0].r} ${show(cellAt(want, others[0]))} -> ${show(cellAt(back.grid, others[0]))}`;
  const detail = `${where}, read back ${show(got)}${changed.length > others.length ? `; ${changed.length - others.length} cells share it` : ''}${other ?? ''}${back.warnings[0] ? `; warning: ${back.warnings[0].slice(0, 160)}` : ''}`;
  if (refused) return { verdict: kept && !other ? 'WRONG REFUSAL' : 'refused', detail };
  if (!kept) return { verdict: back.warnings.length > 0 ? 'named' : 'LOST', detail };
  return { verdict: other ? 'OTHER CELLS' : 'ok', detail };
}

const spread = <T>(all: T[], n: number): T[] => all.filter((_, i) => i % Math.max(1, Math.floor(all.length / n)) === 0).slice(0, n);

async function measure(id: string, file: string): Promise<{ exporter: string; note: Probe; instrument: Probe; effect: Probe }> {
  await importSong(file, companionsOf(file));
  const loaded = structuredClone(grid());
  const song = await resolveNativeExportSong(null);
  const exporter = (song && song !== 'cinter' && selectNativeExporter(song)?.id) || 'layout patch';
  const none = (detail: string): Probe => ({ verdict: 'not measured', detail });
  const plain = await trip(id, file);
  if (!plain.grid) return { exporter, note: none(`unedited export: ${plain.error}`), instrument: none(''), effect: none('') };
  const noise = new Set(cellsOf(loaded).filter((x) => show(cellAt(loaded, x)) !== show(cellAt(plain.grid!, x))).map((x) => `${x.p}:${x.c}:${x.r}`));
  const cells = cellsOf(loaded);
  const worst = (list: Probe[]): Probe => list.find((x) => ['LOST', 'OTHER CELLS', 'WRONG REFUSAL'].includes(x.verdict)) ?? list.find((x) => x.verdict === 'ok') ?? list[0] ?? none('no such cell');

  const notes: Probe[] = [];
  for (const at of spread(cells.filter((x) => isPitch(cellAt(loaded, x)!.note)), 4)) {
    const here = cellAt(loaded, at)!.note;
    for (const note of [here + 1, here - 1]) if (isPitch(note)) {
      notes.push(await probe(id, file, at, { note }, noise));
      if (notes.at(-1)!.verdict === 'ok') break;
    }
    if (notes.filter((n) => n.verdict === 'ok').length >= 2) break;
  }
  const blank = spread(cells.filter((x) => FIELDS.every((f) => !cellAt(loaded, x)![f])), 3);
  const used = cells.map((x) => cellAt(loaded, x)!);
  const instrument = used.find((x) => x.instrument > 0)?.instrument ?? 1;
  const effect = used.find((x) => x.effTyp > 0 && x.eff > 0) ?? { effTyp: 12, eff: 32 };
  const instruments: Probe[] = [], effects: Probe[] = [];
  for (const at of blank) {
    instruments.push(await probe(id, file, at, { instrument }, noise));
    effects.push(await probe(id, file, at, { effTyp: effect.effTyp, eff: effect.eff }, noise));
  }
  return { exporter, note: worst(notes), instrument: worst(instruments), effect: worst(effects) };
}

installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid'], ['bd', 'Bd'], ['davidwhittaker', 'DavidWhittaker'], ['digmug', 'DigMugEdit'], ['quartet', 'Quartet'], ['dtl', 'Dtl'], ['p40a', 'P40aEdit'], ['adplug', 'AdPlugPlayer']]);

// Opens every song about a dozen times (over half an hour in all): run on purpose, with ROW or ONLY_CELL_OUT set.
describe.runIf(process.env.ROW || process.env.ONLY_CELL_OUT)('an edited cell comes back from the export, alone', () => {
  it.each(Object.entries(SONGS))('%s', async (id, file) => {
    await loadP40aCodec(async () => (await import('../../../../public/p40a/P40aEdit.js')).default({ locateFile: (f: string) => join(process.cwd(), 'public/p40a', f) }));
    let row: Awaited<ReturnType<typeof measure>>;
    try { row = await measure(id, file); }
    catch (e) { const x: Probe = { verdict: 'not measured', detail: (e as Error).message }; row = { exporter: '', note: x, instrument: x, effect: x }; }
    finally { rmSync(join(scratch, id), { recursive: true, force: true }); }
    if (process.env.ONLY_CELL_OUT) appendFileSync(process.env.ONLY_CELL_OUT, JSON.stringify({ id, file, ...row }) + '\n');
    const faults = (['note', 'instrument', 'effect'] as const).filter((k) => ['LOST', 'OTHER CELLS', 'WRONG REFUSAL'].includes(row[k].verdict)).map((k) => `${k} ${row[k].verdict}`);
    const expected = (known as Record<string, string[]>)[id] ?? [];
    expect(faults.filter((f) => !expected.includes(f)), JSON.stringify(row)).toEqual([]);
  }, 240_000);
});
