/**
 * TFMX (Hippel), Sonix and Cinter4 mix their voices in C, so they had dub sends only: a master
 * effect aimed at one channel could not take it out of the main mix (ISO-4, 2026-12-10). Each C
 * mixer now takes an isolate mask (the voices the worklet's isolation slots hold): those voices
 * leave the C mix and keep their scope capture, which feeds the slot. Real worklet + real WASM.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readdirSync } from 'node:fs';
import { startWorklet, loadSharedWorkletScripts, songBuffer, stereoOutputs, ROOT } from './workletHarness';

beforeAll(loadSharedWorkletScripts);

type Proc = { process: (i: unknown[], o: Float32Array[][]) => boolean };
type Send = (m: Record<string, unknown>) => Promise<unknown>;

/** Render `blocks` blocks; energy of main, of slot 0, and the worst |main L+R - sum of the other channels' dub sends|. */
function run(proc: Proc, blocks: number, voices: number, iso: number) {
  let main = 0, slot = 0, worst = 0;
  const sends = new Array(voices).fill(0);
  for (let q = 0; q < blocks; q++) {
    const out = stereoOutputs(37);
    proc.process([], out);
    for (let i = 0; i < 128; i++) {
      main += out[0][0][i] ** 2 + out[0][1][i] ** 2;
      slot += out[1][0][i] ** 2 + out[1][1][i] ** 2;
      let others = 0;
      for (let ch = 0; ch < voices; ch++) {
        const v = out[5 + ch][0][i];
        sends[ch] += v * v;
        if (ch !== iso) others += v;
      }
      worst = Math.max(worst, Math.abs(out[0][0][i] + out[0][1][i] - others));
    }
  }
  return { main, slot, worst, sends };
}

async function enableDub(send: Send, voices: number) {
  for (let ch = 0; ch < voices; ch++) await send({ type: 'dubChannelEnable', cmd: 'dubChannelEnable', val: { channel: ch }, channel: ch });
}

describe('C-mixed Amiga engines: an isolated channel leaves the main mix', { timeout: 120000 }, () => {
  it.each([
    ['sonix', async () => {
      const dir = 'public/data/songs/sonix/tiny/Where in Europe is Carmen Sandiego';
      const sidecarFiles = readdirSync(`${ROOT}/${dir}/Instruments`)
        .map((f) => ({ path: `sonix/Instruments/${f}`, data: songBuffer(`${dir}/Instruments/${f}`) }));
      const w = await startWorklet('sonix', 'Sonix');
      await w.send({ type: 'loadModule', moduleData: songBuffer(`${dir}/tiny.ingame 17`), sidecarFiles, songPath: 'sonix/song' });
      return w;
    }, -1],
    ['cinter4', async () => {
      const w = await startWorklet('cinter4', 'Cinter4');
      await w.send({ type: 'loadModule', moduleData: songBuffer('public/back_in_space.cinter4') });
      return w;
    }, 2], // channel 3, the loudest in the first 200 blocks, rests through the next 300

  ] as const)('%s: slot holds the channel, main L+R = the other channels exactly', async (_name, start, fixed) => {
    const { proc, send } = await start();
    await enableDub(send as Send, 4);
    const pre = run(proc as Proc, 200, 4, -1);
    const iso = fixed >= 0 ? fixed : pre.sends.indexOf(Math.max(...pre.sends));
    expect(pre.sends[iso]).toBeGreaterThan(0);

    await send({ type: 'addIsolation', slotIndex: 0, channelMask: 1 << iso });
    const r = run(proc as Proc, 300, 4, iso);
    expect(r.sends[iso]).toBeGreaterThan(0);        // the channel plays through the window
    expect(r.slot).toBeGreaterThan(0);              // the channel is heard on its isolation output
    expect(r.worst).toBeLessThan(4 / 32767);        // main = every other channel, the isolated one gone
  });

  it('tfmx (Hippel): every voice isolated leaves the main mix silent; one isolated keeps the rest', async () => {
    const { parseHippelCoSoFile } = await import('@lib/import/formats/HippelCoSoParser');
    const song = await parseHippelCoSoFile(songBuffer('public/data/songs/hippel-coso/prehistoric_tale.hipc'), 'prehistoric_tale.hipc');
    const { proc, send } = await startWorklet('tfmx', 'TFMX');
    await send({ type: 'loadModule', mdatBuffer: (song.hippelFileData as ArrayBuffer).slice(0), smplBuffer: null });
    await send({ type: 'modulePlay' });
    const voices = (proc as unknown as { _moduleVoices: number })._moduleVoices;
    const before = run(proc as Proc, 300, 0, -1);
    expect(before.main).toBeGreaterThan(0);

    await send({ type: 'addIsolation', slotIndex: 0, channelMask: 1 });
    const one = run(proc as Proc, 300, 0, -1);
    expect(one.slot).toBeGreaterThan(0);
    expect(one.main).toBeGreaterThan(before.main * 0.05);   // the other voices still play

    let all = 0;
    for (let v = 0; v < voices; v++) all |= 1 << v;
    await send({ type: 'addIsolation', slotIndex: 0, channelMask: all });
    run(proc as Proc, 50, 0, -1);                              // let the LED filter state decay
    const none = run(proc as Proc, 300, 0, -1);
    expect(none.slot).toBeGreaterThan(0);
    expect(none.main).toBeLessThan(before.main * 1e-6);
  });
});
