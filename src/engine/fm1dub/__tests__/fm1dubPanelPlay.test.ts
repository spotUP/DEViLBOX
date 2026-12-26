/** DUB1-PLAY-SILENT: PLAY on the DUB-1 panel ran the piece in the silent screen module only; the sounding engine
 * never heard of it. Here the real screen module's commands go into the real worklet processor, no note keyed. */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { createFm1DubUi, FM1DUB_BUTTONS, FM1DUB_STOP_WORDS, type Fm1DubUi } from '../fm1dubUiWasm';
// @ts-expect-error plain JS worklet module, no types
import { TimedEventQueue } from '../../../../public/shared/timedEventQueue.js';

const root = path.resolve(__dirname, '../../../../public');
const read = (file: string) => fs.readFileSync(path.join(root, file));
const PLAY = 1 << FM1DUB_BUTTONS.indexOf('PLAY');
const FRAME = 16;                                // the page's frame, in ms: 6 blocks of 128 at 48 kHz

interface Processor {
  port: { postMessage(m: { type: string }): void };
  module: { _fm1dub_playing(): number; _fm1dub_hits(layer: number): number; _fm1dub_get_param(i: number): number };
  handleMessage(data: Record<string, unknown>): Promise<void>;
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

async function sound(): Promise<{ p: Processor; posted: string[] }> {
  let Made: (new () => Processor) | null = null;
  const posted: string[] = [];
  class Base { port = { postMessage: (m: { type: string }) => { posted.push(m.type); }, onmessage: null }; }
  new Function('AudioWorkletProcessor', 'registerProcessor', 'currentTime', 'sampleRate', 'TimedEventQueue',
    read('fm1dub/Fm1Dub.worklet.js').toString().replace(/^import .*$/gm, ''))(
    Base, (_n: string, c: new () => Processor) => { Made = c; }, 0, 48000, TimedEventQueue);
  const p = new (Made as unknown as new () => Processor)();
  await p.handleMessage({
    type: 'init', sampleRate: 48000, wasmBinary: new Uint8Array(read('fm1dub/Fm1Dub.wasm')), jsCode: read('fm1dub/Fm1Dub.js').toString(),
  });
  return { p, posted };
}

const screen = async (): Promise<Fm1DubUi> => {
  const ui = await createFm1DubUi(read('fm1dub-ui/Fm1DubUI.js').toString(), read('fm1dub-ui/Fm1DubUI.wasm'));
  ui.boot();
  return ui;
};

/** both modules on for `ms`, the screen's commands handed over each frame; the sound's peak level */
async function run(ui: Fm1DubUi, p: Processor, ms: number, each?: () => void): Promise<number> {
  let peak = 0;
  const out = [new Float32Array(128), new Float32Array(128)];
  for (let t = 0; t < ms; t += FRAME) {
    ui.tick(FRAME);
    const words = ui.commands();
    if (words.length) await p.handleMessage({ type: 'commands', words });
    for (let b = 0; b < 6; b++) { p.process([], [out]); for (const v of out[0]) peak = Math.max(peak, Math.abs(v)); }
    each?.();
  }
  return peak;
}
const press = async (ui: Fm1DubUi, p: Processor) => {
  ui.buttons(PLAY); await run(ui, p, 100); ui.buttons(0); await run(ui, p, 100);
};

describe('PLAY on the DUB-1 panel', () => {
  it('rests until PLAY, then the music sounds with no note keyed, and PLAY again ends it', async () => {
    const ui = await screen();
    const { p } = await sound();
    expect(ui.playing()).toBe(false);
    expect(await run(ui, p, 1000)).toBeLessThan(1e-4);
    await press(ui, p);
    expect(ui.playing()).toBe(true);
    expect(await run(ui, p, 8000)).toBeGreaterThan(0.02);
    const kicks = p.module._fm1dub_hits(0);
    expect(kicks).toBeGreaterThan(4);
    await press(ui, p);
    expect(ui.playing()).toBe(false);
    expect(p.module._fm1dub_playing()).toBe(0);
    const after = p.module._fm1dub_hits(0);
    await run(ui, p, 4000);
    expect(p.module._fm1dub_hits(0)).toBe(after);
  }, 60000);

  it('the tracker\'s Stop ends the music and tells the panel', async () => {
    const ui = await screen();
    const { p, posted } = await sound();
    await press(ui, p);
    expect(p.module._fm1dub_playing()).toBe(1);
    await p.handleMessage({ type: 'allNotesOff' });
    expect(p.module._fm1dub_playing()).toBe(0);
    expect(posted).toContain('stopped');
    ui.stop();
    await run(ui, p, 400);
    expect(ui.playing()).toBe(false);
    expect(ui.litButtons() & PLAY).toBe(0);
  }, 60000);

  it('the closing panel\'s words stop it, and the instrument\'s own values stay its own', async () => {
    const ui = await screen();
    const { p } = await sound();
    await p.handleMessage({ type: 'setParams', values: [...Array<null>(64).fill(null), 2, 1, 3, 2, 3, 1, 3, 2] });
    const own = Array.from({ length: ui.numParams }, (_, k) => p.module._fm1dub_get_param(k));
    await press(ui, p);
    await p.handleMessage({ type: 'commands', words: FM1DUB_STOP_WORDS });
    await run(ui, p, 100);
    expect(p.module._fm1dub_playing()).toBe(0);
    expect(Array.from({ length: ui.numParams }, (_, k) => p.module._fm1dub_get_param(k))).toEqual(own);
  }, 60000);

  it('a set loaded while it plays is heard: the sound takes the new pieces\' tempo and knobs', async () => {
    const ui = await screen();
    const { p } = await sound();
    await press(ui, p);
    const before = Array.from({ length: ui.numParams }, (_, k) => ui.parGet(k));
    expect(ui.loadSet(new Uint8Array(read('fm1dub-ui/sets/b-channel.dub1')))).toBeGreaterThanOrEqual(0);
    const got = new Map<number, number>();
    const take = p.handleMessage.bind(p);
    p.handleMessage = (d) => {
      if (d.type === 'commands') for (const w of d.words as number[]) if (w >>> 24 === 0) got.set((w >>> 16) & 255, (w << 16) >> 16);
      return take(d);
    };
    expect(await run(ui, p, 4000)).toBeGreaterThan(0.02);
    const moved = before.map((v, k) => [k, v] as const).filter(([k, v]) => ui.parGet(k) !== v).map(([k]) => k);
    expect(moved.length).toBeGreaterThan(10);
    for (const k of moved) expect(got.get(k), `parameter ${k}`).toBe(ui.parGet(k));
    expect(p.module._fm1dub_playing()).toBe(1);
  }, 60000);
});
