// The wasm build against the native reference: the same event script through both, compared sample by sample, with the CPU share.
//   node lemus-wasm/tools/compare.mjs <scratch folder>       (needs lemus-wasm/build-native/proone-reference)
// The workloads are lemus machines/proone/tools/bench/main.cpp.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';

const root = resolve(fileURLToPath(import.meta.url), '../../..');
const scratch = process.argv[2];
if (!scratch) throw new Error('usage: compare.mjs <scratch folder>');
const js = readFileSync(join(root, 'public/lemus/proone.js'), 'utf8');
const wasmBinary = readFileSync(join(root, 'public/lemus/proone.wasm'));
const create = new Function('window', `${js}\nreturn createLemus;`)({});
const ids = [...readFileSync(join(root, 'lemus-wasm/src/machines/proone_params.inc'), 'utf8').matchAll(/^P\((\w+)/gm)].map((m) => m[1]);

const riff = [0, 0, 12, 0, 3, 5, 7, 10];
const melody = (notes, blocks) => notes.flatMap((n) => [`on ${48 + n}`, `render ${blocks}`, `off ${48 + n}`, `render ${Math.ceil(blocks / 4)}`]);
const workloads = {
  idle: [48000, {}, ['render 1500']],
  note: [48000, {}, ['on 48', 'render 750', 'off 48', 'render 375']],
  bass: [48000, { osca_pulse: 1, resonance: 6, filt_env: 6, filt_d: 3 }, melody([...riff, ...riff], 70)],
  'sync-sweep': [48000, { osca_sync: 1, mod_fenv: 7, route_fenv: 1, dest_osca_freq: 2, filt_a: 6, filt_d: 7, cutoff: 8 }, melody([7, 12, 0], 350)],
  everything: [44100, { osca_pulse: 1, oscb_saw: 1, oscb_tri: 1, oscb_pulse: 1, mix_b: 7, mix_noise: 4, resonance: 9, glide: 4, lfo_square: 1, mod_lfo: 5,
    dest_oscb_pw: 2, route_lfo: 1, mod_oscb: 3, dest_filter: 2, arp: 2, lfo_freq: 7 }, ['on 48', 'on 52', 'on 55', 'on 60', 'render 1550']],
  'drone-res': [48000, { drone: 1, mix_a: 0, resonance: 10, cutoff: 5 }, ['render 1125']],
};

for (const [name, [rate, set, events]] of Object.entries(workloads)) {
  const script = [`rate ${rate}`, ...Object.entries(set).map(([k, v]) => `set ${ids.indexOf(k)} ${v}`), ...events];
  const file = join(scratch, `${name}.txt`), raw = join(scratch, `${name}.f32`);
  writeFileSync(file, script.join('\n') + '\n');
  const nativeSeconds = Number(execFileSync(join(root, 'lemus-wasm/build-native/proone-reference'), [file, raw], { encoding: 'utf8' }));
  const bytes = readFileSync(raw);
  const want = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  rmSync(raw); rmSync(file);

  const m = await create({ wasmBinary });
  const l = m._malloc(512), r = m._malloc(512);
  let at = 0, first = -1, diffPeak = 0, diffSum = 0, sum = 0, seconds = 0, worst = 0;
  for (const line of script) {
    const [op, a, b] = line.split(' ').map((x, i) => (i ? Number(x) : x));
    if (op === 'rate') m._lemus_create(a, 0);
    else if (op === 'set') m._lemus_set_param(a, b);
    else if (op === 'on') m._lemus_note_on(a, 100);
    else if (op === 'off') m._lemus_note_off(a);
    else for (let i = 0; i < a; i++) {
      const t = performance.now();
      m._lemus_process(0, l, r, 128);
      const took = (performance.now() - t) / 1000;
      seconds += took; worst = Math.max(worst, took);
      for (const v of m.HEAPF32.subarray(l >> 2, (l >> 2) + 128)) {
        const d = Math.abs(v - want[at]);
        if (d !== 0 && first < 0) first = at;
        diffPeak = Math.max(diffPeak, d); diffSum += d * d; sum += v * v; at++;
      }
    }
  }
  const length = at / rate, dB = (x) => (20 * Math.log10(x)).toFixed(1);
  console.log(`${name}: ${at === want.length ? '' : `LENGTH ${at} against ${want.length} `}level ${dB(Math.sqrt(sum / at))} dBFS, ` +
    (first < 0 ? 'bit equal' : `first difference at sample ${first}, peak ${dB(diffPeak)} dBFS, RMS ${dB(Math.sqrt(diffSum / sum))} dB under the signal`) +
    `, wasm ${(100 * seconds / length).toFixed(2)} % of real time (worst block ${(100 * worst * rate / 128).toFixed(0)} %), native ${(100 * nativeSeconds / length).toFixed(2)} %`);
}
