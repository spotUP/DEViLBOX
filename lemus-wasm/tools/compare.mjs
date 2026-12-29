// The wasm build against the native reference: the same event script through both, compared sample by sample, with the CPU share.
//   node lemus-wasm/tools/compare.mjs <scratch folder> [machine ...]       (needs lemus-wasm/build-native/<machine>-reference)
// The workloads are lemus machines/<machine>/tools/bench/main.cpp (rat: tools/ratgolden, a3630: tools/a3630bench).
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

const ms20Bass = { vco1_scale: 1, lpf_cutoff: 4, lpf_peak: 7, lpf_eg2: 7, eg2_decay: 3, eg2_sustain: 2 };
const ms20Scream = { vco2_level: 8, vco2_wave: 1, hpf_cutoff: 4, hpf_peak: 8, lpf_cutoff: 6, lpf_peak: 9, lpf_mg: 4, mg_freq: 3 };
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
