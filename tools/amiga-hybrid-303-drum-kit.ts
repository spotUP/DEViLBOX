/**
 * A drum kit for the Amiga hybrid softsynth, taken from the drums of the 303 demo songs: the app's own TR-808 or TR-909
 * voices (src/engine/io808/IO808Synth.ts, src/engine/tr909/TR909Synth.ts), each hit through the chain of its lane in one drum character
 * (tools/303-drum-characters.ts), rendered offline, no sound made. No third-party samples.
 * Usage: npx tsx --tsconfig <tsconfig> tools/amiga-hybrid-303-drum-kit.ts <character> <bpm> <kick Hz, 0 = as rendered> [out folder | -] [long kick Hz] [drive dB] [TR808 | TR909]
 * (tsconfig as for tools/303-dirt-measure.ts). Default folder: tools/amiga-hybrid-drum-kits/<character>-<kit>.
 * With <long kick Hz> it also writes long-kick: the same voice at Decay 100 through the same chain, read at a moving
 * rate (longKick below), because the engine's kick ends after 552 ms at most and glides over its whole length.
 *
 * Per hit it writes <hit>.wav (48 kHz, 16 bit, mono, the level the chain gives: the reusable original) and <hit>.s8
 * (signed 8 bit at the softsynth's 28604 Hz, peak at full scale: what a .hyb sample instrument holds), and kit.json
 * with lengths, levels and the kick's pitch. The kick is resampled so that its body sits on <kick Hz>.
 * Levels as in tools/303-lane-measure.ts: kick and snare peak at -12 dBFS before the chain, hats at -18; <drive dB> is
 * added to all three, as a drum machine turned up into the same chain: the shapers clip harder.
 * A dirty character (one with `bus` and `parallel`, as rawChicago808 or dirtyWarehouse) also gets its drum group chain and
 * its parallel dirt return at full dirt printed into every hit, wired as tools/build-303-demo-songs.ts wires the mixer.
 * shortcut: the left channel only (the hats chain pans), the drum machine at its default knobs, and the bus compressor
 * sees one hit at a time, not the whole kit. Upgrade when a song needs other knob positions or the kit pumping together.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { SR } from '../src/test/audio/masterChainRig';
import { installRealWebAudio, servePublicToFetch } from '../src/test/audio/realWebAudio';
import { through } from './303-dirt-measure';
import { DRUM_CHARACTERS, busChain, busFader, channelChain, type DrumLane } from './303-drum-characters';

const OUT_RATE = 28604;
const LONG_KICK = 'long-kick', LONG_DECAY = 100;
const HITS: { name: string; lane: DrumLane; type: string; at: number; seconds: number; decay?: number }[] = [
  { name: 'kick', lane: 'kick', type: 'kick', at: 0.01, seconds: 1.5 },
  { name: LONG_KICK, lane: 'kick', type: 'kick', at: 1.51, seconds: 1.5, decay: LONG_DECAY },
  { name: 'snare', lane: 'snare', type: 'snare', at: 0.01, seconds: 1.5 },
  { name: 'closed-hat', lane: 'hats', type: 'closedHat', at: 0.01, seconds: 1 },
  { name: 'open-hat', lane: 'hats', type: 'openHat', at: 1.01, seconds: 1.5 },
];
const peak = (x: Float32Array): number => x.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
const db = (x: number): number => Math.round(200 * Math.log10(x + 1e-12)) / 10;

/** Windowed sinc: output sample i reads the input at i * step. */
function resample(x: Float32Array, step: number): Float32Array {
  const cut = Math.min(1, 1 / step) * 0.95, taps = 24, out = new Float32Array(Math.floor(x.length / step));
  for (let i = 0; i < out.length; i++) {
    const at = i * step, first = Math.ceil(at - taps / cut);
    let sum = 0;
    for (let k = first; k <= at + taps / cut; k++) {
      if (k < 0 || k >= x.length) continue;
      const d = (k - at) * cut, w = 0.5 + 0.5 * Math.cos(Math.PI * d / taps);
      sum += x[k] * w * cut * (d === 0 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d));
    }
    out[i] = sum;
  }
  return out;
}

