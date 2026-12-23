/**
 * Owner 2026-12-23: an instrument's effects were heard from the keyboard and not in the song. The TFMX decoder tells
 * which macro each voice plays and leaves the macros of an isolation slot out of its own (filtered) mix.
 * Real engine class, worklet and WASM on real songs.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';
import { isReplacedInstrument } from '@engine/replayer/hybridInstruments';
import type { SlotInstruments } from '@engine/tone/ChannelRoutedEffects';
import { TFMX_MACRO_EFFTYP } from '@/types/tfmxNative';
import { loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs } from '../../__tests__/workletHarness';
import { TFMXEngine } from '../TFMXEngine';

const SONGS = ['monkey island', 'turrican 2 level 0-intro', 'hbtitle'];
const QUANTA = 11250; // 30 s
const LSB = 1 / 32768;

type Message = Record<string, unknown>;
interface Wasm { HEAPU8: Uint8Array; _tfmx_module_scope(ctx: number): number; _tfmx_module_scope_instruments(ctx: number): number }
interface Inner { wasm: Wasm; ctx: number; _moduleVoices: number }

// LamePaulaMixer: in the 7-voice mode voices 3-6 are summed and clipped to 8 bits before they reach the mix. A real
// song drives that sum over the limit, and clip(lead) + clip(rest) is then not clip(lead + rest): no split can add up
// there. What the clipping changes is known to the bit, through the mixer's gains (panning 75) and one-pole filter.
const VIRTUAL_VOICES = [3, 4, 5, 6];
const VIRTUAL_GAIN = [0.75 / 256, 0.25 / 256]; // left, right
const FILTER = (3.14159265 * 2 * 4420.97) / 48000;
const clip8 = (v: number) => Math.max(-128, Math.min(127, v));

/** Per sample of the block just played: what clipping the lead and the rest apart adds to the virtual voices' sum. */
function clippingApart(w: Inner, lead: number): Float64Array {
  const change = new Float64Array(128);
  if (w._moduleVoices < 7) return change;
  const scope = new Int16Array(w.wasm.HEAPU8.buffer, w.wasm._tfmx_module_scope(w.ctx), 8 * 128);
  const macros = w.wasm._tfmx_module_scope_instruments(w.ctx);
  for (let i = 0; i < 128; i++) {
    let taken = 0, rest = 0;
    for (const v of VIRTUAL_VOICES) {
      const sample = Math.trunc(scope[v * 128 + i]! / 256);
      if (w.wasm.HEAPU8[macros + v * 128 + i] === lead - 1) taken += sample; else rest += sample;
    }
    change[i] = clip8(taken) + clip8(rest) - clip8(taken + rest);
  }
  return change;
}

beforeAll(() => { loadSharedWorkletScripts(); });

const mdat = (name: string) => songBuffer(`public/data/songs/tfmx/mdat.${name}`);
const parse = (name: string) => parseTFMXFile(mdat(name), `mdat.${name}`);

async function open(name: string, slots: [mask: number, instruments?: SlotInstruments][] = []) {
  const w = await startWorklet('tfmx', 'TFMX');
  await w.send({ type: 'loadModule', mdatBuffer: mdat(name), smplBuffer: songBuffer(`public/data/songs/tfmx/smpl.${name}`), subsong: 0 });
  const engine = Object.assign(Object.create(TFMXEngine.prototype) as TFMXEngine, {
    _nodeReady: true, _slotMasks: [0, 0, 0, 0], _slotInstruments: [],
    workletNode: { port: { postMessage: (m: Message) => { void w.send(m); } } },
  } as object);
  slots.forEach(([mask, instruments], s) => engine.addIsolation(s, mask, instruments));
  await w.send({ type: 'modulePlay' });
  const out = () => { const o = stereoOutputs(5); w.proc.process([], o); return o; };
  return { ...w, out };
}

/** Every instrument number a grid pattern names: the note columns and the macro effect of stacked notes. */
function namedIn(pattern: ReturnType<typeof parse>['patterns'][number]): Set<number> {
  const typs = ['effTyp', 'effTyp2', 'effTyp3', 'effTyp4', 'effTyp5', 'effTyp6', 'effTyp7', 'effTyp8'] as const;
  const params = ['eff', 'eff2', 'eff3', 'eff4', 'eff5', 'eff6', 'eff7', 'eff8'] as const;
  const ids = new Set<number>();
  for (const ch of pattern.channels) for (const c of ch.rows) {
    if (c.instrument) ids.add(c.instrument);
    typs.forEach((t, i) => { if (c[t] === TFMX_MACRO_EFFTYP) ids.add((c[params[i]!] ?? 0) + 1); });
  }
  return ids;
}

