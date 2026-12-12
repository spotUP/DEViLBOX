// Plays <prefix>.blob through the shipped public/fc/FC.wasm (the browser keyboard voice) and compares the
// left channel with the native render <prefix>.f32. Usage: node compare-wasm.mjs <prefix> <note> <frames>
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const [prefix, noteArg, framesArg] = process.argv.slice(2);
const note = Number(noteArg), frames = Number(framesArg);
const wasmPath = fileURLToPath(new URL('../../../public/fc/FC.wasm', import.meta.url));
let mem;
const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {
  env: { emscripten_resize_heap: (size) => { mem.grow(Math.ceil((size - mem.buffer.byteLength) / 65536)); return 1; } },
});
const x = instance.exports;
mem = x.memory;
x.__wasm_call_ctors();

const blob = readFileSync(`${prefix}.blob`);
const ctx = x.fc_init(48000);
const h = x.fc_create_player(ctx);
const bp = x.malloc(blob.length);
new Uint8Array(mem.buffer, bp, blob.length).set(blob);
if (x.fc_load_instrument(ctx, h, bp, blob.length) !== 0) throw new Error('blob rejected by FC.wasm');
x.fc_note_on(ctx, h, note, 100);
const lp = x.malloc(128 * 4), rp = x.malloc(128 * 4);
const wasm = new Float32Array(frames);
for (let at = 0; at < frames; at += 128) {
  const n = Math.min(128, frames - at);
  x.fc_render(ctx, h, lp, rp, n);
  wasm.set(new Float32Array(mem.buffer, lp, n), at);
}
const nat = new Float32Array(readFileSync(`${prefix}.f32`).buffer.slice(0));
let exact = 0, maxDiff = 0, firstDiff = -1;
for (let i = 0; i < frames; i++) {
  const d = Math.abs(nat[i] - wasm[i]);
  if (d === 0) exact++; else if (firstDiff < 0) firstDiff = i;
  if (d > maxDiff) maxDiff = d;
}
console.log(`frames=${frames} bitExact=${exact} firstDiff=${firstDiff} maxAbsDiff=${maxDiff}`);
process.exit(exact === frames ? 0 : 1);
