// Row speed survey: does the grid show rows faster (or slower) than the real player plays them?
// Usage: ROW_SURVEY=1 [ROW_SURVEY_FROM=j] [ROW_SURVEY_ONLY=<substr>] [ROW_SURVEY_FAILED=1] nice -n 19 npx vitest run src/lib/export/__tests__/editabilityCensusRows.test.ts --maxWorkers=2
// (it needs that test's Vite and Web Audio environment).
// ROW_SURVEY_ONLY takes a comma list; ROW_SURVEY_TRACE=<dir> also writes the grid notes and the player's note, speed and tempo changes per song.
// Headless and silent, resumable: rows go to test-data/row-speed-survey.json as they complete, recorded songs are skipped (ROW_SURVEY_FAILED redoes the errors).
// Formats nuade plays: the real player runs 60 s of the first two corpus songs. Every grid note is looked up in the player's own voice
// notes at (grid tick x scale); scale 1 is what the app shows, so a better match at 2 or 4 means the grid runs that much too fast.
// Other formats: only loaded, to name the module data (so the engine) they play from.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { TrackerSong } from '../src/engine/TrackerReplayer';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'test-data/row-speed-survey.json');
const FROM = process.env.ROW_SURVEY_FROM ?? 'j';
const ONLY = process.env.ROW_SURVEY_ONLY;
const FAILED = !!process.env.ROW_SURVEY_FAILED;
const TRACE = process.env.ROW_SURVEY_TRACE;
const RATE = 48000;
const STEP = 240;
const SECONDS = 60;
const SCALES = [0.25, 1 / 3, 0.5, 2 / 3, 0.75, 5 / 6, 1, 7 / 6, 1.25, 4 / 3, 1.5, 2, 2.5, 3, 4, 5, 6, 8];

interface Row {
  file: string; dir: string; player: string; follow: string; error?: string; data?: string[];
  speed?: number; bpm?: number; ticksPerRow?: number; rowsPerSecond?: number; rowsPerSecondBySpeed?: number;
  notes?: number; share?: number; bestScale?: number; bestShare?: number; firstHalf?: number; secondHalf?: number;
}

