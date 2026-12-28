/**
 * Levels of "Duty Cycle" (tools/build-electro-song.ts) beside the dirty 303 song "Twin Solder", offline, no sound made.
 * Usage: npx tsx --tsconfig <tsconfig> tools/electro-song-measure.ts (drums only: the WobbleBass factory needs Vite's
 * import.meta.env, so the bass figures come from src/lib/song/__tests__/electroSongLoads.test.ts, which calls `measured`).
 * The tsconfig is tsconfig.app.json plus a path `tone` -> node_modules/tone/build/esm/index.js (see tools/303-dirt-measure.ts).
 *
 * Method: one pattern (four bars) of each song. The real TR-808 / TR-909 voices play the pattern's drum lanes at the
 * instrument volumes, through the real lane chains, the drum group and the parallel send, as the mixer block routes them.
 * The Electro Zap bass is the real WobbleBass playing the pattern's notes through its chain.
 * shortcut: mono (left channel of stereo effects), no per-hit volumes, no knob automation, no 303, no echo send and no robot voice,
 * blip or laser; Tone.BitCrusher by its formula. The drum machine level is tied to the kick peak the 303 report measured
 * at instrument volume -10. Upgrade to a render of the whole song in the app when exact mix levels are needed.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type * as Tone from 'tone';
import { renderChain, SR, type Fx } from '../src/test/audio/masterChainRig';
import { decompressProject } from '../src/lib/projectCompression';
import type { buildSong } from './build-electro-song';

// Not imported from the builder: its imports make Tone nodes before Web Audio is installed for Node.
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.join(HERE, '..', 'public/data/songs/devilbox/Duty Cycle.dbx');

type Song = ReturnType<typeof buildSong>;
type Cell = { note: number; instrument: number; sendA?: number };
type Channel = { name: string; volume: number; rows: Cell[] };
/** Peak in dBFS of the bare kick at instrument volume -10 (tools/303-drum-characters.ts, DRUM_BARE_PEAK). */
const KICK_PEAK = { TR808: -8.5, TR909: -7.4 };

const db = (x: number): number => Math.round(200 * Math.log10(x + 1e-12)) / 10;
const rms = (x: Float32Array): number => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const peak = (x: Float32Array): number => x.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
const scaled = (x: Float32Array, g: number): Float32Array => x.map((v) => v * g);
const added = (a: Float32Array, b: Float32Array): Float32Array => a.map((v, i) => v + (b[i] ?? 0));
const low = async (x: Float32Array): Promise<Float32Array> => (await renderChain([{ category: 'tonejs', type: 'Filter', wet: 100, parameters: { type: 'lowpass', frequency: 120, rolloff: -24, Q: 0.7, gain: 0 } }], x))[0];
const figures = async (x: Float32Array): Promise<string> => `rms ${db(rms(x))}  peak ${db(peak(x))}  crest ${Math.round(10 * (db(peak(x)) - db(rms(x)))) / 10}  under 120 Hz ${db(rms(await low(x)))}`;

async function through(chain: Fx[], x: Float32Array): Promise<Float32Array> {
  let part: Fx[] = [];
  const flush = async (): Promise<void> => { if (part.length) { x = (await renderChain(part, x))[0]; part = []; } };
  for (const fx of chain) {
    if (fx.type !== 'BitCrusher') { part.push(fx); continue; }
    await flush();
    const q = 0.5 ** (Number(fx.parameters.bits) - 1), wet = fx.wet / 100;
    x = x.map((v) => (1 - wet) * v + wet * q * Math.floor(v / q + 0.5));
  }
  await flush();
  return x;
}

async function machine(kit: 'TR808' | 'TR909', hits: { row: number; note: number }[], step: number): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, Math.round(64 * step * SR), SR);
  let synth: { trigger: (type: never, time: number) => void };
  if (kit === 'TR909') {
    const { TR909Synth } = await import('../src/engine/tr909/TR909Synth');
    const s = new TR909Synth(ctx as never, ctx.destination as never);
    await s.ensureLoaded();
    synth = s as never;
  } else {
    const { IO808Synth } = await import('../src/engine/io808/IO808Synth');
    synth = new IO808Synth(ctx as never, ctx.destination as never) as never;
  }
  const { IO808_KIT, TR909_KIT } = await import('../src/engine/drumNoteMap');
  for (const { row, note } of hits) synth.trigger((kit === 'TR909' ? TR909_KIT : IO808_KIT)[(note - 1) % 12] as never, 0.01 + row * step);
  return (await ctx.startRendering()).getChannelData(0).slice();
}
const calibration = new Map<string, number>();
async function calibrated(kit: 'TR808' | 'TR909', step: number): Promise<number> {
  if (!calibration.has(kit)) calibration.set(kit, 10 ** (KICK_PEAK[kit] / 20) / peak(await machine(kit, [{ row: 0, note: 49 }], step)));
  return calibration.get(kit)!;
}

