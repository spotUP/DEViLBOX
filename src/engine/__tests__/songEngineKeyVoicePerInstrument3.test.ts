// @vitest-environment node
/**
 * A key held on one instrument of a song keeps sounding while a key of another instrument is struck and let go (see
 * songEngineKeyVoicePerInstrument.test.ts, Quadra Composer). Voodoo Supreme, Ron Klaren and ProTrekkr also played every key on one voice.
 * The keyboard synth and the engine class run against the engine's real worklet and WASM.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs, type JsTransform } from './workletHarness';

vi.mock('@/utils/audio-context', async (orig) => {
  const node = () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} });
  const context = { createGain: node, destination: {}, sampleRate: 48000 };
  return { ...(await orig<typeof import('@/utils/audio-context')>()), getDevilboxAudioContext: () => context };
});

import * as setup from '@/engine/wasm/afterVoiceSetup';
import { actionamicsTransform } from '@/engine/actionamics/ActionamicsEngine';
import { ProTrekkrEngine } from '@/engine/protrekkr/ProTrekkrEngine';
import { ProTrekkrSynth } from '@/engine/protrekkr/ProTrekkrSynth';
import { RonKlarenEngine } from '@/engine/ronklaren/RonKlarenEngine';
import { VoodooEngine } from '@/engine/voodoo/VoodooEngine';
import { WholeSongKeyboardSynth } from '@/engine/wholeSongKeyboard/WholeSongKeyboardSynth';
import { useFormatStore } from '@/stores/useFormatStore';

interface Keys { down(i: number, note: string): void; up(i: number, note: string): void; allUp(): void }
interface Row { name: string; dir: string; stem: string; engine: object; song: string; transform?: JsTransform; keys: () => Keys }

/** One synth for all instruments of the song. */
const wholeSong = (type: string) => (): Keys => {
  const synth = new WholeSongKeyboardSynth(type);
  return {
    down: (i, note) => { synth.set('instrumentIndex', i); synth.triggerAttack(note, undefined, 1); },
    up: (i, note) => { synth.set('instrumentIndex', i); synth.triggerRelease(note); },
    allUp: () => synth.releaseAll(),
  };
};
/** One synth per instrument, as ToneEngine builds them; `unit303`: instruments 0 and 1 are the 303 units. */
const proTrekkr = (unit303 = false) => (): Keys => {
  const synths = new Map<number, ProTrekkrSynth>();
  const of = (i: number) => synths.get(i) ?? synths.set(i, new ProTrekkrSynth(i + 1, unit303 ? (i as 0 | 1) : undefined)).get(i)!;
  return { down: (i, note) => of(i).triggerAttack(note), up: (i, note) => of(i).triggerRelease(note), allUp: () => of(0).releaseAll() };
};
/** Instruments of primitive.ptk that play on one track: "lead", which holds its sound, and "crash". */
const HELD = 12, SAME_TRACK = 5;
const PTK = { dir: 'protrekkr', stem: 'ProTrekkr', engine: ProTrekkrEngine, transform: actionamicsTransform };

const ROWS: Row[] = [
  { name: 'Voodoo Supreme', dir: 'voodoo', stem: 'Voodoo', keys: wholeSong('VoodooWasmSynth'), engine: VoodooEngine, song: 'voodoo/voo8.vss' },
  { name: 'Ron Klaren', dir: 'ronklaren', stem: 'RonKlaren', keys: wholeSong('RonKlarenWasmSynth'), engine: RonKlarenEngine, song: 'ron-klaren/astra 2.rk' },
  { name: 'ProTrekkr', ...PTK, song: 'protrekkr/primitive.ptk', keys: proTrekkr() },
];

const rms = (samples: Float32Array): number => Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);

