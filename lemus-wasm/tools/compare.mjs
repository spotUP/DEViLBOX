// The wasm build against the native reference: the same event script through both, compared sample by sample, with the CPU share.
//   node lemus-wasm/tools/compare.mjs <scratch folder> [machine ...]       (needs lemus-wasm/build-native/<machine>-reference)
// The workloads are lemus machines/<machine>/tools/bench/main.cpp.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';

const root = resolve(fileURLToPath(import.meta.url), '../../..');
const [scratch, ...only] = process.argv.slice(2);
if (!scratch) throw new Error('usage: compare.mjs <scratch folder> [machine ...]');
const BLOCK = 128;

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

// machine: { workload: [rate, settings, events, input signal (seconds, channel) if the bench plugs one in] }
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
};

for (const [machine, workloads] of Object.entries(machines)) {
  if (only.length && !only.includes(machine)) continue;
  const js = readFileSync(join(root, `public/lemus/${machine}.js`), 'utf8');
  const wasmBinary = readFileSync(join(root, `public/lemus/${machine}.wasm`));
  const create = new Function('window', `${js}\nreturn createLemus;`)({});
  const ids = [...readFileSync(join(root, `lemus-wasm/src/machines/${machine}_params.inc`), 'utf8').matchAll(/^P\((\w+)/gm)].map((m) => m[1]);

  for (const [name, [rate, set, events, signal]] of Object.entries(workloads)) {
    const script = [`rate ${rate}`, ...Object.entries(set).map(([k, v]) => `set ${k} ${v}`), ...events]
      .map((line) => line.replace(/^set (\S+)/, (_, key) => { if (!ids.includes(key)) throw new Error(`${machine} has no ${key}`); return `set ${ids.indexOf(key)}`; }));
    const blocks = script.reduce((n, line) => n + (line.startsWith('render') ? Number(line.split(' ')[1]) : 0), 0);
    // A block of the left channel, a block of the right, in turn: as the reference reads and writes them
    const plugged = signal && Float32Array.from({ length: blocks * BLOCK * 2 }, (_, i) => {
      const block = Math.floor(i / (2 * BLOCK)), ch = Math.floor(i / BLOCK) % 2;
      return signal((block * BLOCK + (i % BLOCK)) / rate, ch);
    });
    const file = join(scratch, 'script.txt'), raw = join(scratch, 'out.f32'), input = join(scratch, 'in.f32');
    writeFileSync(file, script.join('\n') + '\n');
    if (plugged) writeFileSync(input, plugged);
    const nativeSeconds = Number(execFileSync(join(root, `lemus-wasm/build-native/${machine}-reference`), [file, raw, ...(plugged ? [input] : [])], { encoding: 'utf8' }));
    const bytes = readFileSync(raw);
    const want = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    for (const f of [raw, file, input]) rmSync(f, { force: true });

    const m = await create({ wasmBinary });
    const l = m._malloc(4 * BLOCK), r = m._malloc(4 * BLOCK), inPtr = m._malloc(8 * BLOCK);
    let at = 0, first = -1, diffPeak = 0, diffSum = 0, sum = 0, seconds = 0, worst = 0;
    for (const line of script) {
      const [op, a, b] = line.split(' ').map((x, i) => (i ? Number(x) : x));
      if (op === 'rate') m._lemus_create(a, 0);
      else if (op === 'set') m._lemus_set_param(a, b);
      else if (op === 'on') m._lemus_note_on(a, 100);
      else if (op === 'off') m._lemus_note_off(a);
      else for (let i = 0; i < a; i++) {
        if (plugged) m.HEAPF32.set(plugged.subarray(at, at + 2 * BLOCK), inPtr >> 2);
        const t = performance.now();
        m._lemus_process(plugged ? inPtr : 0, l, r, BLOCK);
        const took = (performance.now() - t) / 1000;
        seconds += took; worst = Math.max(worst, took);
        for (const p of [l, r]) for (const v of m.HEAPF32.subarray(p >> 2, (p >> 2) + BLOCK)) {
          const d = Math.abs(v - want[at]);
          if (d !== 0 && first < 0) first = at;
          diffPeak = Math.max(diffPeak, d); diffSum += d * d; sum += v * v; at++;
        }
      }
    }
    const length = at / 2 / rate, dB = (x) => (20 * Math.log10(x)).toFixed(1);
    console.log(`${machine} ${name}: ${at === want.length ? '' : `LENGTH ${at} against ${want.length} `}level ${dB(Math.sqrt(sum / at))} dBFS, ` +
      (first < 0 ? 'bit equal' : `first difference at ${((Math.floor(first / (2 * BLOCK)) * BLOCK) / rate).toFixed(3)} s, peak ${dB(diffPeak)} dBFS, RMS ${dB(Math.sqrt(diffSum / sum))} dB under the signal`) +
      `, wasm ${(100 * seconds / length).toFixed(2)} % of real time (worst block ${(100 * worst * rate / BLOCK).toFixed(0)} %), native ${(100 * nativeSeconds / length).toFixed(2)} %`);
  }
}
