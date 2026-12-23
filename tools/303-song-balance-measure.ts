/**
 * Drum group against the 303 lines of the dirty 303 songs, section by section over the whole song, offline, no sound made.
 * Usage: npx tsx --tsconfig <tsconfig> tools/303-song-balance-measure.ts <out.json> [song name part] [folder with the songs]
 * (tsconfig as for tools/303-dirt-measure.ts, with tsconfig.app.json's own paths kept).
 *
 * Method: every pattern in song order. Drums: the real TR-808 / TR-909 voices on the song's own beat with its cell volumes,
 * through the channel chains, the channel low-pass lane, the channel fader, the drum group and the parallel send. 303: the real
 * DB303 worklet and WASM playing the song's notes, accents and slides under the song's knob lanes, then the headroom gain, the
 * instrument volume and the instrument's Distortion. The gap is drum RMS minus the RMS of all 303 lines, per section.
 * shortcut: mono; one recorded hit per drum placed per row (no hat choke, no late hits); the channel low-pass as one 12 dB filter
 * at the pattern's mean lane value; tails end at the pattern edge; 303 gate 60 % of a step, held into a slide or over a tie;
 * knob lanes stepped per row; no echo on the 303 (SpaceEcho is not rendered); other instruments (sub bass, leads) left out; the
 * limiter is not run, the peak of drums plus 303 is printed against its -1 dBFS threshold. The level of drums against 303 has
 * the same error in every song, so the difference between songs holds. Upgrade to a render in the app for absolute figures.
 *
 * Single drum voices (kick, closed hat, open hat, both hats): the whole drum render minus the render without that voice, so a
 * voice is measured as it leaves the drive chain (lane chain, group chain, parallel send) beside the other drums; drive lifts a
 * quiet hat against the kick, and a hat alone through the chain would not show that. Broadband and above 5 kHz (24 dB per octave).
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderChain, SR, type Fx } from '../src/test/audio/masterChainRig';
import { decompressProject } from '../src/lib/projectCompression';
import { startWorklet, stereoOutputs } from '../src/engine/__tests__/workletHarness';
import { through } from './303-dirt-measure';

type Kit = 'TR808' | 'TR909';
interface Cell { note?: number; instrument?: number; volume?: number; sendA?: number; flag1?: number; flag2?: number; flag3?: number; flag4?: number }
interface Curve { patternId: string; channelIndex: number; parameter: string; points: { row: number; value: number }[] }
interface Song {
  bpm: number; sequence: string[];
  instruments: { id: number; synthType: string; volume: number; effects?: Fx[]; tb303?: unknown }[];
  patterns: { id: string; name: string; channels: { name: string; volume: number; rows: Cell[] }[] }[];
  automationCurves: Curve[];
  mixer: { channels: { outputGroup?: number; insertEffects?: Fx[] }[]; groups: { volume: number; insertEffects: Fx[] }[]; sendBuses: { volume: number; effects: Fx[] }[] };
}
/** Peak in dBFS of the bare kick at instrument volume -10 (tools/electro-song-measure.ts). */
const KICK_PEAK: Record<Kit, number> = { TR808: -8.5, TR909: -7.4 };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const db = (x: number): number => Math.round(200 * Math.log10(x + 1e-12)) / 10;
const power = (x: Float32Array): number => x.reduce((s, v) => s + v * v, 0) / x.length;
const peak = (x: Float32Array): number => x.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
const add = (a: Float32Array, b: Float32Array, g = 1): Float32Array => a.map((v, i) => v + g * (b[i] ?? 0));
const lowPass = (closed: number): Fx => ({ category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { type: 'lowpass', frequency: Math.max(80, 20000 * (100 / 20000) ** closed), rolloff: -12, Q: 1, gain: 0 } });
const laneAt = (curve: Curve | undefined, row: number): number | undefined => {
  if (!curve?.points.length) return undefined;
  const after = curve.points.findIndex((p) => p.row >= row);
  if (after < 0) return curve.points[curve.points.length - 1].value;
  if (after === 0) return curve.points[0].value;
  const a = curve.points[after - 1], b = curve.points[after];
  return a.value + (b.value - a.value) * (row - a.row) / (b.row - a.row);
};