async function load(rel: string): Promise<{ song: TrackerSong; bytes: Uint8Array; name: string; companions: Map<string, ArrayBuffer> | undefined }> {
  const { acquire, acquireNeighbourCompanions } = await import('../src/lib/song/acquireSource');
  const { directoryOfFile } = await import('../src/lib/import/companionFetch');
  const { parseModuleToSong } = await import('../src/lib/import/parseModuleToSong');
  const raw = new Uint8Array(readFileSync(path.join(ROOT, rel)));
  const near = await acquireNeighbourCompanions(path.basename(rel), directoryOfFile(rel.replace(/^public\//, '')), raw.slice().buffer);
  const { file, companions } = await acquire({ kind: 'file', file: new File([raw.slice()], path.basename(rel)), companions: near }, false);
  const song = await parseModuleToSong(file, undefined, undefined, undefined, companions);
  return { song, bytes: new Uint8Array(await file.arrayBuffer()), name: file.name, companions: companions as Map<string, ArrayBuffer> | undefined };
}

async function measure(rel: string, player: string): Promise<Row> {
  const dir = rel.split('/')[3]!;
  const { NUADE_FORMATS } = await import('../src/engine/nuade/nuadeFormats');
  const { song, bytes, name, companions } = await load(rel);
  const base: Row = { file: rel, dir, player: player || '-', follow: player ? NUADE_FORMATS[player]!.followBy : 'not measured', speed: song.initialSpeed, bpm: song.initialBPM,
    data: Object.entries(song).filter(([k, v]) => v != null && /FileData$|TickGrid$|^libopenmpt/.test(k)).map(([k]) => k) };
  if (!player) return base;
  const { NuadeHeadless } = await import('../src/engine/nuade/nuadeHeadless');
  const { GridFollow, songTickGrid } = await import('../src/engine/replayer/tickGridFollow');
  const { gridRowSpan } = await import('../src/lib/tracker/tickGridPosition');
  const nu = await NuadeHeadless.create(RATE);
  nu.clearFiles();
  companions?.forEach((data, key) => nu.addFile(key, new Uint8Array(data)));
  nu.open(bytes, name, player);
  if (!nu.start(0)) throw new Error('the player did not start');
  const grid = songTickGrid(song);
  const follow = new GridFollow();
  follow.setGrid(grid);
  let at = { songPos: 0, row: 0 };
  follow.onPosition((p) => { at = p; });
  const heard: number[][] = []; // player tick (or render step) -> note per voice
  const starts: { time: number; songPos: number; row: number }[] = [];
  const clock: number[][] = []; // [frame, order, row, speed, tempo] at each change of speed or tempo
  let lastTick = 0, frames = 0;
  for (; frames < RATE * SECONDS;) {
    const r = nu.render(STEP);
    if (r.frames === 0) break;
    frames += r.frames;
    const s = nu.snapshot(frames);
    if (s) {
      if (clock.at(-1)?.[3] !== s.speed || clock.at(-1)?.[4] !== s.tempo) clock.push([frames, s.order, s.row, s.speed, s.tempo]);
      const tick = s.row * Math.max(1, s.speed) + s.tick;
      const byTick = base.follow === 'tick';
      if (byTick) follow.followTicks(tick); else follow.followOrderRow(s.order, s.row);
      const time = byTick ? tick : heard.length;
      if (byTick && tick < lastTick) break; // the song started over
      lastTick = tick;
      heard[time] = s.voices.map((v) => v.note);
      const last = starts.at(-1);
      if (!last || last.songPos !== at.songPos || last.row !== at.row) starts.push({ time, ...at });
    }
    if (r.flags & 1) break;
  }
  nu.close();
  // Grid notes at their time on the player's axis, once each: the first pass of the song.
  const seen = new Set<string>();
  const notes: { time: number; ch: number; note: number; instrument: number }[] = [];
  for (const st of starts) {
    const key = `${st.songPos}:${st.row}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const p = song.songPositions[st.songPos]!;
    song.patterns[p]?.channels.forEach((c, ch) => {
      const cell = c.rows[st.row];
      if (cell && cell.note > 0 && cell.note < 97) notes.push({ time: st.time, ch, note: cell.note + (song.uadePatternLayout?.playTranspose?.(p, st.row, ch) ?? 0), instrument: cell.instrument });
    });
  }
  if (TRACE) {
    const changes = heard.flatMap((v, t) => v.flatMap((n, ch) => (n !== heard[t - 1]?.[ch] ? [[t, ch, n]] : [])));
    writeFileSync(path.join(TRACE, `${path.basename(rel)}.json`), JSON.stringify({ rel, seconds: frames / RATE, order: song.songPositions, lengths: song.patterns.map((p) => p.length), clock, starts, notes, changes }));
  }
  // Players number notes differently, per instrument at times: a note matches at its instrument's most frequent distance.
  const shareAt = (scale: number, from = 0, to = Infinity): { share: number; n: number } => {
    const tally = new Map<string, Map<number, number>>();
    let n = 0;
    for (const x of notes) {
      const t = Math.round(x.time * scale);
      if (t >= heard.length || t < from || t >= to) continue;
      // one or two ticks later too: some players report the note after the tick that reads it
      const got = new Set([0, 1, 2].map((d) => heard[t + d]?.[x.ch]).filter((v): v is number => v !== undefined));
      if (got.size === 0) continue;
      n++;
      const key = `${x.instrument}`;
      const m = tally.get(key) ?? new Map<number, number>();
      tally.set(key, m);
      for (const v of got) m.set(v - x.note, (m.get(v - x.note) ?? 0) + 1);
    }
    let hit = 0;
    for (const m of tally.values()) hit += Math.max(...m.values());
    return { share: n ? hit / n : 0, n };
  };
  const all = SCALES.map((scale) => ({ scale, ...shareAt(scale) })).filter((x) => x.n >= Math.min(20, notes.length));
  const best = all.reduce((a, b) => (b.share > a.share + 0.02 ? b : a), { scale: 1, ...shareAt(1) });
  const round = (v: number): number => Math.round(v * 1000) / 1000;
  const half = heard.length / 2;
  const span = gridRowSpan(grid, 0, 0);
  return { ...base, ticksPerRow: span.to - span.from, rowsPerSecond: round(starts.length / (frames / RATE)),
    rowsPerSecondBySpeed: round((song.initialBPM * 0.4) / song.initialSpeed), notes: notes.length, share: round(shareAt(1).share),
    bestScale: round(best.scale), bestShare: round(best.share), firstHalf: round(shareAt(1, 0, half).share), secondHalf: round(shareAt(1, half).share) };
}

export async function main(): Promise<void> {
  const { NUADE_FORMATS } = await import('../src/engine/nuade/nuadeFormats');
  const dirOf = (rel: string): string => rel.split('/')[3]!.toLowerCase();
  const jobs: [string, string][] = Object.values(NUADE_FORMATS).flatMap((f) => {
    const songs = f.corpus.filter((c) => dirOf(c) >= FROM && existsSync(path.join(ROOT, c)));
    return songs.slice(0, 2).map((c): [string, string] => [c, f.id]);
  });
  const covered = new Set(jobs.map(([c]) => dirOf(c)));
  const index = JSON.parse(readFileSync(path.join(ROOT, 'public/data/songs/files.json'), 'utf8')) as { files: [string, string | null][] };
  for (const [p] of index.files) {
    const rel = `public${p}`;
    if (dirOf(rel) >= FROM && !covered.has(dirOf(rel))) { covered.add(dirOf(rel)); jobs.push([rel, '']); }
  }
  mkdirSync(path.dirname(OUT), { recursive: true });
  const rows: Record<string, Row> = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
  for (const [rel, player] of jobs) {
    if (ONLY && !ONLY.split(',').some((o) => rel.includes(o))) continue;
    if (rows[rel] && !ONLY && !(FAILED && rows[rel].error)) continue;
    try { rows[rel] = await measure(rel, player); }
    catch (e) { rows[rel] = { file: rel, dir: rel.split('/')[3]!, player: player || '-', follow: '', error: String(e instanceof Error ? e.message : e).slice(0, 200) }; }
    writeFileSync(OUT, JSON.stringify(rows, null, 1));
    const r = rows[rel];
    console.log(`[ROW] ${r.dir} ${r.player} ${path.basename(rel)} ${r.error ? `ERROR ${r.error}` : player ? `follow ${r.follow} ticks/row ${r.ticksPerRow} rows/s ${r.rowsPerSecond} (${r.rowsPerSecondBySpeed}) notes ${r.notes} share ${r.share} best x${r.bestScale} ${r.bestShare} halves ${r.firstHalf} ${r.secondHalf}` : r.data?.join(',')}`);
  }
}