/** From just before the first sound to where it stays 46 dB under the peak, with a 3 ms fade. */
function trim(x: Float32Array): Float32Array {
  const p = peak(x);
  let a = x.findIndex((v) => Math.abs(v) > p * 0.002), b = x.length - 1;
  while (b > a && Math.abs(x[b]) < p * 10 ** (-46 / 20)) b--;
  a = Math.max(0, a - 8);
  const out = x.slice(a, Math.min(x.length, b + Math.round(0.003 * SR)));
  const fade = Math.min(out.length, Math.round(0.003 * SR));
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  return out;
}

/**
 * A long 808 from the engine's kick. That kick (bassDrum in IO808Synth.ts) glides from 98 to 48 Hz over its whole
 * decay, which is Decay * 5 + 50 ms. Here the hit is read at a moving rate, so that the pitch falls from the same 98 Hz
 * to <hz> within about 70 ms and then stays there. The first milliseconds are read at rate 1: the click is the engine's.
 * The engine's level falls in a straight line to zero; it is taken twice, which gives a curve that fades out smoothly.
 */
function longKick(x: Float32Array, hz: number, decay: number): Float32Array {
  const glide = (decay * 5 + 50) / 1000 * SR, settle = 0.018 * SR, out: number[] = [];
  for (let u = 0; u < x.length - 1; u += (hz + (98 - hz) * Math.exp(-out.length / settle)) / (98 * (48 / 98) ** Math.min(1, u / glide))) {
    const i = Math.floor(u);
    out.push((x[i] + (x[i + 1] - x[i]) * (u - i)) * (1 - u / x.length));
  }
  return Float32Array.from(out);
}

/** Median frequency of the whole cycles between 60 ms and 50 ms before the end. */
function bodyHz(x: Float32Array): number {
  const ups: number[] = [];
  for (let i = Math.round(0.06 * SR); i < x.length - Math.round(0.05 * SR); i++)
    if (x[i - 1] < 0 && x[i] >= 0) ups.push(i - 1 + x[i - 1] / (x[i - 1] - x[i]));
  const hz = ups.slice(1).map((u, i) => SR / (u - ups[i])).sort((p, q) => p - q);
  return hz[hz.length >> 1];
}

function wav(x: Float32Array): Buffer {
  const b = Buffer.alloc(44 + 2 * x.length);
  b.write('RIFF', 0); b.writeUInt32LE(36 + 2 * x.length, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(2 * SR, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(2 * x.length, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), 44 + 2 * i));
  return b;
}