function leadOf(song: ReturnType<typeof parse>): number {
  const uses = new Map<number, number>();
  for (const p of song.patterns) for (const ch of p.channels) for (const c of ch.rows) if (c.note >= 1 && c.note <= 96 && c.instrument) uses.set(c.instrument, (uses.get(c.instrument) ?? 0) + 1);
  return [...uses].sort((a, b) => b[1] - a[1])[0]![0];
}

describe.each(SONGS)('an instrument with effects in the TFMX song %s', (name) => {
  it('has the number the grid gives it', async () => {
    const song = parse(name);
    for (const i of song.instruments) expect(isReplacedInstrument(i, false), i.name).toBe(false);
    const w = await open(name);
    const inner = w.proc as unknown as Inner;
    let step = -1, seen = 0, starts = 0, named = 0, offByOne = 0;
    let ids = new Set<number>();
    const last = new Array<number>(8).fill(255), heard = new Set<number>();
    for (let q = 0; q < QUANTA; q++) {
      w.out();
      for (; seen < w.posted.length; seen++) {
        const m = w.posted[seen] as unknown as { type: string; step?: number };
        if (m.type !== 'modulePosition' || m.step === undefined || m.step === step) continue;
        step = m.step;
        // Positions come every 100 ms, so a note may start just before its step is reported: the next step counts too.
        const at = song.tfmxNative!.gridSteps.indexOf(step);
        ids = new Set([at, at + 1].flatMap((p) => (song.patterns[p] ? [...namedIn(song.patterns[p]!)] : [])));
      }
      const base = inner.wasm._tfmx_module_scope_instruments(inner.ctx);
      for (let v = 0; v < inner._moduleVoices; v++) {
        const macro = inner.wasm.HEAPU8[base + v * 128 + 127]!;
        if (macro === last[v] || step < 0) continue;
        last[v] = macro;
        starts++;
        heard.add(macro);
        if (ids.has(macro + 1)) named++;
        if (ids.has(macro)) offByOne++;
      }
    }
    expect(starts).toBeGreaterThan(20);
    expect(heard.size).toBeGreaterThan(1);
    expect(named / starts).toBeGreaterThan(0.98);
    expect(offByOne).toBeLessThan(named);
  }, 120000);

  it('leaves the mix for its slot, and the other instruments stay', async () => {
    const lead = leadOf(parse(name));
    const plain = await open(name);
    const leadOut = await open(name, [[-1, { only: [lead] }]]);
    const restOut = await open(name, [[-1, { without: [lead] }]]);
    const allOut = await open(name, [[-1]]);
    let mixError = 0, slotError = 0, carried = 0, left = 0;
    const clipped = [0, 0];
    for (let q = 0; q < QUANTA; q++) {
      const p = plain.out(), a = leadOut.out(), b = restOut.out(), all = allOut.out();
      const change = clippingApart(plain.proc as unknown as Inner, lead);
      for (let side = 0; side < 2; side++) for (let i = 0; i < 128; i++) {
        const at = (o: Float32Array[][], output: number) => o[output]![side]![i]!;
        clipped[side] = FILTER * change[i]! * VIRTUAL_GAIN[side]! + (1 - FILTER) * clipped[side]!;
        // The decoder filters the sum, so the two halves of the mix add up to the whole within rounding.
        mixError = Math.max(mixError, Math.abs(at(a, 0) + at(b, 0) - at(p, 0) - clipped[side]!));
        slotError = Math.max(slotError, Math.abs(at(a, 1) + at(b, 1) - at(all, 1)));
        carried = Math.max(carried, Math.abs(at(a, 1)));
        left = Math.max(left, Math.abs(at(a, 0)));
      }
    }
    expect(carried).toBeGreaterThan(0.01);
    expect(left).toBeGreaterThan(0.01);
    expect(slotError).toBeLessThan(1e-6);
    expect(mixError).toBeLessThan(16 * LSB);
  }, 120000);
});
