/**
 * Drum lane levels of the 303 songs before and after a rebuild, offline, no sound made.
 * Usage: npx tsx --tsconfig <tsconfig> tools/303-song-lanes-compare.ts <folder with the earlier songs> <out.json>
 * (tsconfig as for tools/303-dirt-measure.ts). The earlier folder mirrors public/data/songs/devilbox.
 * Per song and lane: the loudest and the quietest cell volume the lane plays, RMS and peak through the lane's chain,
 * and for the hats also under the most closed channel low-pass of the song. Earlier songs have the chain on the
 * instrument (chain, then cell volume); songs with `mixer.channels[].insertEffects` have it on the channel (cell volume, then chain).
 * shortcut: the two-bar pattern and stem levels of 303-dirt-measure.ts, not the song's own beat; channel fader, group
 * and send left out (unchanged by the rebuild); wet channels left out. Upgrade when a song's absolute level is needed.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decompressProject } from '../src/lib/projectCompression';
import { renderChain, SR, type Fx } from '../src/test/audio/masterChainRig';
import { stem, through } from './303-dirt-measure';
import { DRUM_INPUT, DRUM_LANE_KEYS } from './303-drum-characters';

type Kit = 'TR909' | 'TR808';
type Lane = (typeof DRUM_LANE_KEYS)[number];
interface Cell { note?: number; instrument?: number; volume?: number }
interface Song {
  bpm: number;
  instruments: { id: number; synthType: string; effects?: Fx[] }[];
  patterns: { channels: { name: string; instrumentId: number; rows: Cell[] }[] }[];
  automationCurves?: { channelIndex: number; parameter: string; points: { value: number }[] }[];
  mixer?: { channels: { insertEffects?: Fx[] }[] };
}
const NAMES = ['Kick', 'Snare', 'Hats', 'Percussion'];
const db = (x: number): number => Math.round(200 * Math.log10(x + 1e-12)) / 10;
const rms = (x: Float32Array): number => db(Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length));
const peak = (x: Float32Array): number => db(x.reduce((p, v) => Math.max(p, Math.abs(v)), 0));
const scaled = (x: Float32Array, dB: number): Float32Array => x.map((v) => v * 10 ** (dB / 20));
const vol = (cell: number): number => 20 * Math.log10(cell / 64);
const lowPass = (closed: number): Fx => ({ id: 'f', category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { type: 'lowpass', frequency: Math.max(80, 20000 * (100 / 20000) ** closed), rolloff: -12, Q: 1, gain: 0 } } as Fx);
const read = (file: string): Song => { const b = readFileSync(file); return JSON.parse(decompressProject(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer)) as Song; };

const stems = new Map<string, Float32Array>();
const done = new Map<string, { rms: number; peak: number }>();
async function level(kit: Kit, lane: Lane, chain: Fx[], onChannel: boolean, cell: number, closed: number): Promise<{ rms: number; peak: number }> {
  const key = JSON.stringify([kit, lane, chain, onChannel, cell, closed]);
  const hit = done.get(key);
  if (hit) return hit;
  const name = `${kit} ${lane}`;
  if (!stems.has(name)) stems.set(name, await stem(kit, lane, 130, DRUM_LANE_KEYS.indexOf(lane) < 2 ? -12 : -18));
  const bare = stems.get(name)!;
  let x = onChannel ? await through(chain, scaled(bare, vol(cell) - DRUM_INPUT[kit][lane]), false) : scaled(await through(chain, bare, false), vol(cell));
  if (closed > 0) x = (await renderChain([lowPass(closed)], x))[0];
  const out = { rms: rms(x), peak: peak(x) };
  done.set(key, out);
  return out;
}

async function lanes(song: Song): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const names = song.patterns[0].channels.map((c) => c.name);
  for (const [n, lane] of DRUM_LANE_KEYS.entries()) {
    const channel = names.indexOf(NAMES[n]);
    if (channel < 0) continue;
    // The cells name the instrument (an earlier song has one per lane and a wet one); the lane's is the one most hits play.
    const hits = song.patterns.flatMap((p) => p.channels[channel].rows.filter((r) => r.note));
    if (!hits.length) continue;
    const count = new Map<number, number>();
    for (const r of hits) count.set(r.instrument ?? 0, (count.get(r.instrument ?? 0) ?? 0) + 1);
    const id = [...count].sort((a, b) => b[1] - a[1])[0][0];
    const instrument = song.instruments.find((i) => i.id === id)!;
    const cells = hits.filter((r) => (r.instrument ?? 0) === id).map((r) => (r.volume ? r.volume - 0x10 : 64));
    const inserts = song.mixer?.channels[channel]?.insertEffects ?? [];
    const onChannel = inserts.length > 0;
    const chain = onChannel ? inserts : instrument.effects ?? [];
    const kit = instrument.synthType as Kit;
    const closed = Math.max(0, ...(song.automationCurves ?? []).filter((c) => c.channelIndex === channel && c.parameter === 'mixer.filterPosition').flatMap((c) => c.points.map((p) => Math.round((p.value - 0.5) * 2000) / 1000)));
    const [quiet, loud] = [Math.min(...cells), Math.max(...cells)];
    out[lane] = { kit, quiet, loud, closed, atLoud: await level(kit, lane, chain, onChannel, loud, 0), atQuiet: await level(kit, lane, chain, onChannel, quiet, 0), ...(lane === 'hats' && closed > 0 ? { closedAtLoud: await level(kit, lane, chain, onChannel, loud, closed), closedAtQuiet: await level(kit, lane, chain, onChannel, quiet, closed) } : {}) };
  }
  return out;
}

async function main(): Promise<void> {
  const [earlier, outPath] = process.argv.slice(2);
  if (!earlier || !outPath) throw new Error('usage: 303-song-lanes-compare.ts <folder with the earlier songs> <out.json>');
  await renderChain(null, new Float32Array(SR / 10)); // installs Web Audio
  const root = path.resolve(import.meta.dirname, '../public/data/songs/devilbox');
  const result: Record<string, unknown> = {};
  for (const dir of ['', '303-alt', '303-dirty', '303-own']) {
    for (const file of readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.dbx')).sort()) {
      const was = path.join(earlier, dir, file);
      if (!existsSync(was)) continue;
      const now = read(path.join(root, dir, file));
      if (!now.mixer?.channels.some((c) => c.insertEffects?.length)) continue; // no drum chains on channels: not rebuilt this way
      result[path.join(dir, file)] = { earlier: await lanes(read(was)), now: await lanes(now) };
      writeFileSync(outPath, JSON.stringify(result, null, 1));
    }
  }
  writeFileSync(`${outPath}.done`, '');
}
void main();
