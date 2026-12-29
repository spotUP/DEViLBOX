/**
 * The keyboard's Amiga Hybrid node rests when its key has rung out (owner 2026-12-29: 150 % CPU while a song plays).
 *
 * After one key on instrument 1 of awake.hyb the released voice leaves a constant level of -0.0011 beside zero. The node
 * took that for sound (limit 0.001 around zero) and ran the 68k core for ever, beside the song's own node. The real
 * wasm and worklet run here.
 */
import { describe, expect, it, vi } from 'vitest';
import { songBuffer, startWorklet, stereoOutputs } from './workletHarness';

const AWAKE = 'public/data/songs/amiga-hybrid/awake.hyb';
const SECOND = 375; // blocks

describe('the keyboard node of an Amiga Hybrid song', () => {
  it('stops rendering after the released key rang out, holds a held key, and sounds the next key at once', async () => {
    const w = await startWorklet('amiga-hybrid', 'AmigaHybrid');
    await w.send({ type: 'loadModule', moduleData: songBuffer(AWAKE), previewOnly: true });
    const render = vi.spyOn(w.proc.module as { _hy_wasm_render: () => number }, '_hy_wasm_render');
    const out = stereoOutputs(1);
    const run = (blocks: number): number => {
      let peak = 0;
      for (let b = 0; b < blocks; b++) {
        w.proc.process([], out);
        for (const side of out[0]) for (const v of side) peak = Math.max(peak, Math.abs(v));
      }
      return peak;
    };
    run(SECOND / 4);
    expect(render).not.toHaveBeenCalled(); // no key yet: nothing to sound

    await w.send({ type: 'noteOn', instrument: 1, note: 49, velocity: 64 });
    expect(run(SECOND * 3)).toBeGreaterThan(0.01);
    expect(w.proc.playing).toBe(true); // a held key is never put to rest

    await w.send({ type: 'noteOff', instrument: 1 });
    run(SECOND * 5);
    expect(w.proc.playing).toBe(false);
    render.mockClear();
    out[0].forEach((side) => side.fill(0));
    run(SECOND);
    expect(render).not.toHaveBeenCalled();

    await w.send({ type: 'noteOn', instrument: 1, note: 49, velocity: 64 });
    w.proc.process([], out);
    expect(render).toHaveBeenCalledTimes(1); // the first block after the key
    expect(run(SECOND / 4)).toBeGreaterThan(0.01);
  }, 120000);
});
