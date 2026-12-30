// The wasm build against the native reference: the same event script through both, compared sample by sample, with the CPU share.
//   node lemus-wasm/tools/compare.mjs <scratch folder> [machine ...]       (needs lemus-wasm/build-native/<machine>-reference)
// The workloads are lemus machines/<machine>/tools/bench/main.cpp (rat: tools/ratgolden, a3630: tools/a3630bench). sh101 and tb303
// run without their ROM; "test program" runs their CPU on a program of our own (test-programs.json).
// The native build must use the compiler and C++ library of Emscripten: clang++ -stdlib=libc++ (libstdc++ has another
// std::normal_distribution, which the machines' noise comes from). RUNS=<n> times each block n times and keeps the shortest.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';

const root = resolve(fileURLToPath(import.meta.url), '../../..');
const [scratch, ...only] = process.argv.slice(2);
if (!scratch) throw new Error('usage: compare.mjs <scratch folder> [machine ...]');
const BLOCK = 128, RUNS = Number(process.env.RUNS ?? 1);

const riff = [0, 0, 12, 0, 3, 5, 7, 10];
const melody = (notes, blocks) => notes.flatMap((n) => [`on ${48 + n}`, `render ${blocks}`, `off ${48 + n}`, `render ${Math.ceil(blocks / 4)}`]);

/** The bench's drum loop: kick, snare and hat */
const drums = (t) => {
  const b = t % 0.5, s = (t + 0.25) % 0.5, h = t % 0.125, turn = 2 * Math.PI;
  return 0.5 * Math.sin(turn * (50 + 100 * Math.exp(-40 * b)) * b) * Math.exp(-12 * b) +
    0.3 * Math.sin(turn * 1777 * s * (1 + s)) * Math.exp(-25 * s) + 0.1 * Math.sin(turn * 7919 * h * (1 + 3 * h)) * Math.exp(-90 * h);
};
const sine = (hz, t) => Math.sin(2 * Math.PI * hz * t);
/** `blocks` blocks, each after the settings `at(seconds)` gives */
const moving = (blocks, at) => Array.from({ length: blocks }, (_, i) => [...Object.entries(at((i * BLOCK) / 48000)).map(([k, v]) => `set ${k} ${v}`), 'render 1']).flat();
const dots = (rotation) => 1 + 8 * rotation;
const both = (values) => Object.fromEntries(['a', 'b'].flatMap((ch) => Object.entries(values).map(([k, v]) => [`${ch}_${k}`, v])));

/** ratgolden's palm-muted riff, 0.03 s later on the right */
const guitar = (gain) => (t, ch) => {
  const step = (t + 0.03 * ch) / 0.25, tn = (step % 1) * 0.25, hz = [82.41, 82.41, 98, 82.41, 110, 82.41, 123.47, 98, 146.83, 196][Math.floor(step) % 10];
  let v = 0;
  for (let h = 1; h <= 8; h++) v += (Math.sin(2 * Math.PI * hz * h * tn + 0.3 * h) / (h * h)) * Math.exp(-tn * (6 + h));
  return gain * 0.35 * v;
};
const saw = (hz, t) => 2 * ((hz * t) % 1) - 1;
/** ratgolden's detuned chord */
const chord = (t) => 0.15 * [110, 110.7, 164.8, 220.9, 277.2].reduce((v, hz, i) => v + saw(hz, t + i / 700), 0) * Math.min(1, t / 0.2);
/** A sine at 0 VU: -18 dBFS */
const vu = 10 ** (-18 / 20) * Math.SQRT2;
const pad = (t, ch) => { let v = 0; for (let h = 1; h <= 10; h++) v += (Math.sin(2 * Math.PI * (ch ? 270 : 180) * h * t) / (h * h)) * (1 + 0.5 * sine(3, t)); return 0.25 * v; };

/** The benches' line of 16ths: [note or -1, accent, slides into it] per step, played as the tracker plays it. */
const blocksOf = (seconds) => Math.round((seconds * 48000) / BLOCK);
const line = (steps, bpm, seconds) => {
  const step = blocksOf(60 / bpm / 4), out = ['render 19'];
  for (let i = 0, last = -1; i < Math.floor(blocksOf(seconds) / step); i++) {
    const [note, accent, slide] = steps[i % steps.length], next = steps[(i + 1) % steps.length];
    if (note < 0) { out.push(`render ${step}`); last = -1; continue; }
    out.push(`step ${note} ${accent ? 127 : 90} ${slide && last >= 0 ? 1 : 0}`);
    if (next[2] && next[0] >= 0) out.push(`render ${step}`);
    else out.push(`render ${Math.round(step / 2)}`, `off ${note}`, `render ${step - Math.round(step / 2)}`);
    last = note;
  }
  return out;
};
const slidesInto = (notes, slides, accents = []) => notes.map((n, i) => [n, accents[i], slides[(i + notes.length - 1) % notes.length]]);
const monoLine = slidesInto([48, 48, 60, 51, -1, 53, 48, 55, 58, 48, 72, 46, -1, 50, 62, 43], [0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0]);
const acidLine = slidesInto([36, 36, 48, 39, -1, 41, 36, 43, 46, 36, 60, 34, -1, 38, 50, 31], [0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0],
  [1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0]);
