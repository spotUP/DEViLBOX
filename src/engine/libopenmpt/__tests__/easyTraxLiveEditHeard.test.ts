// @vitest-environment node
/**
 * EasyTrax (.etx, route 'med-module'): a cell edit made while the song plays is heard. The cell is re-encoded with
 * encodeEasyTraxCell into the raw module bytes (the same carrier patchEasyTraxModule writes) and hot-reloaded into the real
 * chiptune3 worklet + libopenmpt wasm. Reference = the same hot reload with the UNCHANGED bytes. Skipped without test-data/easytrax.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeEasyTraxCell, easyTraxLayout, encodeEasyTraxCell } from '@/lib/import/formats/easyTraxLayout';

type Proc = {
  handleMessage_: (m: { data: { cmd: string; val?: unknown } }) => void;
  process: (i: unknown[], o: Float32Array[][], p: unknown) => boolean;
  modulePtr: number;
};
type Wasm = {
  _openmpt_module_get_current_order: (m: number) => number;
  _openmpt_module_get_current_pattern: (m: number) => number;
  _openmpt_module_get_current_row: (m: number) => number;
  _openmpt_module_get_pattern_row_channel_command: (m: number, p: number, r: number, c: number, cmd: number) => number;
};
const SR = 48000;
const FILE = join(process.cwd(), 'test-data/easytrax', 'rave.etx');

const loadWorklet = async (): Promise<{ Ctor: new (o: unknown) => Proc; wasm: Wasm }> => {
  const g = globalThis as Record<string, unknown>;
  let Ctor!: new (o: unknown) => Proc;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as typeof Ctor; };
  g.sampleRate = SR;
  g.currentTime = 0;
  const workletPath: string = '../../../../public/chiptune3/chiptune3.worklet.js';
  await import(/* @vite-ignore */ workletPath);
  for (let i = 0; i < 100 && !g.__libopenmpt; i++) await new Promise((r) => setTimeout(r, 100));
  return { Ctor, wasm: g.__libopenmpt as Wasm };
};

const ab = (b: Uint8Array | ArrayBuffer): ArrayBuffer => (b instanceof ArrayBuffer ? b.slice(0) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);

describe.skipIf(!existsSync(FILE))('EasyTrax live edit while playing', () => {
  it('an encoded cell is heard after hot reload, against the same reload with unchanged bytes', async () => {
    const { Ctor, wasm } = await loadWorklet();
    const raw = new Uint8Array(readFileSync(FILE));
    const orig = ab(raw);
    const layout = easyTraxLayout(orig)!;
    expect(layout, 'etx layout').toBeDefined();

    // Walk the song on libopenmpt, record (pattern,row) visited per 128-frame block over 6 s.
    const out = [[new Float32Array(128), new Float32Array(128)]];
    const probe = new Ctor({});
    probe.handleMessage_({ data: { cmd: 'play', val: orig.slice(0) } });
    const seen = new Map<string, number>();
    for (let b = 0; b < (6 * SR) / 128; b++) {
      probe.process([], out, {});
      const k = `${wasm._openmpt_module_get_current_pattern(probe.modulePtr)}:${wasm._openmpt_module_get_current_row(probe.modulePtr)}`;
      if (!seen.has(k)) seen.set(k, b);
    }
    probe.handleMessage_({ data: { cmd: 'stop' } });
    // Candidates: stored note cells at positions libopenmpt first reaches between 3 s and 5 s (after the reload point).
    const cands: { p: number; c: number; r: number; off: number }[] = [];
    for (const [k, b] of seen) {
      const t = (b * 128) / SR;
      if (t < 3 || t > 5) continue;
      const [p, r] = k.split(':').map(Number);
      for (let c = 0; c < layout.numChannels; c++) {
        const off = layout.getCellFileOffset!(p, r, c);
        if (off >= 0 && decodeEasyTraxCell(raw.subarray(off, off + 4)).note > 0) cands.push({ p, c, r, off });
      }
    }
    expect(cands.length, 'played note cells').toBeGreaterThan(0);
    const T = 7;
    const render = (module: ArrayBuffer | null, from: ArrayBuffer, seconds: number, reloadAtSec: number): Float32Array => {
      const p = new Ctor({});
      p.handleMessage_({ data: { cmd: 'play', val: from.slice(0) } });
      const o = [[new Float32Array(128), new Float32Array(128)]];
      const n = (seconds * SR) / 128;
      const res = new Float32Array(n * 128);
      for (let b = 0; b < n; b++) {
        if (module && b === Math.round((reloadAtSec * SR) / 128)) p.handleMessage_({ data: { cmd: 'hotReload', val: module.slice(0) } });
        p.process([], o, {});
        res.set(o[0][0], b * 128);
      }
      p.handleMessage_({ data: { cmd: 'stop' } });
      return res;
    };
    const diff = (a: Float32Array, b: Float32Array) => {
      let n = 0, first = -1;
      for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-6) { n++; if (first < 0) first = i; }
      return { n, firstSec: first < 0 ? -1 : first / SR };
    };
    const plainOrig = render(null, orig, T, 0);
    // The cell must be audible: the module patched from the start sounds different from the unpatched one.
    let cell = cands[0], edited = orig, oracle = { n: 0, firstSec: -1 };
    for (const cd of cands) {
      const stored = raw.subarray(cd.off, cd.off + 4);
      const d = decodeEasyTraxCell(stored);
      const bytes = raw.slice();
      bytes.set(encodeEasyTraxCell({ ...d, note: d.note + 2, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }, stored), cd.off);
      oracle = diff(plainOrig, render(null, ab(bytes), T, 0));
      if (oracle.n > 0) { cell = cd; edited = ab(bytes); break; }
    }
    expect(Buffer.from(edited).equals(Buffer.from(orig)), 'an audible cell exists').toBe(false);
    const live = diff(render(orig, orig, T, 1), render(edited, orig, T, 1));
    const msg = `cell ${JSON.stringify(cell)} of ${cands.length} candidates; patched-from-start vs plain: ${JSON.stringify(oracle)}; reload edited vs reload unchanged: ${JSON.stringify(live)}`;
    console.log(msg);
    expect(oracle.n, msg).toBeGreaterThan(0);
    expect(live.n, msg).toBeGreaterThan(0);
    // The edit is first heard at the edited cell, not before it.
    expect(live.firstSec, msg).toBeGreaterThanOrEqual(3);
  }, 120000);
});
