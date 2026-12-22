/**
 * paula-log.ts - every Paula register write the UADE player makes, one line each:
 *   <seconds> AUD<n><reg> <value>
 * The Amiberry fork writes the same writes with UPROUGH_CIALOG, so a disk can be compared with UADE write by write.
 *
 *   npx tsx tools/uade-audit/paula-log.ts <song> <out.log> [seconds]
 */
import { readFileSync, writeFileSync } from 'fs';
import { basename, dirname } from 'path';
import { companionFilesFromDir } from './listingFromDir';
import { addCompanions, loadUADEModule, refreshHeap, renderToSamples, type UADEModule } from './uadeRenderCore';

const RATE = 44100;
/** Small chunks: the log ring holds 512 writes, and a full ring would lose some. */
const CHUNK = 128;
const RING = 512;
const REGS = ['LCH', 'LCL', 'LEN', 'PER', 'VOL', 'DAT'];
type LogModule = UADEModule & {
  _uade_wasm_enable_paula_log(on: number): void;
  _uade_wasm_get_paula_log4(out: number, max: number): number;
};

const [song, out, secs = '30'] = process.argv.slice(2);
if (!song || !out) throw new Error('usage: paula-log.ts <song> <out.log> [seconds]');
const mod = await loadUADEModule() as LogModule;
if (mod._uade_wasm_init(RATE) !== 0) throw new Error('UADE init failed');
const name = basename(song);
addCompanions(mod, companionFilesFromDir(dirname(song), name));
const ptr = mod._malloc(RING * 16);
const lines: string[] = [];
let armed = false;
let last = 0;
const drain = (): void => {
  // The load clears the switch, so it is set after the first chunk.
  if (!armed) { mod._uade_wasm_enable_paula_log(1); armed = true; return; }
  const n = mod._uade_wasm_get_paula_log4(ptr, RING);
  if (n >= RING - 1) throw new Error('Paula log ring overflowed: use a smaller chunk');
  refreshHeap(mod);
  const words = new Uint32Array(mod.HEAPU8.buffer, ptr, n * 4);
  for (let i = 0; i < n; i++) {
    const w = words[i * 4];
    const ch = w >>> 24;
    if (ch > 3) continue;
    const at = words[i * 4 + 3];
    // The renderer starts over on the next subsong when one is silent: keep only the run that sounds, without the
    // first chunk (UADE's own reset writes), which the first run does not log either.
    if (at < last) lines.length = 0;
    last = at;
    if (at < CHUNK) continue;
    lines.push(`${(words[i * 4 + 3] / RATE).toFixed(5)} AUD${ch}${REGS[(w >>> 16) & 0xff]} ${w & 0xffff}`);
  }
};
await renderToSamples(mod, new Uint8Array(readFileSync(song)), name, {
  sampleRate: RATE, seconds: Number(secs), chunkSize: CHUNK, onChunk: drain,
});
writeFileSync(out, lines.join('\n') + '\n');
console.log(`${lines.length} writes -> ${out}`);