/** `line` with the settings `at(seconds)` gives before each block */
const automated = (events, at) => {
  let block = 0;
  return events.flatMap((e) => (e.startsWith('render') ? Array.from({ length: Number(e.split(' ')[1]) }, () =>
    [...Object.entries(at((block++ * BLOCK) / 48000)).map(([k, v]) => `set ${k} ${v}`), 'render 1']).flat() : [e]));
};
const wave = (t, rate, phase = 0) => 5 + 5 * Math.sin(t * rate + phase);
/** Noise in the places of the TR-909's sample ROMs: nothing of the unit */
const noiseRom = (seed, length = 32768) => {
  let x = seed;
  return Buffer.from(Array.from({ length }, () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return x & 0xff; })).toString('hex');
};
const tr909Samples = [1, 2, 3].map((i) => `rom ${i} ${noiseRom(i)}`), tr909Notes = [36, 38, 43, 47, 50, 37, 39, 42, 46, 49, 51];
const tr606Notes = [36, 38, 41, 48, 49, 46, 42];
const tr707Sounds = [1, 2, 3, 4].map((i) => `rom ${i} ${noiseRom(i)}`), tr707Notes = [35, 36, 38, 40, 41, 45, 48, 37, 56, 39, 54, 42, 46, 49, 51];
const drumulatorSounds = [1, 2, 3, 4].map((i) => `rom ${i} ${noiseRom(i, 16384)}`), drumulatorNotes = [36, 38, 37, 39, 41, 45, 48, 42, 46, 49, 56, 59, 60];
const programs = JSON.parse(readFileSync(join(root, 'lemus-wasm/tools/test-programs.json'), 'utf8'));
/** The SP-12's sound ROMs with noise in them: a bank is two ROMs, its list of 12 sounds at the end (upstream core/voicemode.cpp) */
const sp12Bank = (first) => {
  const all = Buffer.concat([Buffer.from(noiseRom(first + 1), 'hex'), Buffer.from(noiseRom(first + 2), 'hex')]), output = [2, 2, 3, 3, 3, 3, 3, 5, 0, 1, 0, 1, 0, 1, 0, 1, 6, 6, 6, 4, 4, 7, 7, 7];
  let at = 32768 + 0x7feb;
  for (let s = 0; s < 12; s++, at -= 19) {
    const start = s * 4000;
    [0xfffd, start + 3994, 65536 - 3994, start].forEach((v, i) => all.writeUInt16BE(v, at + 2 * i));
    all.fill(0x20, at + 8, at + 18);
    all[at + 8] = 0x80; all[at + 9] = output[first + s]; all[at + 18] = first + s;
  }
  all[at + 18] = 0xff;
  return [all.subarray(0, 32768), all.subarray(32768)];
};
const sp12Levels = Buffer.from(Array.from({ length: 32 }, (_, i) => (i === 0 ? 0 : Math.round(255 * 10 ** ((1.5 * (i - 31)) / 20)))));
const sp12Roms = [...sp12Bank(0), ...sp12Bank(12), Buffer.alloc(32768), Buffer.alloc(32768), sp12Levels].map((rom, i) => `rom ${i + 2} ${rom.toString('hex')}`), sp12Notes = [36, 38, 41, 45, 48, 39, 42, 46, 49, 51, 56];
const hr16Roms = [`rom 0 ${programs.hr16.padEnd(65536, '0')}`, ...[1, 2].map((i) => `rom ${i} ${noiseRom(i, 524288)}`)], hr16Notes = [36, 38, 41, 45, 48, 39, 42, 46, 49, 51, 56];
const ry30Roms = [`rom 0 ${programs.ry30.padStart(262144, '0')}`, ...[1, 2].map((i) => `rom ${i} ${noiseRom(i, 1048576)}`)], ry30Notes = [36, 38, 41, 45, 48, 39, 42, 46, 49, 51, 56];
const r100Roms = [`rom 0 ${'0'.repeat(65536)}`, `rom 1 ${programs.r100.padStart(65536, '0')}`, `rom 2 ${noiseRom(2, 524288)}`], r100Notes = [36, 38, 41, 45, 48, 39, 42, 46, 49, 51, 56];
const ms20Bass = { vco1_scale: 1, lpf_cutoff: 4, lpf_peak: 7, lpf_eg2: 7, eg2_decay: 3, eg2_sustain: 2 };
const ms20Scream = { vco2_level: 8, vco2_wave: 1, hpf_cutoff: 4, hpf_peak: 8, lpf_cutoff: 6, lpf_peak: 9, lpf_mg: 4, mg_freq: 3 };
const minimoogBass = { range1: 1, on2: 1, vol2: 8, freq2: 0.42, cutoff: -2, emphasis: 5.5, amount: 7, f_decay: 3.5, f_sustain: 1, l_sustain: 6, kbd1: 1 };
const minimoogLine = [-12, -12, 0, -5, -9, -12, -2, -7, -12, -12, 0, -5, -9, -12, -2, -7, -12, -12, 0, -5, -9, -12, -2, -7];
const ms20Everything = { vco1_wave: 2, vco1_pw: 4, vco2_wave: 3, vco2_level: 7, vco2_pitch: 3, portamento: 4, fm_mg: 3, fm_eg1: 2, eg1_attack: 4,
  hpf_cutoff: 3, hpf_peak: 6, hpf_mg: 5, lpf_peak: 8, lpf_eg2: 5, mg_freq: 7 };

