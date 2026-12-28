/**
 * render-song-offline.ts - renders a song to a WAV file under Node, with the worklet and WASM the app ships.
 *
 *   npx tsx tools/render-song-offline.ts <song> <out.wav> [--seconds N] [--passes N] [--peak DB]
 *
 * <song> is one of
 *   *.hyb                          an Amiga Hybrid song: from its start until it repeats, or N seconds
 *   up-rough-ting/amiga/tg_play.c  the song of the Up Rough Ting engine test (F9 on the Amiga) with the kit of
 *                                  tools/up-rough-ting-amiga.py: twice dry, then twice with each effect, F1 to F7
 *   *.dbx                          the Up Rough Ting instruments of a DEViLBOX song, each at its instrument level, driven by
 *                                  the app's replayer (ting-song-messages.ts); as many whole passes as fit N seconds.
 *                                  What else is in the song is not played, and listed
 *
 * The WAV has 16 bits, stereo, at 48000 Hz: the output of the worklet as the page gets it, before any mixer or master
 * effect. Nothing is faded or limited; samples over full scale are clipped and counted. Only --peak levels: the whole
 * sound gets one gain, so that its peak is at DB (-6 for example); the gain is in the notes.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, startWorklet, type WorkletProc } from '../src/engine/__tests__/workletHarness';
import type { TingSongMessages } from './ting-song-messages';

export const RATE = 48000; // of workletHarness.ts
const CALL = 128;
const TING_SONG = resolve(ROOT, 'up-rough-ting/amiga/tg_play.c');
const MASTER = 2;
const FIRST_NOTE = 36; // UR_FIRST_NOTE

export interface Render { left: Float32Array; right: Float32Array; notes: string[] }

/** Calls process() until `frames` are there or `ended` says so; `before` runs ahead of each call. */
async function run(proc: WorkletProc, frames: number, before?: (from: number) => Promise<void>, ended?: () => boolean): Promise<Omit<Render, 'notes'>> {
  const left = new Float32Array(Math.ceil(frames / CALL) * CALL), right = new Float32Array(left.length);
  let at = 0;
  for (; at < left.length; at += CALL) {
    await before?.(at);
    proc.process([], [[left.subarray(at, at + CALL), right.subarray(at, at + CALL)]]);
    if (ended?.()) break;
  }
  return { left: left.slice(0, at), right: right.slice(0, at) };
}

function failOn(posted: { type?: string; message?: string; numbers?: unknown }[]): void {
  const bad = posted.find((m) => m.type === 'error' || m.type === 'soundsMissing');
  if (bad) throw new Error(bad.message ?? `no memory for the sounds ${String(bad.numbers)}`);
}

async function renderHybrid(path: string, seconds: number): Promise<Render> {
  const { proc, send, posted } = await startWorklet('amiga-hybrid', 'AmigaHybrid');
  await send({ type: 'loadModule', moduleData: Uint8Array.from(readFileSync(path)).buffer });
  failOn(posted);
  const seen = new Set<string>();
  let read = posted.length, again = '';
  const sound = await run(proc, seconds * RATE, undefined, () => {
    for (; read < posted.length; read++) {
      const m = posted[read] as { type?: string; songPos?: number; row?: number };
      if (m.songPos === undefined || m.row === undefined) continue;
      const place = `${m.songPos}/${m.row}`;
      if (seen.has(place)) again = place;
      seen.add(place);
    }
    return again !== '';
  });
  failOn(posted);
  return { ...sound, notes: [again ? `the song repeats from position/row ${again}` : `cut at ${seconds} s, the song goes on`] };
}

interface TingLane { pad: number; note: number; velocity: number; length: number; bars: number; rows: number }
export interface TingSong { lanes: TingLane[]; rowBlocks: number; rows: number; bars: number; bpm: number; block: number }

/** The song table and its times, read out of tg_play.c: the one place where they are. */
export function readTingSong(source: string): TingSong {
  const number = (name: string): number => {
    const found = new RegExp(`\\b${name} = (\\d+)`).exec(source);
    if (!found) throw new Error(`no ${name} in tg_play.c`);
    return Number(found[1]);
  };
  const table = /\} song\[\] = \{([\s\S]*?)\n\};/.exec(source);
  if (!table) throw new Error('no song table in tg_play.c');
  const lanes = [...table[1].matchAll(/\{([^}]*)\}/g)].map((m) => {
    const [pad, note, velocity, length, bars, rows] = m[1].split(',').map(Number);
    if (!Number.isFinite(rows)) throw new Error(`a lane of tg_play.c cannot be read: ${m[0]}`);
    return { pad, note, velocity, length, bars, rows };
  });
  const block = /#define TG_BLOCK (\d+)/.exec(readFileSync(TING_SONG.replace(/\.c$/, '.h'), 'utf8'));
  if (!lanes.length || !block) throw new Error('tg_play cannot be read');
  return { lanes, rowBlocks: number('ROW_BLOCKS'), rows: number('ROWS'), bars: number('SONG_BARS'), bpm: number('TEMPO') / 100, block: Number(block[1]) };
}