const hits = new Map<string, Float32Array>();
/** One hit of a drum, at the level the app plays it at instrument volume -10. */
export async function hit(kit: Kit, note: number): Promise<Float32Array> {
  const key = `${kit}:${note}`;
  if (hits.has(key)) return hits.get(key)!;
  const one = async (n: number): Promise<Float32Array> => {
    const ctx = new OfflineAudioContext(1, 2 * SR, SR);
    const { IO808_KIT, TR909_KIT } = await import('../src/engine/drumNoteMap');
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
    synth.trigger((kit === 'TR909' ? TR909_KIT : IO808_KIT)[(n - 1) % 12] as never, 0);
    return (await ctx.startRendering()).getChannelData(0).slice();
  };
  if (!hits.has(`${kit}:gain`)) hits.set(`${kit}:gain`, new Float32Array([10 ** (KICK_PEAK[kit] / 20) / peak(await one(49))]));
  const out = (await one(note)).map((v) => v * hits.get(`${kit}:gain`)![0]);
  hits.set(key, out);
  return out;
}

/** `x` above 5 kHz: two 12 dB high-passes in series. */
function high(x: Float32Array): Float32Array {
  const w = 2 * Math.PI * 5000 / SR, alpha = Math.sin(w) / Math.SQRT2, c = Math.cos(w), a0 = 1 + alpha;
  const b0 = (1 + c) / 2 / a0, b1 = -(1 + c) / a0, a1 = -2 * c / a0, a2 = (1 - alpha) / a0;
  let y = x;
  for (let pass = 0; pass < 2; pass++) {
    const out = new Float32Array(y.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < y.length; i++) {
      const v = b0 * y[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = y[i]; y2 = y1; y1 = v; out[i] = v;
    }
    y = out;
  }
  return y;
}

/** The drum voices the tool reports alone, as drum types of the kit maps (src/engine/drumNoteMap.ts). */
const VOICES: Record<string, string[]> = { kick: ['kick'], closedHat: ['closedHat'], openHat: ['openHat'], hats: ['closedHat', 'openHat'] };
const buses = new Map<string, Float32Array>();

/** The drum group and parallel send of every pattern in song order; `without` leaves out these drum types. */
async function drums(song: Song, without: string[] = []): Promise<Float32Array[]> {
  const { IO808_KIT, TR909_KIT } = await import('../src/engine/drumNoteMap');
  const left = (cell: Cell): boolean => {
    if (!without.length || !cell.note || cell.note > 96) return false;
    const kit = song.instruments.find((i) => i.id === cell.instrument)?.synthType === 'TR909' ? TR909_KIT : IO808_KIT;
    return without.includes(kit[(cell.note - 1) % 12]);
  };
  const step = 60 / song.bpm / 4, frames = Math.round(64 * step * SR), lanes = new Map<string, Float32Array>(), out: Float32Array[] = [];
  for (const id of song.sequence) {
    const pattern = song.patterns.find((p) => p.id === id)!;
    let group: Float32Array = new Float32Array(frames), send: Float32Array = new Float32Array(frames), busKey = `${song.bpm}|${song.mixer.groups[0].volume}|${song.mixer.sendBuses[0].volume}|${JSON.stringify([song.mixer.groups[0].insertEffects, song.mixer.sendBuses[0].effects])}`;
    for (const [ci, channel] of pattern.channels.entries()) {
      const strip = song.mixer.channels[ci];
      if (strip?.outputGroup !== 1) continue;
      const curve = song.automationCurves.find((c) => c.patternId === id && c.channelIndex === ci && c.parameter === 'mixer.filterPosition');
      const closed = curve ? Math.max(0, Math.round((curve.points.reduce((s, p) => s + p.value, 0) / curve.points.length - 0.5) * 200) / 100) : 0;
      const rows = channel.rows.map((c): Cell => (left(c) ? {} : c));
      const key = `${ci}|${closed}|${channel.volume}|${JSON.stringify(rows.map((c) => [c.note, c.instrument, c.volume]))}`;
      if (!lanes.has(key)) {
        let lane = new Float32Array(frames), any = false;
        for (const [row, cell] of rows.entries()) {
          if (!cell.note || cell.note > 96) continue;
          const instrument = song.instruments.find((i) => i.id === cell.instrument)!;
          const one = await hit(instrument.synthType as Kit, cell.note), at = Math.round(row * step * SR);
          const gain = 10 ** ((instrument.volume + 10) / 20) * (cell.volume && cell.volume >= 0x10 && cell.volume <= 0x50 ? (cell.volume - 0x10) / 64 : 1);
          for (let i = 0; i < one.length && at + i < frames; i++) lane[at + i] += gain * one[i];
          any = true;
        }
        if (any) lane = (await through([...(strip.insertEffects ?? []), ...(closed > 0.01 ? [lowPass(closed)] : [])], lane, false)).map((v) => v * channel.volume / 100);
        lanes.set(key, lane);
      }
      const sends = channel.rows.flatMap((c) => (c.sendA === undefined ? [] : [c.sendA / 255]));
      group = add(group, lanes.get(key)!);
      send = add(send, lanes.get(key)!, sends.reduce((s, v) => s + v, 0) / (sends.length || 1));
      busKey += `#${key}@${sends.reduce((s, v) => s + v, 0) / (sends.length || 1)}`;
    }
    if (buses.has(busKey)) { out.push(buses.get(busKey)!); continue; }
    const bus = peak(group) > 0 ? await through(song.mixer.groups[0].insertEffects, group, false) : group;
    const parallel = peak(send) > 0 ? await through(song.mixer.sendBuses[0].effects, send, false) : send;
    buses.set(busKey, add(bus.map((v) => v * song.mixer.groups[0].volume), parallel, song.mixer.sendBuses[0].volume));
    out.push(buses.get(busKey)!);
  }
  return out;
}

/** Each of VOICES as it leaves the drum chain beside the other drums, per pattern in song order: [broadband, above 5 kHz]. */
async function drumVoices(song: Song, whole: Float32Array[]): Promise<Record<string, [Float32Array, Float32Array][]>> {
  const out: Record<string, [Float32Array, Float32Array][]> = {};
  for (const [name, types] of Object.entries(VOICES)) {
    const rest = await drums(song, types);
    out[name] = whole.map((x, p) => { const voice = add(x, rest[p], -1); return [voice, high(voice)]; });
  }
  return out;
}
const tenth = (x: number): number => Math.round(10 * x) / 10;
const rmsOf = (parts: Float32Array[]): number => db(Math.sqrt(parts.reduce((s, x) => s + power(x), 0) / parts.length));

/** One 303 line of every pattern in song order, after its Distortion. */
export async function line(song: Song, ci: number): Promise<Float32Array[]> {
  const { DB303Synth, DB303_HEADROOM_GAIN } = await import('../src/engine/db303/DB303Synth');
  const { xmNoteToToneJS } = await import('../src/lib/xmConversions');
  const first = song.patterns.flatMap((p) => p.channels[ci].rows).find((c) => c.instrument)!;
  const instrument = song.instruments.find((i) => i.id === first.instrument)!;
  const { proc, send } = await startWorklet('db303', 'DB303', (DB303Synth as unknown as { transformDB303Glue: (code: string) => string }).transformDB303Glue);
  const synth = Object.create(DB303Synth.prototype) as InstanceType<typeof DB303Synth>;
  let pending: Promise<void>[] = [];
  Object.assign(synth as unknown as Record<string, unknown>, {
    workletNode: { port: { postMessage: (message: unknown) => { pending.push(send(message)); } } }, _disposed: false, _pendingParams: [], _sentParams: new Map<string, number>(),
  });
  const sent = async (): Promise<void> => { await Promise.all(pending); pending = []; };
  synth.applyConfig(instrument.tb303 as never);
  await sent();
  const step = 60 / song.bpm / 4, frames = Math.round(64 * step * SR), gain = DB303_HEADROOM_GAIN * 10 ** (instrument.volume / 20);
  const has = (c: Cell | undefined, flag: number): boolean => !!c && [c.flag1, c.flag2, c.flag3, c.flag4].includes(flag);
  const cells = song.sequence.flatMap((id) => song.patterns.find((p) => p.id === id)!.channels[ci].rows);
  const fx = (instrument.effects ?? []).filter((e) => e.type === 'Distortion'), out: Float32Array[] = [];
  let tied = false;
  for (const [p, id] of song.sequence.entries()) {
    const raw = new Float32Array(frames + 128);
    let done = 0;
    const run = async (to: number): Promise<void> => {
      await sent();
      for (; done < to; done += 128) { const o = stereoOutputs(1, 128); proc.process([], o); raw.set(o[0][0], done); }
    };
    for (let row = 0; row < 64; row++) {
      const cell = cells[p * 64 + row], next = cells[p * 64 + row + 1];
      for (const curve of song.automationCurves) {
        if (curve.patternId === id && curve.channelIndex === ci && curve.parameter.startsWith('tb303.')) synth.set(curve.parameter.slice(6), laneAt(curve, row)!);
      }
      const plays = !!cell.note && cell.note <= 96 && !has(cell, 3);
      if (plays) synth.triggerAttack(xmNoteToToneJS(cell.note!)!, 0, 1, has(cell, 1), has(cell, 2));
      const holds = has(next, 2) || (plays ? has(cell, 5) : tied);
      await run(Math.round((row + 0.6) * step * SR));
      if (!holds) synth.triggerRelease(0);
      tied = plays && has(cell, 5);
      await run(Math.round((row + 1) * step * SR));
    }
    const dry = raw.subarray(0, frames).map((v) => v * gain);
    out.push(peak(dry) > 0 && fx.length ? await through(fx, dry, false) : dry);
  }
  return out;
}

const FOLDER = path.join(HERE, '..', 'public/data/songs/devilbox/303-dirty');
export const readSong = (file: string): Song => JSON.parse(decompressProject(new Uint8Array(readFileSync(file)).buffer)) as Song;
/** RMS in dBFS of the drum group over the whole song, per dirty song file name. */
export async function songDrumLevels(folder = FOLDER): Promise<Record<string, number>> {
  await renderChain(null, new Float32Array(64)); // installs Web Audio for Node
  const out: Record<string, number> = {};
  for (const file of readdirSync(folder).filter((f) => f.endsWith('.dbx')).sort()) {
    const kit = await drums(readSong(path.join(folder, file)));
    out[file] = db(Math.sqrt(kit.reduce((s, x) => s + power(x), 0) / kit.length));
  }
  return out;
}
export interface VoiceLevels { kick: number; hats: number; closedHat: number; openHat: number }
/** RMS in dBFS over the whole song of the kick, both hats, the closed and the open hat, each as it leaves the drum chain beside the other drums. */
export async function songVoiceLevels(file: string): Promise<VoiceLevels> {
  await renderChain(null, new Float32Array(64)); // installs Web Audio for Node
  const song = readSong(file), voices = await drumVoices(song, await drums(song));
  const of = (name: string): number => rmsOf(voices[name].map((v) => v[0]));
  return { kick: of('kick'), hats: of('hats'), closedHat: of('closedHat'), openHat: of('openHat') };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(HERE, '303-song-balance-measure.ts')) {
  await renderChain(null, new Float32Array(64)); // installs Web Audio for Node
  const [, , outFile, part = '', folder = FOLDER] = process.argv;
  const result: Record<string, unknown> = {};
  for (const file of readdirSync(folder).filter((f) => f.endsWith('.dbx') && f.includes(part)).sort()) {
    const song = readSong(path.join(folder, file));
    const kit = await drums(song);
    const lines = song.patterns[0].channels.flatMap((c, ci) => (song.instruments.find((i) => i.id === c.rows.find((r) => r.instrument)?.instrument || i.id === (c as { instrumentId?: number }).instrumentId)?.synthType === 'TB303' ? [ci] : []));
    const acid: Float32Array[][] = [];
    for (const ci of lines) acid.push(await line(song, ci));
    const voices = await drumVoices(song, kit), names = Object.keys(VOICES);
    const acidSum = song.sequence.map((_, p) => { const sum = acid.reduce<Float32Array>((m, a) => add(m, a[p]), new Float32Array(kit[p].length)); return [sum, high(sum)]; });
    type VoiceRow = Record<string, { rms: number[]; overKick: (number | null)[]; over303: (number | null)[] }>;
    /** Voice RMS, and that minus kick RMS and minus 303 RMS, over these patterns, [broadband, above 5 kHz] each; null where either is silent. */
    const voiceRows = (patterns: number[]): VoiceRow => Object.fromEntries(names.map((name) => {
      const of = (parts: Float32Array[][], band: number): number => rmsOf(patterns.map((p) => parts[p][band]));
      const gap = (other: Float32Array[][], band: number): number | null => (of(voices[name], band) > -90 && of(other, band) > -90 ? tenth(of(voices[name], band) - of(other, band)) : null);
      return [name, { rms: [of(voices[name], 0), of(voices[name], 1)], overKick: [gap(voices.kick, 0), gap(voices.kick, 1)], over303: [gap(acidSum, 0), gap(acidSum, 1)] }];
    }));
    const sectionOf = (id: string): string => song.patterns.find((x) => x.id === id)!.name.replace(/ \d+$/, '');
    const sections = new Map<string, { n: number; drums: number; acid: number[]; drumPeak: number; mixPeak: number }>();
    song.sequence.forEach((id, p) => {
      const name = song.patterns.find((x) => x.id === id)!.name.replace(/ \d+$/, '');
      const s = sections.get(name) ?? { n: 0, drums: 0, acid: lines.map(() => 0), drumPeak: 0, mixPeak: 0 };
      s.n++; s.drums += power(kit[p]); acid.forEach((a, i) => { s.acid[i] += power(a[p]); });
      s.drumPeak = Math.max(s.drumPeak, peak(kit[p])); s.mixPeak = Math.max(s.mixPeak, peak(acid.reduce((m, a) => add(m, a[p]), kit[p])));
      sections.set(name, s);
    });
    const rows = [...sections].map(([name, s]) => ({ section: name, patterns: s.n, drumsRms: db(Math.sqrt(s.drums / s.n)), drumsPeak: db(s.drumPeak), acidRms: s.acid.map((a) => db(Math.sqrt(a / s.n))), acidSumRms: db(Math.sqrt(s.acid.reduce((x, a) => x + a, 0) / s.n)), mixPeak: db(s.mixPeak) }));
    const both = rows.filter((r) => r.drumsRms > -60 && r.acidSumRms > -60).map((r) => Math.round(10 * (r.drumsRms - r.acidSumRms)) / 10).sort((a, b) => a - b);
    const all = [...sections.values()].reduce((t, s) => ({ n: t.n + s.n, d: t.d + s.drums, a: t.a + s.acid.reduce((x, a) => x + a, 0) }), { n: 0, d: 0, a: 0 });
    const summary = { groupFader: song.mixer.groups[0].volume, songDrumsRms: db(Math.sqrt(all.d / all.n)), songAcidRms: db(Math.sqrt(all.a / all.n)), songGap: Math.round(10 * (db(Math.sqrt(all.d / all.n)) - db(Math.sqrt(all.a / all.n)))) / 10, medianSectionGap: both[Math.floor(both.length / 2)], sectionGapRange: [both[0], both[both.length - 1]], drumsPeak: Math.max(...rows.map((r) => r.drumsPeak)), mixPeak: Math.max(...rows.map((r) => r.mixPeak)) };
    const voiceSong = voiceRows(song.sequence.map((_, p) => p));
    const voiceSections = [...sections.keys()].map((name) => ({ section: name, voices: voiceRows(song.sequence.flatMap((id, p) => (sectionOf(id) === name ? [p] : []))) }));
    result[file] = { summary, rows, voiceSong, voiceSections };
    console.log(`\n${file}  ${JSON.stringify(summary)}`);
    console.log(`  voices, whole song [broadband/above 5 kHz]: ${names.map((n) => `${n} rms ${voiceSong[n].rms.join('/')} overKick ${voiceSong[n].overKick.join('/')} over303 ${voiceSong[n].over303.join('/')}`).join(' | ')}`);
    for (const v of voiceSections) console.log(`    ${v.section.padEnd(16)} ${names.slice(1).map((n) => `${n} rms ${v.voices[n].rms.join('/')} overKick ${v.voices[n].overKick.join('/')} over303 ${v.voices[n].over303.join('/')}`).join(' | ')}`);
    for (const r of rows) console.log(`  ${r.section.padEnd(16)} x${r.patterns}  drums rms ${r.drumsRms} peak ${r.drumsPeak}  303 rms ${r.acidRms.join(' / ')} sum ${r.acidSumRms}  gap ${Math.round(10 * (r.drumsRms - r.acidSumRms)) / 10}  drums+303 peak ${r.mixPeak}`);
  }
  writeFileSync(outFile, JSON.stringify(result, null, 1));
  process.exit(0);
}
