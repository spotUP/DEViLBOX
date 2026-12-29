/**
 * Renders the reference sounds of pedals.test.ts from the Faust plugins the pedals are ported from.
 * node tools/pedal-references.mjs <checkout of github.com/webaudiomodules/wam-examples at 2179e50>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const FRAMES = 2048;
const RATE = 48000;
const folder = process.argv[2];
if (!folder) throw new Error('Give the wam-examples checkout.');

/** Same signal as in pedals.test.ts. */
const signal = (seed) => {
  let s = seed;
  const noise = () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x3fffffff - 1; };
  return Float32Array.from({ length: FRAMES }, (_, i) => 0.15 * noise() + 0.3 * Math.sin((2 * Math.PI * 110 * i) / RATE));
};

/** Runs a "faust2wasm" plugin the way its Node.js file does. */
async function render(plugin, settings) {
  const dir = join(folder, 'packages', plugin);
  const json = JSON.parse(readFileSync(join(dir, 'Node.js'), 'utf8').match(/return '(\{"name".*\})';/)[1]);
  const module = await WebAssembly.compile(readFileSync(join(dir, `${plugin}.wasm`)));
  const env = Object.fromEntries(WebAssembly.Module.imports(module).filter((i) => i.kind === 'function').map((i) => [i.name, Math[i.name.replace(/^_|f$/g, '')]]));
  const { exports } = await WebAssembly.instantiate(module, { env });
  exports.init(0, RATE);
  const set = (items) => items.forEach((x) => (x.items ? set(x.items) : x.label in settings && exports.setParamValue(0, x.index, settings[x.label])));
  set(json.ui);
  const { inputs, outputs } = json;
  const table = Math.ceil((json.size + 1024) / 16) * 16;
  const at = (channel) => table + 64 + channel * 512;
  if (exports.memory.buffer.byteLength < at(inputs + outputs)) exports.memory.grow(4);
  const pointers = new Int32Array(exports.memory.buffer);
  for (let c = 0; c < inputs + outputs; c++) pointers[table / 4 + c] = at(c);
  const heap = new Float32Array(exports.memory.buffer);
  const input = [signal(1), signal(2)];
  const out = Array.from({ length: outputs }, () => new Float32Array(FRAMES));
  for (let o = 0; o < FRAMES; o += 128) {
    for (let c = 0; c < inputs; c++) heap.set(input[c].subarray(o, o + 128), at(c) / 4);
    exports.compute(0, 128, table, table + inputs * 4);
    for (let c = 0; c < outputs; c++) out[c].set(heap.subarray(at(inputs + c) / 4, at(inputs + c) / 4 + 128), o);
  }
  return out.map((channel) => Buffer.from(channel.buffer).toString('base64'));
}

const CASES = [
  { type: 'BigMuff', plugin: 'BigMuff', old: { Drive: 1 }, ours: {} },
  { type: 'BigMuff', plugin: 'BigMuff', old: { Drive: 50, Input: 6, Tone: 0.8, Output: 80 }, ours: { drive: 50, input: 6, tone: 80, output: 80 } },
  { type: 'TS9Overdrive', plugin: 'TS9_OverdriveFaustGenerated', old: {}, ours: {} },
  { type: 'TS9Overdrive', plugin: 'TS9_OverdriveFaustGenerated', old: { drive: 1, tone: 900, level: 0 }, ours: { drive: 100, tone: 900, level: 0 } },
  { type: 'StonePhaser', plugin: 'StonePhaserStereo', old: {}, ours: {} },
  {
    type: 'StonePhaser', plugin: 'StonePhaserStereo', old: { Color: 1, LFO: 2, Feedback: 95, 'Lo-cut': 100, Mix: 70, 'Stereo phase': 90 },
    ours: { color: 1, rate: 2, feedback: 95, lowCut: 100, blend: 70, stereoPhase: 90 },
  },
];

const out = [];
for (const { plugin, old, ...rest } of CASES) out.push({ ...rest, channels: await render(plugin, old) });
writeFileSync(resolve(import.meta.dirname, '../src/engine/effects/__tests__/fixtures/pedalReferences.json'), `${JSON.stringify(out)}\n`);