/** What go_song of tg_play.c does on a row, as messages of the worklet. */
export function tingRow(song: TingSong, row: number): Record<string, unknown>[] {
  const total = song.rows * song.bars;
  const plays = (lane: TingLane, at: number): boolean => !!((lane.bars >> (song.bars - 1 - Math.floor(at / song.rows))) & 1 && (lane.rows >> (song.rows - 1 - (at % song.rows))) & 1);
  return [
    { type: 'clock', beat: (row % song.rows) / 4, bpm: song.bpm, beatsPerBar: song.rows / 4, sure: row % 4 === 0 },
    ...song.lanes.filter((l) => l.length && plays(l, (row + total - l.length) % total)).map((l) => ({ type: 'noteOff', note: FIRST_NOTE + l.pad, pitch: l.note })),
    ...song.lanes.filter((l) => plays(l, row)).map((l) => ({ type: 'noteOn', note: FIRST_NOTE + l.pad, velocity: l.velocity, song: true, ...(l.note && { pitch: l.note }) })),
  ];
}

/** The kit file of the engine test, as `load` of tg_play.c reads it. */
function readTingKit(): { values: number[][]; sounds: { number: number; rate: number; channels: number; pcm: Int16Array }[] } {
  const dir = mkdtempSync(join(tmpdir(), 'ting-'));
  try {
    const path = join(dir, 'kit');
    execFileSync('python3', [resolve(ROOT, 'tools/up-rough-ting-amiga.py'), '--kit', path], { stdio: ['ignore', 'ignore', 'inherit'] });
    const file = readFileSync(path);
    if (file.toString('latin1', 0, 4) !== 'URTK') throw new Error('not a kit');
    let at = 8;
    const values = Array.from({ length: file.readUInt16BE(4) }, () => {
      at += 8;
      return [file[at - 8], file[at - 7], file[at - 6], file.readInt32BE(at - 4)];
    });
    const sounds = Array.from({ length: file.readUInt16BE(6) }, () => {
      const frames = file.readUInt32BE(at + 4), from = at + 8;
      const sound = { number: file.readUInt16BE(at), rate: file.readUInt16BE(at + 2), channels: 1, pcm: Int16Array.from({ length: frames }, (_, i) => file.readInt8(from + i) * 256) };
      at = from + ((frames + 3) & ~3);
      return sound;
    });
    return { values, sounds };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** The number a control has for the core: its place among the UR_PARAM rows of its block in ur_params.h. */
function tingControl(block: string, name: string): number {
  const names = [...readFileSync(resolve(ROOT, 'up-rough-ting/core/ur_params.h'), 'utf8').matchAll(/^\s*UR_PARAM\((\w+), (\w+),/gm)].filter((m) => m[1] === block).map((m) => m[2]);
  if (!names.includes(name)) throw new Error(`no control ${name}`);
  return names.indexOf(name);
}

const TING_EFFECTS = ['F1 Delay', 'F2 Reverb', 'F3 Distortion', 'F4 Chorus', 'F5 Filter', 'F6 Compressor', 'F7 Phaser'];
const PAULA_HZ = 3546895, PERIOD = 124; // the block of the Amiga program lasts block * PERIOD / PAULA_HZ seconds

async function renderTingSong(seconds: number): Promise<Render> {
  const song = readTingSong(readFileSync(TING_SONG, 'utf8')), kit = readTingKit(), effects = tingControl('MASTER', 'EFFECTS');
  const clock = globalThis as { __workletClock?: number };
  clock.__workletClock = 0;
  const { proc, send, posted } = await startWorklet('up-rough-ting', 'UpRoughTing', undefined, 'UpRoughTing', true);
  await send({ type: 'set', values: kit.values });
  await send({ type: 'sounds', sounds: kit.sounds });
  failOn(posted);

  const total = song.rows * song.bars, rowSeconds = (song.rowBlocks * song.block * PERIOD) / PAULA_HZ;
  const parts = [0, 0, ...TING_EFFECTS.flatMap((_, i) => [1 << i, 1 << i])]; // the effects of each pass of the song
  let next = 0, set = 0;
  const before = async (from: number): Promise<void> => {
    clock.__workletClock = from / RATE;
    for (; next * rowSeconds < (from + CALL) / RATE && next < parts.length * total; next++) {
      const pass = parts[Math.floor(next / total)];
      if (pass !== set) await send({ type: 'set', values: [[MASTER, 0, effects, set = pass]] });
      // each with the time it falls on: the worklet starts it on that frame
      for (const message of tingRow(song, next % total)) await send({ ...message, time: next * rowSeconds });
    }
  };
  const whole = parts.length * total * rowSeconds;
  const sound = await run(proc, Math.round(Math.min(seconds, whole) * RATE), before);
  failOn(posted);
  const pass = total * rowSeconds;
  return { ...sound, notes: ['0.0 s dry', ...TING_EFFECTS.map((f, i) => `${((2 + i * 2) * pass).toFixed(1)} s ${f}`)] };
}

/** The Ting instruments of a .dbx song: their worklets get what the app sent them, each message at its time. */
export async function playTingSong({ parts, seconds, info, notPlayed }: TingSongMessages): Promise<Render> {
  const clock = globalThis as { __workletClock?: number };
  let sum: Omit<Render, 'notes'> | null = null;
  for (const { gainDb, messages } of parts) {
    clock.__workletClock = 0;
    const { proc, send, posted } = await startWorklet('up-rough-ting', 'UpRoughTing', undefined, 'UpRoughTing', true);
    let next = 0;
    const sound = await run(proc, Math.round(seconds * RATE), async (from) => {
      clock.__workletClock = from / RATE;
      for (; next < messages.length && messages[next].at < (from + CALL) / RATE; next++) await send(messages[next].message);
    });
    failOn(posted);
    const gain = 10 ** (gainDb / 20), into: Omit<Render, 'notes'> = sum ?? { left: new Float32Array(sound.left.length), right: new Float32Array(sound.left.length) };
    for (let i = 0; i < into.left.length; i++) { into.left[i] += sound.left[i] * gain; into.right[i] += sound.right[i] * gain; }
    sum = into;
  }
  return { ...sum!, notes: [...info, ...parts.map((p) => `${p.name}: instrument level ${p.gainDb.toFixed(1)} dB`), ...(notPlayed.length ? notPlayed.map((n) => `NOT PLAYED: ${n}`) : ['nothing of the song is left out'])] };
}

/** ting-song-messages.ts loaded through Vite, as the app is built: plain Node finds only Tone's bundle without its names. */
async function tingMessagesOf(file: Buffer, seconds: number, passes?: number): Promise<TingSongMessages> {
  const [{ createServer }, { Window }] = await Promise.all([import('vite'), import('happy-dom')]);
  const page = new Window({ url: 'http://localhost/' }) as unknown as Record<string, unknown>, g = globalThis as unknown as Record<string, unknown>;
  g.window = g.self = globalThis; // Tone looks for the audio classes on `self`
  for (const name of Object.getOwnPropertyNames(page)) if (!(name in g)) try { g[name] = page[name]; } catch { /* a getter that needs a real page */ }
  const paths = ['components', 'hooks', 'stores', 'engine', 'utils', 'constants', 'lib', 'generated', 'contexts'];
  // A CommonJS package whose names Node does not see (Vitest and the bundler do): its export becomes the module's names
  const commonJs = (names: Record<string, string[]>) => ({
    name: 'commonjs-names', enforce: 'pre' as const,
    resolveId: (id: string) => (id in names ? `\0names:${id}` : null),
    load: (id: string) => {
      const name = id.startsWith('\0names:') ? id.slice(7) : '';
      return name ? `import { createRequire } from 'node:module';\nconst m = createRequire(${JSON.stringify(import.meta.url)})(${JSON.stringify(name)});\nexport default m;\n${names[name].map((n) => `export const ${n} = m.${n};`).join('\n')}` : null;
    },
  });
  const vite = await createServer({
    plugins: [commonJs({ 'file-saver': ['saveAs'] })],
    configFile: false, root: ROOT, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true },
    ssr: { noExternal: ['tone', 'file-saver'] },
    resolve: { alias: [{ find: '@typedefs', replacement: resolve(ROOT, 'src/types') }, ...paths.map((p) => ({ find: `@${p}`, replacement: resolve(ROOT, 'src', p) })), { find: /^@\//, replacement: `${resolve(ROOT, 'src')}/` }] },
  });
  // The app logs to the console; this tool prints one line
  const { log, warn } = console;
  console.log = console.warn = () => {};
  try {
    (await vite.ssrLoadModule('/src/test/audio/realWebAudio.ts')).installRealWebAudio(); // before Tone
    const { tingSongMessages } = await vite.ssrLoadModule('/tools/ting-song-messages.ts') as typeof import('./ting-song-messages');
    return await tingSongMessages(Uint8Array.from(file).buffer, seconds, passes);
  } finally { Object.assign(console, { log, warn }); await vite.close(); }
}

/** One gain for the whole sound, so that its peak is at `peakDb`. */
export function level({ left, right, notes }: Render, peakDb: number): Render {
  let peak = 0;
  for (let i = 0; i < left.length; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  if (!peak) return { left, right, notes };
  const gain = 10 ** (peakDb / 20) / peak;
  return { left: left.map((v) => v * gain), right: right.map((v) => v * gain), notes: [...notes, `levelled by ${(20 * Math.log10(gain)).toFixed(1)} dB to a peak of ${peakDb} dB`] };
}

export async function renderSong(path: string, seconds: number, passes?: number): Promise<Render> {
  const full = resolve(path);
  if (full === TING_SONG) return renderTingSong(seconds);
  if (/\.hyb$/i.test(full)) return renderHybrid(full, seconds);
  if (/\.dbx$/i.test(full)) return playTingSong(await tingMessagesOf(readFileSync(full), seconds, passes));
  throw new Error(`${path}: only .hyb, the Up Rough Ting part of .dbx and up-rough-ting/amiga/tg_play.c are rendered; other songs need the audio graph of the page`);
}

const to16 = (v: number): number => Math.max(-32768, Math.min(32767, Math.round(v * 32768)));

export function wav({ left, right }: Pick<Render, 'left' | 'right'>, rate = RATE): Buffer {
  const size = left.length * 4, out = Buffer.alloc(44 + size);
  out.write('RIFF', 0); out.writeUInt32LE(36 + size, 4); out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22);
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(size, 40);
  for (let i = 0; i < left.length; i++) { out.writeInt16LE(to16(left[i]), 44 + i * 4); out.writeInt16LE(to16(right[i]), 46 + i * 4); }
  return out;
}

const SILENT = 10 ** (-60 / 20), SHORTEST = 0.25;
const dB = (v: number): number => (v > 0 ? Math.round(200 * Math.log10(v)) / 10 : -Infinity);

/** What is in a sound: levels in dB of full scale, one RMS value per `step` seconds, stretches under -60 dB of a quarter second or more. */
export function measure({ left, right }: Pick<Render, 'left' | 'right'>, rate = RATE, step = 5) {
  let peak = 0, clipped = 0, sum = 0, part = 0, quietFrom = 0;
  const parts: number[] = [], silent: [number, number][] = [];
  const quiet = (to: number): void => { if (to - quietFrom >= SHORTEST * rate) silent.push([quietFrom / rate, to / rate]); };
  for (let i = 0; i < left.length; i++) {
    const loud = Math.max(Math.abs(left[i]), Math.abs(right[i])), power = (left[i] ** 2 + right[i] ** 2) / 2;
    peak = Math.max(peak, loud);
    for (const v of [left[i], right[i]]) if (v * 32768 > 32767 || v < -1) clipped++;
    if (loud >= SILENT) { quiet(i); quietFrom = i + 1; }
    sum += power; part += power;
    if ((i + 1) % (step * rate) === 0 || i === left.length - 1) { parts.push(dB(Math.sqrt(part / (i % (step * rate) + 1)))); part = 0; }
  }
  quiet(left.length);
  return { seconds: left.length / rate, peakDb: dB(peak), rmsDb: dB(Math.sqrt(sum / left.length)), rmsDbPerStep: parts, clippedSamples: clipped, silent };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const option = (name: string): number | undefined => {
    const at = args.indexOf(name);
    if (at < 0) return undefined;
    const value = Number(args.splice(at, 2)[1]);
    if (!Number.isFinite(value)) throw new Error(`${name} needs a number`);
    return value;
  };
  const seconds = option('--seconds') ?? 120, passes = option('--passes'), peak = option('--peak');
  if (args.length !== 2 || !(seconds > 0) || (passes !== undefined && !(passes >= 1))) throw new Error('usage: render-song-offline.ts <song> <out.wav> [--seconds N] [--passes N] [--peak DB]');
  if (passes !== undefined && !/\.dbx$/i.test(args[0])) throw new Error('--passes is for .dbx songs');
  const made = await renderSong(args[0], seconds, passes), sound = peak === undefined ? made : level(made, peak);
  writeFileSync(args[1], wav(sound));
  console.log(JSON.stringify({ file: resolve(args[1]), ...measure(sound), notes: sound.notes }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(() => process.exit(0), (e: Error) => { console.error(e.message); process.exit(1); });
