/**
 * Projects of AdPlug's module player (A2M, AMD, CFF, DFM, DTM, FMC, MAD, MTR, SA2, SAT) saved before 2026-12-25 hold effect
 * cells of a wrong command table: a pattern break shown as a speed, a volume not shown at all. Taken as they are, every such
 * cell differs from the file and the next play or export writes it over the file's command.
 *
 * Both grids follow from the stored file, the one of that day and today's, so an old cell that shows the file's own command
 * the old way is known to be unedited, with or without a baseline. An effect the user typed becomes the command its number
 * stood for. Where the old grid showed two commands alike it is not guessed: the file's command at that place stays, or none,
 * and the user is told how many.
 *
 * Those projects also show the instrument in force on rows that store none. It is taken off again: on an edited row it would
 * be written into the file as if typed.
 */
import { cmodCmdToXM, extractAdPlugPatterns, type CmodUnits } from '@/lib/import/formats/AdPlugWasmExtractor';
import { baselineOf, cellIsEdited, extraBaselineOf, hashCell, type GridBaseline } from '@/lib/song/gridBaseline';
import { notify } from '@stores/useNotificationStore';
import type { Pattern, TrackerCell } from '@/types/tracker';

/** The command table of the importer before 2026-12-25, as it was. */
export function oldCmodCmdToXM(cmd: number, param: number): [number, number] {
  switch (cmd) {
    case 1: case 2: case 3: case 4: case 5: case 6: return [cmd, param];
    case 7: return [0, param];
    case 8: return [14, param];
    case 9: return [10, param << 4];
    case 10: return [10, param & 0x0f];
    case 11: return [13, param];
    case 12: return [11, param];
    case 13: case 14: return [15, param];
    case 15: return [12, param];
    default: return [0, 0];
  }
}

const key = (typ: number, val: number): number => typ * 0x1000 + val;

/** Today's effect by the old number, null where the old table showed different commands alike. */
function translations(units: CmodUnits): Map<number, [number, number] | null> {
  const out = new Map<number, [number, number] | null>();
  for (let cmd = 1; cmd <= 15; cmd++) {
    for (let param = 0; param < 256; param++) {
      const at = key(...oldCmodCmdToXM(cmd, param));
      out.set(at, out.has(at) ? null : cmodCmdToXM(cmd, param, units));
    }
  }
  out.set(key(0, 0), [0, 0]); // an effect the user cleared
  return out;
}

const effectOf = (c: TrackerCell): number => key(c.effTyp ?? 0, c.eff ?? 0);
const cellAt = (p: Pattern | undefined, c: number, r: number): TrackerCell | undefined => p?.channels[c]?.rows[r];

/** Positive: the save holds the old numbers, negative: today's. Only cells the two tables show differently count. */
function vote(old: readonly Pattern[], now: readonly Pattern[], isOld: (p: number, c: number, r: number, o: TrackerCell, n: TrackerCell) => number): number {
  let n = 0;
  now.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
    const was = old[p].channels[c].rows[r];
    if (effectOf(was) !== effectOf(cell)) n += isOld(p, c, r, was, cell);
  })));
  return n;
}

/** The file pattern a saved one shows: its own place unless another holds more of the same cells (patterns moved or copied). */
function sourceOf(pat: Pattern, at: number, old: readonly Pattern[]): Pattern | undefined {
  const score = (o: Pattern | undefined): number => {
    let n = 0;
    pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const was = cellAt(o, c, r);
      if (!was) return;
      if (was.note && was.note === cell.note && was.instrument === cell.instrument) n++;
      if (effectOf(was) && effectOf(was) === effectOf(cell)) n++;
    }));
    return n;
  };
  let best = old[at], most = score(best);
  for (const o of old) {
    const n = score(o);
    if (n > most) { best = o; most = n; }
  }
  return most ? best : undefined;
}

export interface AdPlugGridToday { patterns: Pattern[]; baseline: GridBaseline; baselineExtra: GridBaseline | null }

