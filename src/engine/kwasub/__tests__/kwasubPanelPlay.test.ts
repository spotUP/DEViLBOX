/** KWASUB-PLAY-SILENT: PLAY on the K-WASUB panel ran the sequencer in the silent screen module only; the sounding
 * engine never heard of it. Here the real screen module's words go into the real worklet processor, no note keyed. */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { createKWasubUi, KWASUB_BUTTONS, KWASUB_CLOSE_WORDS, type KWasubButton, type KWasubUi } from '../kwasubUiWasm';
// @ts-expect-error plain JS worklet module, no types
import { TimedEventQueue } from '../../../../public/shared/timedEventQueue.js';

const root = path.resolve(__dirname, '../../../../public');
const read = (file: string) => fs.readFileSync(path.join(root, file));
const bit = (b: KWasubButton) => 1 << KWASUB_BUTTONS.indexOf(b);
const FRAME = 16;                                // the page's frame, in ms: 6 blocks of 128 at 48 kHz

interface Processor {
  module: { _kwasub_playing(): number; _kwasub_get_param(i: number): number };
  handleMessage(data: Record<string, unknown>): Promise<void>;
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

async function sound(): Promise<{ p: Processor; posted: string[] }> {
  let Made: (new () => Processor) | null = null;
  const posted: string[] = [];
  class Base { port = { postMessage: (m: { type: string }) => { posted.push(m.type); }, onmessage: null }; }
  new Function('AudioWorkletProcessor', 'registerProcessor', 'currentTime', 'sampleRate', 'TimedEventQueue',
    read('kwasub/KWasub.worklet.js').toString().replace(/^import .*$/gm, ''))(
    Base, (_n: string, c: new () => Processor) => { Made = c; }, 0, 48000, TimedEventQueue);
  const p = new (Made as unknown as new () => Processor)();
  await p.handleMessage({
    type: 'init', sampleRate: 48000, wasmBinary: new Uint8Array(read('kwasub/KWasub.wasm')), jsCode: read('kwasub/KWasub.js').toString(),
  });
  return { p, posted };
}

const screen = async (): Promise<KWasubUi> => {
  const ui = await createKWasubUi(read('kwasub-ui/KWasubUI.js').toString(), read('kwasub-ui/KWasubUI.wasm'));
  ui.boot();
  // the start screen takes the first touch, which does nothing else (ksub_ui.c ui_input)
  ui.tick(FRAME); ui.buttons(bit('HOME')); ui.tick(FRAME); ui.buttons(0); ui.tick(FRAME);
  return ui;
};

/** both modules on for `ms`, the screen's words handed over each frame; the sound's peak in each frame */
async function run(ui: KWasubUi, p: Processor, ms: number): Promise<number[]> {
  const peaks: number[] = [];
  const out = [new Float32Array(128), new Float32Array(128)];
  for (let t = 0; t < ms; t += FRAME) {
    ui.tick(FRAME);
    const words = ui.commands();
    if (words.length) await p.handleMessage({ type: 'commands', words });
    let peak = 0;
    for (let b = 0; b < 6; b++) { p.process([], [out]); for (const v of out[0]) peak = Math.max(peak, Math.abs(v)); }
    peaks.push(peak);
  }
  return peaks;
}
const max = (a: number[]) => a.reduce((x, y) => Math.max(x, y), 0);
const press = async (ui: KWasubUi, p: Processor, b: KWasubButton) => {
  ui.buttons(bit(b)); await run(ui, p, 100); ui.buttons(0); await run(ui, p, 100);
};
/** time between the loud onsets, in ms: the hits' grid, so its shortest step follows the tempo */
const onsets = (peaks: number[]) => peaks.flatMap((v, i) => (i && v > 0.1 && v > 2 * peaks[i - 1] ? [i * FRAME] : []));

describe('PLAY on the K-WASUB panel', () => {
  it('rests until PLAY, then the sequencer sounds with no note keyed, and PLAY again ends it', async () => {
    const ui = await screen();
    const { p } = await sound();
    expect(ui.playing()).toBe(false);
    for (let i = 0; i < 60; i++) { ui.tick(FRAME); expect(ui.commands()).toEqual([]); }   // an untouched panel says nothing
    expect(max(await run(ui, p, 500))).toBeLessThan(1e-4);
    await press(ui, p, 'PLAY');
    expect(ui.playing()).toBe(true);
    const music = await run(ui, p, 6000);
    expect(max(music)).toBeGreaterThan(0.02);
    expect(max(music.slice(-125))).toBeGreaterThan(0.02);   // still going in the last two seconds
    await press(ui, p, 'PLAY');
    expect(ui.playing()).toBe(false);
    expect(p.module._kwasub_playing()).toBe(0);
    const tail = await run(ui, p, 12000);
    expect(max(tail.slice(-60))).toBeLessThan(1e-3);
  }, 60000);

  it('the tracker\'s Stop ends it and tells the panel', async () => {
    const ui = await screen();
    const { p, posted } = await sound();
    await press(ui, p, 'PLAY');
    expect(p.module._kwasub_playing()).toBe(1);
    await p.handleMessage({ type: 'allNotesOff' });
    expect(p.module._kwasub_playing()).toBe(0);
    expect(posted).toContain('stopped');
    ui.stop();
    expect(max((await run(ui, p, 12000)).slice(-60))).toBeLessThan(1e-3);
    expect(ui.playing()).toBe(false);
  }, 60000);

  it('keeps the screen\'s tempo while it plays, whatever the song\'s is', async () => {
    const at = async (bpm: number) => {
      const ui = await screen();
      const { p } = await sound();
      await p.handleMessage({ type: 'setBpm', bpm });
      await press(ui, p, 'PLAY');
      await p.handleMessage({ type: 'setBpm', bpm: bpm + 1 });
      return onsets(await run(ui, p, 4000));
    };
    const slow = await at(60);
    expect(slow.length).toBeGreaterThan(3);
    expect(await at(200)).toEqual(slow);
  }, 60000);

  it('the closing panel stops it, and a new panel starts from the same state', async () => {
    const ui = await screen();
    const { p } = await sound();
    const own = Array.from({ length: ui.numParams }, (_, k) => p.module._kwasub_get_param(k));
    await press(ui, p, 'ARP');
    await press(ui, p, 'PLAY');
    await p.handleMessage({ type: 'commands', words: KWASUB_CLOSE_WORDS });
    expect(p.module._kwasub_playing()).toBe(0);
    expect(Array.from({ length: ui.numParams }, (_, k) => p.module._kwasub_get_param(k))).toEqual(own);
    const next = await screen();
    expect(max((await run(next, p, 12000)).slice(-60))).toBeLessThan(1e-3);
    await press(next, p, 'PLAY');
    expect(max(await run(next, p, 3000))).toBeGreaterThan(0.02);
  }, 60000);
});