async function main(): Promise<void> {
  const [character, bpmText, hzText, folder, longText, driveText, kitText] = process.argv.slice(2);
  const kit = kitText === 'TR909' ? 'TR909' : 'TR808';
  const bpm = Number(bpmText), kickHz = Number(hzText), longHz = Number(longText ?? 0), drive = Number(driveText ?? 0);
  if (kit === 'TR909' && longHz) throw new Error('the long kick is made from the TR-808 kick only');
  const out = folder && folder !== '-' ? folder : path.join(path.dirname(process.argv[1]), 'amiga-hybrid-drum-kits', `${character}-${kit.toLowerCase()}`);
  mkdirSync(out, { recursive: true });
  installRealWebAudio();
  servePublicToFetch();
  const { IO808Synth } = await import('../src/engine/io808/IO808Synth');
  const { TR909Synth } = await import('../src/engine/tr909/TR909Synth');
  const report: Record<string, unknown> = { character, kit, bpm, driveDb: drive, rate: OUT_RATE, baseNote: 'play at the base note: the entry rate is 28604 Hz', hits: {} };
  for (const lane of ['kick', 'snare', 'hats'] as DrumLane[]) {
    const hits = HITS.filter((h) => h.lane === lane && (h.name !== LONG_KICK || longHz));
    const n = Math.round(hits.reduce((s, h) => s + h.seconds, 0) * SR);
    const ctx = new OfflineAudioContext(1, n, SR);
    const machine = kit === 'TR909' ? new TR909Synth(ctx as never, ctx.destination as never) : new IO808Synth(ctx as never, ctx.destination as never);
    if (machine instanceof TR909Synth) await machine.ensureLoaded();
    const synth = machine as unknown as { trigger: (type: never, time: number, params?: { decay?: number }) => void };
    for (const h of hits) synth.trigger(h.type as never, h.at, { decay: h.decay });
    const bare = (await ctx.startRendering()).getChannelData(0).slice();
    if (peak(bare) < 1e-4) throw new Error(`${lane} rendered silence`);
    // the level is set by the kit's own hits: the long kick comes after them and gets the level of the kick
    const level = 10 ** (((lane === 'hats' ? -18 : -12) + drive) / 20) / peak(bare.subarray(0, Math.round(hits.filter((h) => h.name !== LONG_KICK).reduce((s, h) => s + h.seconds, 0) * SR)));
    let wet = await through(channelChain(character, lane, bpm, kit).slice(1) as never, bare.map((v) => v * level), false);
    const { bus, parallel } = DRUM_CHARACTERS[character];
    if (bus && parallel) {  // the drum group, and send A at the lane's full amount into the dirt return beside it
      const group = await through(busChain(character, 'bus', bpm) as never, wet, false);
      const beside = await through(busChain(character, 'parallel', bpm) as never, wet.map((v) => v * parallel.send[lane]), false);
      wet = group.map((v, i) => (v + beside[i]) * busFader(character));
    }
    let from = 0;
    for (const h of hits) {
      const to = from + Math.round(h.seconds * SR);
      const long = h.name === LONG_KICK, engine = trim(bare.slice(from, to));
      // the long kick keeps the engine's length: a room tail behind it would stretch the moving-rate read
      const cut = long ? trim(wet.slice(from, to)).subarray(0, engine.length + Math.round(0.01 * SR)) : trim(wet.slice(from, to));
      const hit = long ? longKick(cut, longHz, LONG_DECAY) : cut;
      from = to;
      const was = h.lane === 'kick' ? bodyHz(hit) : 0;
      const step = SR / OUT_RATE * (was && kickHz && !long ? kickHz / was : 1);
      const low = resample(hit, step), p = peak(low);
      const s8 = Buffer.from(Int8Array.from(low, (v) => Math.round(127 * v / p)).buffer);
      writeFileSync(path.join(out, `${h.name}.wav`), wav(hit));
      writeFileSync(path.join(out, `${h.name}.s8`), s8.subarray(0, s8.length & ~1));
      if (process.env.KIT_F32) for (const [tag, x] of [['', hit], ['-engine', engine]] as const)
        writeFileSync(path.join(process.env.KIT_F32, `${h.name}${tag}.f32`), Buffer.from(Float32Array.from({ length: 2 * SR }, (_, i) => x[i >> 1] ?? 0).buffer));
      (report.hits as Record<string, unknown>)[h.name] = { bytes: s8.length & ~1, ms: Math.round(1000 * low.length / OUT_RATE), peakDb: db(peak(hit)), enginePeakDb: db(peak(engine) * level),
        rmsDb: db(Math.sqrt(hit.reduce((s, v) => s + v * v, 0) / hit.length)), ...(was ? { bodyHzRendered: Math.round(100 * was) / 100, bodyHz: long ? longHz : kickHz || was } : {}) };
    }
  }
  writeFileSync(path.join(out, 'kit.json'), JSON.stringify(report, null, 1) + '\n');
  console.log(JSON.stringify(report));
  process.exit(0);
}

if (process.argv[1]?.endsWith('amiga-hybrid-303-drum-kit.ts')) void main();