async function drums(song: Song, index: number) {
  const pattern = song.patterns[index] as { name: string; channels: Channel[] }, step = 60 / song.bpm / 4;
  const zero: Float32Array = new Float32Array(Math.round(64 * step * SR));
  const lanes: Record<string, Float32Array> = {};
  let group = zero, send = zero, dirt = 0;
  for (const [ci, channel] of pattern.channels.entries()) {
    const strip = song.mixer.channels[ci] as { outputGroup?: number; sendLevels?: number[] };
    if (strip.outputGroup !== 1) continue;
    let lane = zero;
    for (const id of new Set(channel.rows.filter((c) => c.note > 0 && c.note < 97).map((c) => c.instrument))) {
      const instrument = song.instruments.find((i) => i.id === id)!, kit = instrument.synthType as 'TR808' | 'TR909';
      const hits = channel.rows.flatMap((c, row) => (c.instrument === id && c.note > 0 && c.note < 97 ? [{ row, note: c.note }] : []));
      const bare = scaled(await machine(kit, hits, step), await calibrated(kit, step) * 10 ** ((instrument.volume + 10) / 20));
      lane = added(lane, await through(instrument.effects as Fx[], bare));
    }
    lane = scaled(lane, channel.volume / 100);
    const sends = channel.rows.flatMap((c) => (c.sendA === undefined ? [] : [c.sendA / 255]));
    const level = sends.reduce((s, v) => s + v, 0) / (sends.length || 1);
    dirt = Math.max(dirt, level / (strip.sendLevels?.[0] || 1));
    lanes[channel.name] = lane;
    group = added(group, lane);
    send = added(send, scaled(lane, level));
  }
  const bus = scaled(await through(song.mixer.groups[0].insertEffects as Fx[], group), song.mixer.groups[0].volume);
  const parallel = scaled(await through(song.mixer.sendBuses[0].effects as Fx[], send), song.mixer.sendBuses[0].volume);
  return { name: pattern.name, dirt: Math.round(dirt * 100) / 100, lanes, bus, parallel, kit: added(bus, parallel) };
}

async function bass(song: Song, index: number, ci: number): Promise<Float32Array> {
  // After the first renderChain: Tone is loaded only once Web Audio is installed for Node.
  const Tone = await import('tone');
  const { xmNoteToToneJS } = await import('../src/lib/xmConversions');
  const { createWobbleBass: create } = await import('../src/engine/factories/CommunitySynthFactory');
  const channel = (song.patterns[index].channels as Channel[])[ci], step = 60 / song.bpm / 4;
  const instrument = song.instruments.find((i) => i.id === channel.rows.find((c) => c.instrument)!.instrument)!;
  const notes: { row: number; note: number; rows: number }[] = [];
  channel.rows.forEach((c, row) => {
    if (c.note && notes.length && notes[notes.length - 1].rows === 0) notes[notes.length - 1].rows = row - notes[notes.length - 1].row;
    if (c.note > 0 && c.note < 97) notes.push({ row, note: c.note, rows: 0 });
  });
  const buffer = await Tone.Offline(({ transport }) => {
    transport.bpm.value = song.bpm;
    const synth = create(instrument as never) as Tone.ToneAudioNode & { triggerAttackRelease: (note: string, duration: number, time: number, velocity: number) => void };
    synth.connect(Tone.getDestination());
    for (const n of notes) synth.triggerAttackRelease(xmNoteToToneJS(n.note)!, (n.rows || 1) * step, 0.01 + n.row * step, 1);
    transport.start(0);
  }, 64 * step, 1, SR);
  return through(instrument.effects as Fx[], buffer.getChannelData(0).slice());
}

const FX_LOW: Fx[] = [{ category: 'tonejs', type: 'Filter', wet: 100, parameters: { type: 'lowpass', frequency: 120, rolloff: -24, Q: 0.7, gain: 0 } }];
/** dBFS figures of one pattern; with `bassChannel` the bass on that channel too (vitest only, see the header). */
export async function measured(label: string, song: Song, index: number, bassChannel?: number) {
  await renderChain(null, new Float32Array(64)); // installs Web Audio for Node
  const d = await drums(song, index);
  const lines = [`${label}, pattern "${d.name}", dirt ${d.dirt}`];
  for (const [name, lane] of Object.entries(d.lanes)) lines.push(`  ${name.padEnd(12)} ${await figures(lane)}`);
  lines.push(`  ${'drum kit'.padEnd(12)} ${await figures(d.kit)}   dirt return against group ${Math.round(10 * (db(rms(d.parallel)) - db(rms(d.bus)))) / 10} dB`);
  const lowOf = async (x: Float32Array): Promise<number> => db(rms((await renderChain(FX_LOW, x))[0]));
  const out = { lines, kitRms: db(rms(d.kit)), kitPeak: db(peak(d.kit)), kickLow: await lowOf(Object.values(d.lanes)[0]), bassRms: 0, bassLow: 0, mixPeak: db(peak(d.kit)), mixRms: db(rms(d.kit)), /** The rendered pattern, mono. */ sound: d.kit };
  if (bassChannel === undefined) return out;
  const b = await bass(song, index, bassChannel), mix = added(d.kit, b);
  lines.push(`  ${'bass'.padEnd(12)} ${await figures(b)}`, `  ${'kit + bass'.padEnd(12)} ${await figures(mix)}`);
  return { ...out, bassRms: db(rms(b)), bassLow: await lowOf(b), mixPeak: db(peak(mix)), mixRms: db(rms(mix)), sound: mix };
}
export const readSong = (file: string): Song => JSON.parse(decompressProject(new Uint8Array(readFileSync(file)).buffer));
export const OWN = FILE, TWIN = path.join(path.dirname(FILE), '303-dirty', 'Twin Solder (Dirty).dbx');

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(HERE, 'electro-song-measure.ts')) {
  const own = readSong(OWN), twin = readSong(TWIN);
  const at = (name: string): number => own.patterns.findIndex((p) => p.name === name);
  for (const [label, song, index] of [['Twin Solder (Dirty)', twin, Math.floor(twin.patterns.length / 2)], ['Twin Solder (Dirty)', twin, twin.patterns.length - 4],
    ['Duty Cycle', own, at('Wish 1')], ['Duty Cycle', own, at('Want 1')], ['Duty Cycle', own, at('Go on 1')]] as const) {
    console.log(`\n${(await measured(label, song, index)).lines.join('\n')}`);
  }
  process.exit(0);
}