/** The saved grid in today's effect numbers with a baseline for it; null when the module player has no grid for the file. `patterns` is not changed. */
export async function migrateAdPlugEffects(
  patterns: Pattern[], file: ArrayBuffer, name: string, baseline?: GridBaseline | null, baselineExtra?: GridBaseline | null,
): Promise<AdPlugGridToday | null> {
  let units: CmodUnits | undefined; // stays unset for another player (A2M version 9 and up): its commands are never mapped
  const now = (await extractAdPlugPatterns(file, name, undefined, undefined, (cmd, param, u) => { units = u; return cmodCmdToXM(cmd, param, u); }, true))?.patterns;
  const old = (await extractAdPlugPatterns(file, name, undefined, undefined, oldCmodCmdToXM, true))?.patterns;
  const stored = (await extractAdPlugPatterns(file, name))?.patterns;
  if (!now || !old || !stored || !units) return null;

  const carried = (p: number, c: number, r: number): boolean => cellAt(now[p], c, r)?.instrument !== cellAt(stored[p], c, r)?.instrument;
  const wasFilledIn = !baseline || now.some((pat, p) => pat.channels.some((ch, c) => ch.rows.some((cell, r) => {
    const h = baseline[p]?.[c * ch.rows.length + r];
    return carried(p, c, r) && (h === hashCell(cell) || h === hashCell(old[p].channels[c].rows[r]));
  })));
  /** The grid without the filled in instruments, measured against the file as it is decoded today. */
  const asStored = (grid: AdPlugGridToday): AdPlugGridToday => (!wasFilledIn ? grid : {
    patterns: grid.patterns.map((pat, at) => {
      const source = sourceOf(pat, at, now), p = source ? now.indexOf(source) : -1;
      return { ...pat, channels: pat.channels.map((ch, c) => ({ ...ch, rows: ch.rows.map((cell, r) => (
        carried(p, c, r) && cell.instrument === cellAt(now[p], c, r)?.instrument ? { ...cell, instrument: 0 } : cell)) })) };
    }),
    baseline: baselineOf(stored), baselineExtra: extraBaselineOf(stored),
  });

  const hashVote = !baseline ? 0 : vote(old, now, (p, c, r, o, n) => {
    const h = baseline[p]?.[c * now[p].channels[c].rows.length + r];
    return h === hashCell(o) ? 1 : h === hashCell(n) ? -1 : 0;
  });
  const gridVote = hashVote || vote(old, now, (p, c, r, o, n) => {
    const cell = cellAt(patterns[p], c, r);
    return !cell ? 0 : effectOf(cell) === effectOf(o) ? 1 : effectOf(cell) === effectOf(n) ? -1 : 0;
  });
  const fresh: AdPlugGridToday = { patterns, baseline: baselineOf(now), baselineExtra: extraBaselineOf(now) };
  // No difference to tell the tables apart by: a save without a baseline is the older one.
  if (gridVote < 0 || (gridVote === 0 && baseline)) return asStored(baseline ? { patterns, baseline, baselineExtra: baselineExtra ?? null } : fresh);

  const today = translations(units);
  let dropped = 0;
  const linesUp = !!baseline && patterns.length === now.length && patterns.every((p, i) => {
    const cells = p.channels.reduce((n, ch) => n + ch.rows.length, 0);
    return cells === baseline[i]?.length && p.channels.length === now[i].channels.length && p.channels.every((ch, c) => ch.rows.length === now[i].channels[c].rows.length);
  });
  fresh.patterns = patterns.map((pat, p) => {
    const source = sourceOf(pat, p, old);
    const file = source && now[old.indexOf(source)];
    let flat = 0;
    return {
      ...pat,
      channels: pat.channels.map((ch, c) => ({
        ...ch,
        rows: ch.rows.map((cell, r) => {
          const i = flat++;
          if (linesUp && !cellIsEdited(cell, baseline?.[p][i], baselineExtra?.[p]?.[i], !!baselineExtra)) return now[p].channels[c].rows[r];
          const was = cellAt(source, c, r), is = cellAt(file, c, r);
          if (was && is && effectOf(was) === effectOf(cell)) return { ...cell, effTyp: is.effTyp, eff: is.eff };
          const effect = today.get(effectOf(cell));
          if (effect) return { ...cell, effTyp: effect[0], eff: effect[1] };
          dropped++;
          return { ...cell, effTyp: is?.effTyp ?? 0, eff: is?.eff ?? 0 };
        }),
      })),
    };
  });
  if (dropped) {
    notify.warning(`${name}: ${dropped} edited effect(s) of this older project could stand for two different commands and were not kept. Check the edited rows.`);
  }
  return asStored(fresh);
}
