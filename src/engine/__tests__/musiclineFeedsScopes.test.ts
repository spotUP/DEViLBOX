/**
 * MusicLine: each channel's own output reaches the oscilloscopes (owner 2026-12-04:
 * "i see no oscilloscopes"). The worklet rendered one stereo mix and posted no
 * oscData; the WASM now keeps each 4-channel-mode voice's mix buffer per frame.
 */
import { describe, it, expect } from 'vitest';
import { defaultWASMTransform } from '../wasm/WASMSingletonBase';
import { startWorklet, songBuffer, stereoOutputs, loadSharedWorkletScripts } from './workletHarness';

describe('a MusicLine song', () => {
  it('posts each channel to the scopes, a channel at a time', async () => {
    loadSharedWorkletScripts(); // the page loads channel-stream.js beside every engine worklet
    const { proc, send, posted } = await startWorklet('musicline', 'MusicLine', defaultWASMTransform);
    await send({ type: 'load', buffer: songBuffer('public/data/songs/musicline-editor/harmonic disorder.ml') });
    await send({ type: 'play' });
    for (let b = 0; b < (44100 * 4) / 128; b++) proc.process([], stereoOutputs(1));

    const osc = posted.filter((m) => m.type === 'oscData');
    expect(osc.length).toBeGreaterThan(20);
    const chans = osc[osc.length - 1].channels!;
    expect(chans.length).toBe(4); // 4-channel play mode caps the voices at 4
    const peaks = chans.map((_, c) => Math.max(...osc.map((m) => Math.max(...m.channels![c].map(Math.abs)))));
    expect(peaks.filter((p) => p > 0).length, JSON.stringify(peaks)).toBeGreaterThanOrEqual(2);
    expect(new Set(osc.map((m) => m.channels![0].join())).size, 'channel data moves').toBeGreaterThan(1);
    expect(chans[0].join(), 'channels are not copies').not.toBe(chans[1].join());
  }, 60_000);
});
