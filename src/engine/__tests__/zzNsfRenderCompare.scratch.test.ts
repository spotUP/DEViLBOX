// scratch (deleted before commit): render old vs new NSF->fur conversions through Furnace dispatch, compare $4000-$400B per block
import fs from 'node:fs';
import { it, expect, beforeAll } from 'vitest';
import { startWorklet, stereoOutputs, loadSharedWorkletScripts } from './workletHarness';
import { installFurnaceFileOpsWasm } from '../../lib/import/__tests__/furnaceFileOpsWasmHarness';
import { FurnaceDispatchEngine } from '../furnace-dispatch/FurnaceDispatchEngine';
const SP = process.env.NSF_SP!;
const CASES = [['bionic7', '/Users/spot/Downloads/NSFE/bioniccommando.nsfe', 7], ['metroid2', '/Users/spot/Downloads/Metroid (EMU).zophar/Metroid (1986-08)(Nintendo R&D1)(Nintendo).nsf', 2], ['metroid3', '/Users/spot/Downloads/Metroid (EMU).zophar/Metroid (1986-08)(Nintendo R&D1)(Nintendo).nsf', 3]] as const;
/* eslint-disable @typescript-eslint/no-explicit-any */
let worklet: any;
beforeAll(async () => {
  installFurnaceFileOpsWasm(); loadSharedWorkletScripts();
  worklet = await startWorklet('furnace-dispatch', 'FurnaceDispatch');
  const eng: any = FurnaceDispatchEngine.getInstance();
  worklet.proc.port.postMessage = (m: unknown) => eng.handleWorkletMessage(m);
  eng.workletNode = { port: { postMessage: (m: unknown) => { void worklet.send(m); }, onmessage: null }, connect() {} };
  eng.initialized = true;
}, 60000);
async function render(fur: Uint8Array, name: string, blocks: number) {
  const { parseFurnaceFile } = await import('@/lib/import/parsers/FurnaceToSong');
  const song = await parseFurnaceFile(fur.slice().buffer, name + '.fur');
  const proc = worklet.proc; const eng: any = FurnaceDispatchEngine.getInstance();
  const r = await eng.startWithCoordinator({ dispatchEnginePosition() {} }, { song, synthBus: null, isStillCurrent: () => true, initialSongPos: 0, initialPattPos: 0 });
  expect(r.started).toBe(true);
  const handle = [...proc.chips.values()].map((c: any) => c.handle).at(-1);
  const out = proc.module._malloc(8192 * 8);
  proc.module._furnace_dispatch_reg_dump(handle, 1);
  const outs = stereoOutputs(37);
  const reg = new Map<number, number>(); const snaps: string[] = [];
  for (let blk = 0; blk < blocks; blk++) {
    proc.process([], outs);
    const n = proc.module._furnace_dispatch_reg_writes(handle, out, 8192);
    if (n > 0) { const a = new Int32Array(proc.getHeapBuffer(), out, n * 2); for (let j = 0; j < n; j++) reg.set(a[2 * j], a[2 * j + 1]); }
    const per = (lo: number) => ((reg.get(lo + 1) ?? 0) & 7) << 8 | (reg.get(lo) ?? 0);
    snaps.push([per(0x4002), per(0x4006), per(0x400a)].join(','));
  }
  eng.seqStop(); proc.module._free(out);
  return snaps;
}
for (const [name, path, track] of CASES) {
  it.skipIf(!SP)(name, async () => {
    const { nsfToFurWasm, NSF_DEFAULT_FRAMES } = await import('../../lib/import/wasm/FurnaceFileOps');
    const fur = new Uint8Array(await nsfToFurWasm(new Uint8Array(fs.readFileSync(path)), track, NSF_DEFAULT_FRAMES));
    const old = `${SP}/furs/${name}.old.fur`;
    if (!fs.existsSync(old)) { fs.writeFileSync(old, fur); return; }
    const blocks = 375 * 40; // 40 s
    const a = await render(new Uint8Array(fs.readFileSync(old)), name + 'old', blocks);
    const b = await render(process.env.SAME ? new Uint8Array(fs.readFileSync(old)) : fur, name + 'new', blocks);
    let diff = 0, first = -1;
    for (let i = 0; i < blocks; i++) if (a[i] !== b[i]) { diff++; if (first < 0) first = i; }
    console.log(`${name}: blocks ${blocks}, differ ${diff}, first ${first} old ${a[first]} new ${b[first]}`);
    fs.writeFileSync(`${SP}/furs/${name}.diff.json`, JSON.stringify({ diff, first, old: a.slice(Math.max(0, first - 5), first + 40), neu: b.slice(Math.max(0, first - 5), first + 40) }));
  }, 600000);
}