/** A fresh player with the row's song, and its keys through the product's classes. */
async function player(row: Row) {
  vi.restoreAllMocks();
  loadSharedWorkletScripts();
  delete (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope;
  // The glue reads the page address, which Node has not.
  const w = await startWorklet(row.dir, row.stem, row.transform ?? ((code) => code.replace('self.location.href', "''")));
  const moduleData = songBuffer(`public/data/songs/${row.song}`);
  await w.send({ type: 'loadModule', moduleData });
  useFormatStore.setState({ protrekkrFileData: row.engine === ProTrekkrEngine ? moduleData : null });
  expect(w.posted.map((m) => m.type)).toContain('moduleLoaded');
  const sent: Promise<void>[] = [];
  vi.spyOn((row.engine as { prototype: object }).prototype as { initialize(): Promise<void> }, 'initialize').mockResolvedValue(undefined);
  const engine = Object.assign(new (row.engine as unknown as new () => object)(), {
    ensureModule: async () => {}, _resolveInit: null,
    workletNode: { port: { postMessage: (m: unknown) => { sent.push(w.send(m)); } }, connect() {}, disconnect() {} },
  });
  vi.spyOn(row.engine as unknown as { getInstance(): unknown }, 'getInstance').mockReturnValue(engine);
  const keys = row.keys();
  const settled = async (act: () => void) => {
    act();
    await new Promise((r) => setTimeout(r, 0));
    await Promise.all(sent);
  };
  const render = (blocks: number): Float32Array => {
    const all = new Float32Array(blocks * 256);
    for (let b = 0; b < blocks; b++) {
      const out = stereoOutputs(1);
      w.proc.process([], out);
      out[0].forEach((side, n) => all.set(side, b * 256 + n * 128));
    }
    return all;
  };
  const level = (blocks: number): number => rms(render(blocks));
  return {
    down: (i: number, note = 'C4') => settled(() => keys.down(i, note)),
    up: (i: number, note = 'C4') => settled(() => keys.up(i, note)),
    allUp: () => settled(() => keys.allUp()),
    level, render,
    /** The level once a tail has died away. */
    rest: () => { level(1500); return level(200); },
  };
}

describe.each(ROWS)('$name: every keyed instrument has its own voice', { timeout: 120000 }, (row) => {
  afterEach(() => { vi.restoreAllMocks(); });

  /** The first two instruments that still sound after two seconds. */
  async function sustaining(): Promise<[number, number]> {
    const found: number[] = [];
    for (let i = 0; i < 14 && found.length < 2; i++) {
      const p = await player(row);
      await p.down(i);
      p.level(900);
      if (p.level(400) > 0.003) found.push(i);
    }
    expect(found.length, 'instruments that hold their sound').toBe(2);
    return found as [number, number];
  }

  it('a held key sounds on after a key of another instrument, and release ends what it names', async () => {
    const [a, b] = await sustaining();
    let p = await player(row);
    await p.down(a);
    p.level(900);
    const alone = p.level(400);

    p = await player(row);
    await p.down(a);
    p.level(200);
    await p.down(b, 'E4');
    p.level(100);
    await p.up(b, 'E4');
    p.level(600);
    const after = p.level(400);
    console.log(`[MEASURED] ${row.name}: instrument ${a} alone ${alone.toFixed(5)}, after instrument ${b} ${after.toFixed(5)}`);
    expect(after / alone).toBeGreaterThan(0.9);
    expect(after / alone).toBeLessThan(1.1);
    await p.up(a);
    expect(p.rest()).toBeLessThan(alone * 0.02);

    // Two keys end one by one, the first struck first.
    p = await player(row);
    await p.down(a);
    await p.down(b, 'E4');
    await p.up(a);
    p.level(900);
    expect(p.level(400)).toBeGreaterThan(0.002);
    await p.up(b, 'E4');
    expect(p.rest()).toBeLessThan(alone * 0.02);

    // A new key of the same instrument takes over its voice: one release ends it.
    p = await player(row);
    await p.down(a);
    await p.down(a, 'E4');
    await p.up(a, 'E4');
    expect(p.rest()).toBeLessThan(alone * 0.02);

    // More keys than the player has voices, then release all.
    p = await player(row);
    for (const i of [a, b, a + 1, b + 1, a + 2, b + 2]) await p.down(i);
    expect(p.level(50)).toBeGreaterThan(0.002);
    await p.allUp();
    expect(p.rest()).toBeLessThan(alone * 0.02);
  });
});

describe('ProTrekkr keys', { timeout: 120000 }, () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('fast taps, more than the track has voices, never take the voice of a held key', async () => {
    const row = ROWS.find((r) => r.name === 'ProTrekkr')!;
    let p = await player(row);
    await p.down(HELD);
    p.level(900);
    const alone = p.level(400);
    p = await player(row);
    await p.down(HELD);
    for (let n = 0; n < 12; n++) { await p.down(SAME_TRACK, 'E4'); p.level(4); await p.up(SAME_TRACK, 'E4'); }
    p.level(850);
    const after = p.level(400);
    console.log(`[MEASURED] ProTrekkr taps: alone ${alone.toFixed(5)}, after ${after.toFixed(5)}`);
    expect(after / alone).toBeGreaterThan(0.9);
    await p.up(HELD);
    expect(p.rest()).toBeLessThan(alone * 0.02);
  });

  it('a key held on one 303 unit sounds on after a key of the other', async () => {
    const row: Row = { name: 'ProTrekkr 303', ...PTK, song: 'protrekkr-2/unit5 (303s units test).ptk', keys: proTrekkr(true) };
    /** The sound from two to four seconds on, with these units keyed; unit 1 is only tapped. */
    const sound = async (...units: number[]) => {
      const p = await player(row);
      // Load first, so that the replayer's clock runs alike in every take.
      ProTrekkrEngine.getInstance().previewLoad(useFormatStore.getState().protrekkrFileData!);
      await p.up(0);
      if (units.includes(0)) await p.down(0);
      p.level(100);
      if (units.includes(1)) { await p.down(1, 'E4'); p.level(100); await p.up(1, 'E4'); } else p.level(100);
      p.level(550);
      return p.render(750);
    };
    const idle = await sound(), held = await sound(0), tapped = await sound(1), both = await sound(0, 1);
    // The units add up over the player's faint idle signal, which every take holds once.
    const lost = rms(both.map((v, n) => v - tapped[n] - held[n] + idle[n]));
    console.log(`[MEASURED] ProTrekkr 303: held unit ${rms(held).toFixed(5)}, changed by the other's key ${lost.toFixed(5)}`);
    expect(rms(held)).toBeGreaterThan(0.0005);
    expect(lost / rms(held)).toBeLessThan(0.01);
  });
});

describe('keys struck before the song has loaded', () => {
  it('each sounds and ends in order, and a release never ends a newer key of its instrument', async () => {
    const keys = new setup.InstrumentKeys('test');
    const log: string[] = [];
    let loaded = (): void => {};
    const ready = new Promise<void>((r) => { loaded = r; });
    const down = (i: number, name: string) => keys.down(i, ready, () => log.push(`on ${name}`));
    const up = (i?: number) => keys.up(i, (n) => log.push(`off ${n}`));
    down(1, 'one'); up(1);            // a quick tap
    down(2, 'two');                   // held
    down(3, 'old'); up(3); down(3, 'new'); // struck again at once
    loaded();
    await new Promise((r) => setTimeout(r, 0));
    expect([...log].sort()).toEqual(['off 1', 'on new', 'on one', 'on two']);
    expect(log.indexOf('off 1')).toBeGreaterThan(log.indexOf('on one'));
    up();
    expect(log.slice(4)).toEqual(['off 2', 'off 3']);
  });
});
