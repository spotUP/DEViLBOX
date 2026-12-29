/* Takes the assembled hy_core.s out of a built UpRoughTing.wasm or AmigaHybrid.wasm, for -DHY_CORE_BIN of CMakeLists.txt.
 *   node up-rough-ting-wasm/hy_core_from_wasm.mjs public/up-rough-ting/UpRoughTing.wasm hy_core.bin */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const here = new URL('CMakeLists.txt', import.meta.url);
const [, length, sha256] = /set\(HY_CORE_BIN_IS (\d+) ([0-9a-f]{64})\)/.exec(readFileSync(here, 'utf8'));
const file = readFileSync(process.argv[2]);
let at = 8;
const number = () => { let v = 0, shift = 1, byte; do { byte = file[at++]; v += (byte & 127) * shift; shift *= 128; } while (byte & 128); return v; };

const parts = []; // the start data of the memory: [address, bytes]
while (at < file.length) {
  const id = file[at++], size = number(), end = at + size;
  if (id === 11) for (let n = number(); n > 0; n--) {
    if (number() !== 0 || file[at++] !== 0x41) throw new Error('a data segment of a kind this does not read');
    const address = number();
    if (file[at++] !== 0x0b) throw new Error('a data segment of a kind this does not read');
    const bytes = number();
    parts.push([address, file.subarray(at, at + bytes)]);
    at += bytes;
  }
  at = end;
}
const memory = Buffer.alloc(Math.max(...parts.map(([a, b]) => a + b.length)));
for (const [a, b] of parts) b.copy(memory, a);

const start = Buffer.from('6000003e', 'hex'); // the first jump of its table
for (let i = memory.indexOf(start); i >= 0; i = memory.indexOf(start, i + 1)) {
  const core = memory.subarray(i, i + Number(length));
  if (createHash('sha256').update(core).digest('hex') !== sha256) continue;
  writeFileSync(process.argv[3], core);
  console.log(`${length} bytes from address ${i}`);
  process.exit(0);
}
throw new Error('this file does not hold the core that CMakeLists.txt names');
