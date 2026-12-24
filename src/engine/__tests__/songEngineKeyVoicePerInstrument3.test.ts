// @vitest-environment node
/**
 * A key held on one instrument of a song keeps sounding while a key of another instrument is struck and let go (see
 * songEngineKeyVoicePerInstrument.test.ts, Quadra Composer). Voodoo Supreme and Ron Klaren also played every key on one voice.
 * The keyboard synth and the engine class run against the engine's real worklet and WASM.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs } from './workletHarness';

vi.mock('@/utils/audio-context', async (orig) => {
  const node = () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} });
  const context = { createGain: node, destination: {}, sampleRate: 48000 };
  return { ...(await orig<typeof import('@/utils/audio-context')>()), getDevilboxAudioContext: () => context };
});

import * as setup from '@/engine/wasm/afterVoiceSetup';
import { RonKlarenEngine } from '@/engine/ronklaren/RonKlarenEngine';
import { VoodooEngine } from '@/engine/voodoo/VoodooEngine';
import { WholeSongKeyboardSynth } from '@/engine/wholeSongKeyboard/WholeSongKeyboardSynth';

const ROWS = [
  { name: 'Voodoo Supreme', dir: 'voodoo', stem: 'Voodoo', type: 'VoodooWasmSynth', engine: VoodooEngine, song: 'voodoo/voo8.vss' },
  { name: 'Ron Klaren', dir: 'ronklaren', stem: 'RonKlaren', type: 'RonKlarenWasmSynth', engine: RonKlarenEngine, song: 'ron-klaren/astra 2.rk' },
];

/** A fresh player with the row's song, and its keys through the product's classes. */
async function player(row: (typeof ROWS)[number]) {
  vi.restoreAllMocks();
  loadSharedWorkletScripts();
  delete (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope;
  // The glue reads the page address, which Node has not.
  const w = await startWorklet(row.dir, row.stem, (code) => code.replace('self.location.href', "''"));
  await w.send({ type: 'loadModule', moduleData: songBuffer(`public/data/songs/${row.song}`) });
  expect(w.posted.map((m) => m.type)).toContain('moduleLoaded');
  const sent: Promise<void>[] = [];
  vi.spyOn(row.engine.prototype as unknown as { initialize(): Promise<void> }, 'initialize').mockResolvedValue(undefined);
  const engine = Object.assign(new (row.engine as unknown as new () => object)(), {
    ensureModule: async () => {},
    workletNode: { port: { postMessage: (m: unknown) => { sent.push(w.send(m)); } }, connect() {}, disconnect() {} },
  });
  vi.spyOn(row.engine as unknown as { getInstance(): unknown }, 'getInstance').mockReturnValue(engine);
  const synth = new WholeSongKeyboardSynth(row.type);
  const settled = async (act: () => void) => {
    act();
    await new Promise((r) => setTimeout(r, 0));
    await Promise.all(sent);
  };
  const level = (blocks: number): number => {
    let sum = 0;
    for (let b = 0; b < blocks; b++) {
      const out = stereoOutputs(1);
      w.proc.process([], out);
      for (const side of out[0]) for (const v of side) sum += v * v;
    }
    return Math.sqrt(sum / (blocks * 256));
  };
  return {
    down: (i: number, note = 'C4') => settled(() => { synth.set('instrumentIndex', i); synth.triggerAttack(note, undefined, 1); }),
    up: (i: number, note = 'C4') => settled(() => { synth.set('instrumentIndex', i); synth.triggerRelease(note); }),
    allUp: () => settled(() => synth.releaseAll()),
    level,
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