// machine: { workload: [rate, settings, events, input signal (seconds, channel) if the bench plugs one in, side chain signal] }
const machines = {
  proone: {
    idle: [48000, {}, ['render 1500']],
    note: [48000, {}, ['on 48', 'render 750', 'off 48', 'render 375']],
    bass: [48000, { osca_pulse: 1, resonance: 6, filt_env: 6, filt_d: 3 }, melody([...riff, ...riff], 70)],
    'sync-sweep': [48000, { osca_sync: 1, mod_fenv: 7, route_fenv: 1, dest_osca_freq: 2, filt_a: 6, filt_d: 7, cutoff: 8 }, melody([7, 12, 0], 350)],
    everything: [44100, { osca_pulse: 1, oscb_saw: 1, oscb_tri: 1, oscb_pulse: 1, mix_b: 7, mix_noise: 4, resonance: 9, glide: 4, lfo_square: 1, mod_lfo: 5,
      dest_oscb_pw: 2, route_lfo: 1, mod_oscb: 3, dest_filter: 2, arp: 2, lfo_freq: 7 }, ['on 48', 'on 52', 'on 55', 'on 60', 'render 1550']],
    'drone-res': [48000, { drone: 1, mix_a: 0, resonance: 10, cutoff: 5 }, ['render 1125']],
  },
  bbe362: {
    'idle, then asleep': [48000, {}, ['render 1500'], () => 0],
    'sine-1k-18': [48000, {}, ['render 750'], (t) => 0.125 * sine(1000, t)],
    'drums-noon': [48000, {}, ['render 1500'], (t, ch) => 0.25 * drums(t + 0.01 * ch)],
    'drums-max-hot': [48000, { lo: 9, process: 9 }, ['render 1125'], (t, ch) => 0.9 * drums(t + 0.01 * ch)],
    'knob-sweep': [48000, {}, moving(1500, (t) => { const v = Math.min(1, t / 3.5); return { process: dots(v), lo: dots(1 - v) }; }), (t, ch) => 0.25 * drums(t + 0.01 * ch)],
    'function-toggle': [48000, { lo: dots(0.7), process: dots(0.7) }, moving(1500, (t) => ({ function: t % 1.5 < 0.75 ? 1 : 0 })), (t) => 0.2 * sine(330, t) + 0.1 * drums(t)],
  },
  rat: {
    guitar: [48000, {}, ['render 750'], guitar(1)],
    'chord, all full': [48000, { distortion: 10, filter: 10, volume: 10 }, ['render 750'], chord],
    'one signal for both sides': [48000, { distortion: 7, filter: 4, volume: 6 }, ['render 560'], (t) => guitar(1)(t, 0)],
    'loud, 44.1 kHz': [44100, { distortion: 6, filter: 2, volume: 8, input: 24 }, ['render 520'], guitar(3)],
    'burst, then asleep': [48000, { distortion: 10 }, ['render 2250'], (t, ch) => (t < 0.5 ? guitar(1)(t, ch) : 0)],
    'knobs moved': [48000, {}, moving(1125, (t) => ({ distortion: (10 * t) / 3, filter: 10 - (10 * t) / 3, volume: 5 + 4.5 * sine(1.3, t) })), guitar(1)],
    footswitch: [48000, {}, moving(750, (t) => ({ on: Math.floor(t / 0.4) % 2 === 0 ? 1 : 0 })), guitar(1)],
  },
  a3630: {
    'idle, then asleep': [48000, {}, ['render 1500'], () => 0],
    'sine-0vu-4to1': [48000, both({ threshold: 0.5 }), ['render 750'], (t) => vu * sine(1000, t)],
    'drums-peak': [48000, both({ threshold: 0.333, ratio: 0.833, peak: 1, knee: 1, attack: 0.2, release: 0.3 }), ['render 1125'], (t, ch) => drums(t + 0.1 * ch)],
    'bass-gate': [48000, both({ threshold: 0.4, ratio: 0.6, gate: 0.35, rate: 0.3 }), ['render 1500'], (t) => (t % 1 < 0.5 ? 0.3 : 0.002) * saw(55, t) * Math.exp(-(t % 0.25) * 3)],
    'stereo-link, 44.1 kHz': [44100, { ...both({ threshold: 0.25, ratio: 1, output: 0.75 }), link: 1 }, ['render 1300'], pad],
    'threshold-sweep': [48000, {}, moving(1500, (t) => both({ threshold: 1 - t / 4 })), (t) => 2 * vu * sine(220, t)],
    'side-chain': [48000, { ...both({ threshold: 0.3, ratio: 1 }), a_sidechain: 1 }, ['render 1125'], pad, (t) => 0.5 * drums(t)],
    'power off and on': [48000, {}, ['render 200', 'set power 0', 'render 1500', 'set power 1', 'render 500'], (t) => vu * sine(1000, t)],
  },
  sh101: {
    midi: [48000, {}, line(monoLine, 120, 8)],
    'midi, 44.1 kHz': [44100, {}, line(monoLine, 120, 4)],
    bright: [48000, { pulse_level: 10, saw_level: 10, sub_level: 10, noise_level: 3, cutoff: 8, resonance: 7, vcf_env: 6, sustain: 8, volume: 10 }, line(monoLine, 120, 6)],
    'pwm-lfo-porta': [48000, { pulse_level: 10, saw_level: 0, pwm_source: 0, pulse_width: 6, vco_mod: 3, lfo_rate: 6, porta_mode: 0, portamento: 5, trigger: 2 }, line(monoLine, 120, 6)],
    'longrun-resmax': [48000, { resonance: 10, cutoff: 6, vcf_env: 4, vcf_kybd: 10, sustain: 10 }, line(monoLine, 120, 16)],
    automation: [48000, {}, automated(line(monoLine, 120, 8), (t) => ({ cutoff: 5 + 4 * Math.sin(t * 1.3), resonance: wave(t, 0.7, 1), vcf_env: wave(t, 0.9, 2),
      decay: wave(t, 0.5, 3), pulse_width: wave(t, 1.1, 4), tune: Math.sin(t * 2.3), volume: 6 + 4 * Math.sin(t * 0.3) }))],
    'idle, then asleep': [48000, {}, ['render 38', 'on 48', 'render 75', 'off 48', 'render 2900']],
    'bend, folded notes, power': [48000, { bender: 0.4, mod_push: 1 }, ['on 24', 'render 200', 'bend 2.5', 'render 200', 'off 24', 'on 108', 'render 200', 'set power 0', 'render 400', 'set power 1', 'render 300']],
    'test program': [48000, { sustain: 8 }, [`rom 0 ${programs.sh101}`, 'song 130 1', 'on 53', 'render 200', 'on 55', 'render 200', 'set sync 1', 'render 700', 'off 53', 'render 100']],
  },
  tb303: {
    midi: [48000, {}, line(acidLine, 125, 8)],
    'midi, 44.1 kHz': [44100, {}, line(acidLine, 125, 4)],
    'resmax-cutmax': [48000, { resonance: 10, cutoff: 10, env_mod: 10, decay: 0, accent: 10, volume: 10 }, line(acidLine, 125, 6)],
    'resmax-cutmin-square': [48000, { resonance: 10, cutoff: 0, env_mod: 3, decay: 10, accent: 10, waveform: 1 }, line(acidLine, 125, 6)],
    'square-trims': [48000, { waveform: 1, tm3: 8.5, full_cutoff: 3000, accent: 0, decay: 2 }, line(acidLine, 125, 6)],
    automation: [48000, {}, automated(line(acidLine, 125, 8), (t) => ({ cutoff: wave(t, 1.3), resonance: wave(t, 0.7, 1), env_mod: wave(t, 0.9, 2), decay: wave(t, 0.5, 3),
      accent: wave(t, 1.1, 4), tuning: Math.sin(t * 2.3), volume: 6 + 4 * Math.sin(t * 0.3) }))],
    'longrun-resmax': [48000, { cutoff: 10, resonance: 10, env_mod: 6, decay: 4, accent: 8 }, line(acidLine, 125, 20)],
    'waveform-switch': [48000, {}, automated(line(acidLine, 125, 6), (t) => ({ waveform: Math.floor(t / 0.37) % 2 }))],
    'idle, then asleep': [48000, {}, ['render 38', 'on 36', 'render 75', 'off 36', 'render 2900']],
    'the other units': [48000, {}, [1, 2, 3, 4, 5, 6, 7].flatMap((u) => [`set unit ${u}`, ...line(acidLine, 125, 2)])],
    'hammer, tie, bend': [48000, { resonance: 8 }, ['step 36 90 0', 'render 60', 'step 48 90 2', 'render 60', 'step 48 127 1', 'render 60', 'off 48', 'render 60', 'bend -5', 'render 60', 'off 48', 'render 200']],
    'test program': [48000, {}, [`rom 0 ${programs.tb303}`, 'song 130 1', 'render 400', 'step 48 127 0', 'render 60', 'off 48', 'render 200', 'set sync 1', 'render 700', 'set volume 0', 'render 200', 'set volume 7', 'render 500']],
  },
  ms20: {
    idle: [48000, {}, ['render 1500']],
    note: [48000, {}, ['on 60', 'render 750', 'off 60', 'render 375']],
    bass: [48000, ms20Bass, melody([12, 12, 24, 19, 15, 12, 22, 17], 75)],
    scream: [48000, ms20Scream, melody([7, 12, 0], 300)],
    everything: [44100, ms20Everything, melody([0, 7, 12, 24, 19, 31, 36, 12, 5], 138)],
    'self-oscillation': [48000, { vco1_level: 0, lpf_cutoff: 5, lpf_peak: 10 }, ['on 60', 'render 1125']],
    'scream, Rev 2': [48000, { ...ms20Scream, filter_rev: 1 }, melody([7, 12, 0], 300)],
    'everything, Rev 2': [44100, { ...ms20Everything, filter_rev: 1 }, melody([0, 7, 12, 24, 19, 31, 36, 12, 5], 138)],
    'low pass at the top': [48000, { lpf_cutoff: 10, lpf_peak: 10 }, ['on 60', 'render 750']],
    'both filters at the top': [48000, { lpf_cutoff: 10, lpf_peak: 10, hpf_cutoff: 10, hpf_peak: 10 }, ['on 60', 'render 750']],
    'cables, signal processor': [48000, { in_esp: 20, esp_level: 8, in_trig: 17, in_sh: 7, in_sh_clock: 2, in_total_ext: 9, fm_mg: 3, in_vco_cv: 15 }, ['render 1125'], guitar(1)],
  },
  tr808: {
    'every voice': [48000, {}, [36, 38, 41, 45, 48, 37, 39, 56, 49, 46, 42].flatMap((n) => [`on ${n}`, 'render 190'])],
    'every voice, 44.1 kHz': [44100, {}, [36, 38, 41, 45, 48, 37, 39, 56, 49, 46, 42].flatMap((n) => [`on ${n}`, 'render 172'])],
    'all at once': [48000, {}, Array.from({ length: 8 }, () => [36, 38, 41, 45, 48, 37, 39, 56, 49, 46, 42].map((n) => `on ${n}`).concat('render 47')).flat()],
    'other sounds, early board': [48000, { revision: 0, tm_noise: 7.27767754, lc: 1, mc: 1, hc: 1, cl: 1, ma: 1, bd_decay: 9, cy_decay: 9 }, [36, 38, 41, 45, 48, 37, 39, 49].flatMap((n) => [`on ${n}`, 'render 190'])],
    'idle, falls asleep': [48000, {}, ['on 37', 'render 1500']],
  },
  tr909: {
    'every voice': [48000, {}, [...tr909Samples, ...tr909Notes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'every voice, 44.1 kHz': [44100, {}, [...tr909Samples, ...tr909Notes.flatMap((n) => [`on ${n}`, 'render 172'])]],
    'all at once': [48000, {}, [...tr909Samples, ...Array.from({ length: 8 }, () => tr909Notes.map((n) => `on ${n}`).concat('render 47')).flat()]],
    'first units, other knobs': [48000, { age: 0, bdpitch: 52, tm: 6, bd_decay: 9, sd_snappy: 9, lt_tune: 1, cr_tune: 8 }, [...tr909Samples, ...tr909Notes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'idle, falls asleep': [48000, {}, ['on 37', 'render 1500']],
    'test program': [48000, {}, [`rom 0 ${programs.tr909.padEnd(16384, '0')}`, 'render 100', 'set key_1 1', 'render 40', 'set key_1 0', 'render 200', 'on 38', 'render 200']],
  },
  tr606: {
    'every voice': [48000, {}, [...tr606Notes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'every voice, 44.1 kHz': [44100, {}, [...tr606Notes.flatMap((n) => [`on ${n}`, 'render 172'])]],
    'all at once': [48000, {}, [...Array.from({ length: 8 }, () => tr606Notes.map((n) => `on ${n}`).concat('render 47')).flat()]],
    'other knobs': [48000, { tm3: 9, tempo: 8, ac_level: 9, volume: 4 }, [...tr606Notes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'idle, falls asleep': [48000, {}, ['on 38', 'render 1500']],
  },
  tr707: {
    'every voice': [48000, {}, [...tr707Sounds, ...tr707Notes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'every voice, 44.1 kHz': [44100, {}, [...tr707Sounds, ...tr707Notes.flatMap((n) => [`on ${n}`, 'render 172'])]],
    'all at once': [48000, {}, [...tr707Sounds, ...Array.from({ length: 8 }, () => tr707Notes.map((n) => `on ${n}`).concat('render 47')).flat()]],
    'other knobs': [48000, { resonator: 8, bd_level: 4, volume: 4 }, [...tr707Sounds, ...tr707Notes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'idle, falls asleep': [48000, {}, [...tr707Sounds, 'on 37', 'render 1500']],
  },
  drumulator: {
    'every voice': [48000, {}, [...drumulatorSounds, ...drumulatorNotes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'every voice, 44.1 kHz': [44100, {}, [...drumulatorSounds, ...drumulatorNotes.flatMap((n) => [`on ${n}`, 'render 172'])]],
    'all at once': [48000, {}, [...drumulatorSounds, ...Array.from({ length: 8 }, () => drumulatorNotes.map((n) => `on ${n}`).concat('render 47')).flat()]],
    'other knobs': [48000, { mix: 4, osc_lt: 1, rt3: 8 }, [...drumulatorSounds, ...drumulatorNotes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'idle, falls asleep': [48000, {}, [...drumulatorSounds, 'on 37', 'render 1500']],
  },
  sp12: {
    'every voice': [48000, {}, [...sp12Roms, ...sp12Notes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'every voice, 44.1 kHz': [44100, {}, [...sp12Roms, ...sp12Notes.flatMap((n) => [`on ${n}`, 'render 172'])]],
    'all at once': [48000, {}, [...sp12Roms, ...Array.from({ length: 8 }, () => sp12Notes.map((n) => `on ${n}`).concat('render 47')).flat()]],
    'other knobs': [48000, { mix: 4 }, [...sp12Roms, ...sp12Notes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'idle': [48000, {}, [...sp12Roms, 'on 38', 'render 1500']],
  },
  hr16: {
    'every voice': [48000, {}, [...hr16Roms, ...hr16Notes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'every voice, 44.1 kHz': [44100, {}, [...hr16Roms, ...hr16Notes.flatMap((n) => [`on ${n}`, 'render 172'])]],
    'all at once': [48000, {}, [...hr16Roms, ...Array.from({ length: 8 }, () => hr16Notes.map((n) => `on ${n}`).concat('render 47')).flat()]],
    'other knobs': [48000, { slider: 8, volume: 4 }, [...hr16Roms, ...hr16Notes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'idle': [48000, {}, [...hr16Roms, 'on 38', 'render 1500']],
  },
  ry30: {
    'every voice': [48000, {}, [...ry30Roms, ...ry30Notes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'every voice, 44.1 kHz': [44100, {}, [...ry30Roms, ...ry30Notes.flatMap((n) => [`on ${n}`, 'render 172'])]],
    'all at once': [48000, {}, [...ry30Roms, ...Array.from({ length: 8 }, () => ry30Notes.map((n) => `on ${n}`).concat('render 47')).flat()]],
    'other knobs': [48000, { data: 8, wheel: 3, volume: 4 }, [...ry30Roms, ...ry30Notes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'idle': [48000, {}, [...ry30Roms, 'on 38', 'render 1500']],
  },
  r100: {
    'every voice': [48000, {}, [...r100Roms, ...r100Notes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'every voice, 44.1 kHz': [44100, {}, [...r100Roms, ...r100Notes.flatMap((n) => [`on ${n}`, 'render 172'])]],
    'all at once': [48000, {}, [...r100Roms, ...Array.from({ length: 8 }, () => r100Notes.map((n) => `on ${n}`).concat('render 47')).flat()]],
    'other knobs': [48000, { volume: 4, metronome: 9 }, [...r100Roms, ...r100Notes.flatMap((n) => [`on ${n}`, 'render 190'])]],
    'idle': [48000, {}, [...r100Roms, 'on 38', 'render 1500']],
  },
  minimoog: {
    'new note at the instant of the key-up': [48000, { l_decay: 3, l_sustain: 0 }, ['on 48', 'render 1400', 'off 48', 'on 50', 'render 400', 'off 50', 'on 50', 'render 300']],
    'idle, falls asleep': [48000, {}, ['render 1500']],
    note: [48000, { on2: 1, vol2: 8, emphasis: 6 }, ['render 4', 'on 48', 'render 934', 'off 48', 'render 187']],
    pulses: [48000, { wave1: 3, on2: 1, wave2: 4, vol2: 8, on3: 1, wave3: 5, vol3: 8, freq2: 0.28, freq3: -0.42, cutoff: 2 }, ['on 48', 'render 934', 'off 48', 'render 187']],
    hard: [48000, { range1: 5, cutoff: 5 }, ['on 81', 'render 934', 'off 81', 'render 187']],
    'hard, 44.1 kHz': [44100, { range1: 5, cutoff: 5 }, ['on 81', 'render 858', 'off 81', 'render 172']],
    'emphasis 10': [48000, { on2: 1, on3: 1, vol2: 10, vol3: 10, freq2: 0.28, freq3: -0.42, emphasis: 10, cutoff: 1 }, ['on 48', 'render 934', 'off 48', 'render 187']],
    'filter contour': [48000, { cutoff: -3, emphasis: 5, amount: 10, f_decay: 2.5, f_sustain: 0 }, melody([0, 7, 12, 7, 0, 7, 12, 7, 0, 7, 12, 7], 45)],
    'oscillator 3 sweeps the filter': [48000, { filter_mod: 1, osc3_control: 0, range3: 0, freq3: 2.8, cutoff: -1, emphasis: 6, mod_wheel: 1 }, ['on 48', 'render 934', 'off 48', 'render 187']],
    'noise sweeps the filter': [48000, { filter_mod: 1, mod_mix: 10, cutoff: -1, emphasis: 6, mod_wheel: 1 }, ['on 48', 'render 934', 'off 48', 'render 187']],
    'cable from phones': [48000, { phones_to_ext: 1, on_ext: 1, vol_ext: 6, phones: 7, emphasis: 3 }, ['on 48', 'render 934', 'off 48', 'render 187']],
    'feedback screams': [48000, { phones_to_ext: 1, on_ext: 1, vol_ext: 10, phones: 10, cutoff: 3.5, emphasis: 10, kbd1: 1, kbd2: 1, l_decay: 3, volume: 10 }, ['on 48', 'render 934', 'off 48', 'render 187']],
    bass: [48000, minimoogBass, melody(minimoogLine, 38)],
    'bass, 44.1 kHz': [44100, minimoogBass, melody(minimoogLine, 34)],
    'knobs turned': [48000, { on2: 1, vol2: 7 }, ['on 48', ...moving(1050, (t) => ({ cutoff: 4 * sine(0.7, t), emphasis: 4 + 3 * sine(0.3, t) }))]],
    'power, A-440, wheels': [48000, {}, ['set a440 1', 'render 200', 'set power 0', 'render 100', 'set power 1', 'render 900', 'set a440 0', 'on 60', 'set pitch_wheel 1', 'render 200', 'set osc_mod 1', 'set on3 1', 'set mod_wheel 0.8', 'render 300']],
  },
};

for (const [machine, workloads] of Object.entries(machines)) {
  if (only.length && !only.includes(machine)) continue;
  const js = readFileSync(join(root, `public/lemus/${machine}.js`), 'utf8');
  const wasmBinary = readFileSync(join(root, `public/lemus/${machine}.wasm`));
  const create = new Function('window', `${js}\nreturn createLemus;`)({});
  const ids = [...readFileSync(join(root, `lemus-wasm/src/machines/${machine}_params.inc`), 'utf8').matchAll(/^P\((\w+)/gm)].map((m) => m[1]);

  for (const [name, [rate, set, events, signal, sideChain]] of Object.entries(workloads)) {
    const script = [`rate ${rate}`, ...Object.entries(set).map(([k, v]) => `set ${k} ${v}`), ...events]
      .map((line) => line.replace(/^set (\S+)/, (_, key) => { if (!ids.includes(key)) throw new Error(`${machine} has no ${key}`); return `set ${ids.indexOf(key)}`; }));
    const blocks = script.reduce((n, line) => n + (line.startsWith('render') ? Number(line.split(' ')[1]) : 0), 0);
    // A block of each input in turn (left, right, side chain left and right), as the reference reads them
    const plugged = signal && Float32Array.from({ length: blocks * BLOCK * 4 }, (_, i) => {
      const block = Math.floor(i / (4 * BLOCK)), ch = Math.floor(i / BLOCK) % 4, t = (block * BLOCK + (i % BLOCK)) / rate;
      return ch < 2 ? signal(t, ch) : sideChain ? sideChain(t, ch - 2) : 0;
    });
    const file = join(scratch, 'script.txt'), raw = join(scratch, 'out.f32'), input = join(scratch, 'in.f32');
    writeFileSync(file, script.join('\n') + '\n');
    if (plugged) writeFileSync(input, plugged);
    const nativeSeconds = Number(execFileSync(join(root, `lemus-wasm/build-native/${machine}-reference`), [file, raw, ...(plugged ? [input] : [])], { encoding: 'utf8' }));
    const bytes = readFileSync(raw);
    const want = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    for (const f of [raw, file, input]) rmSync(f, { force: true });

    let at = 0, first = -1, diffPeak = 0, diffSum = 0, sum = 0;
    const took = new Float64Array(blocks).fill(Infinity);
    for (let run = 0; run < RUNS; run++) {
      const m = await create({ wasmBinary });
      const l = m._malloc(4 * BLOCK), r = m._malloc(4 * BLOCK), inPtr = m._malloc(16 * BLOCK);
      let block = 0;
      for (const line of script) {
        const [op, a, b] = line.split(' ').map((x, i) => (i ? Number(x) : x));
        if (op === 'rate') m._lemus_create(a, 0);
        else if (op === 'set') m._lemus_set_param(a, b);
        else if (op === 'on') m._lemus_note_on(a, 100);
        else if (op === 'off') m._lemus_note_off(a);
        else if (op === 'step') m._lemus_note_step(a, b, Number(line.split(' ')[3]));
        else if (op === 'bend') m._lemus_bend(a);
        else if (op === 'song') m._lemus_transport(a, b);
        else if (op === 'rom') {
          const data = Buffer.from(line.split(' ')[2], 'hex'), bytes = new Uint8Array(a === 0 ? Math.max(2048, data.length) : data.length), at = m._malloc(bytes.length);
          bytes.set(data);
          m.HEAPU8.set(bytes, at);
          if (m._lemus_set_rom(a, at, bytes.length) !== 0) throw new Error('ROM refused');
          m._free(at);
        }
        else for (let i = 0; i < a; i++, block++) {
          if (plugged) m.HEAPF32.set(plugged.subarray(4 * BLOCK * block, 4 * BLOCK * (block + 1)), inPtr >> 2);
          const t = performance.now();
          m._lemus_process(plugged ? inPtr : 0, l, r, BLOCK);
          took[block] = Math.min(took[block], (performance.now() - t) / 1000);
          if (run === 0) for (const p of [l, r]) for (const v of m.HEAPF32.subarray(p >> 2, (p >> 2) + BLOCK)) {
            const d = Math.abs(v - want[at]);
            if (d !== 0 && first < 0) first = at;
            diffPeak = Math.max(diffPeak, d); diffSum += d * d; sum += v * v; at++;
          }
        }
      }
    }
    const seconds = took.reduce((a, b) => a + b, 0), worst = took.reduce((a, b) => Math.max(a, b), 0);
    const length = at / 2 / rate, dB = (x) => (20 * Math.log10(x)).toFixed(1);
    console.log(`${machine} ${name}: ${at === want.length ? '' : `LENGTH ${at} against ${want.length} `}level ${dB(Math.sqrt(sum / at))} dBFS, ` +
      (first < 0 ? 'bit equal' : `first difference at ${((Math.floor(first / (2 * BLOCK)) * BLOCK) / rate).toFixed(3)} s, peak ${dB(diffPeak)} dBFS, RMS ${dB(Math.sqrt(diffSum / sum))} dB under the signal`) +
      `, wasm ${(100 * seconds / length).toFixed(2)} % of real time (worst block ${(100 * worst * rate / BLOCK).toFixed(0)} %), native ${(100 * nativeSeconds / length).toFixed(2)} %`);
  }
}
