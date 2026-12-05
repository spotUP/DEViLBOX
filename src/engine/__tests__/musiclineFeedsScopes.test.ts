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

  it('posts all 8 channels in 8-channel play mode', async () => {
    loadSharedWorkletScripts();
    const { proc, send, posted } = await startWorklet('musicline', 'MusicLine', defaultWASMTransform);
    // shortcut: no real 8-channel-mode song with notes on disk. "harmonic disorder" has 8
    // channels but 5-8 hold only an end word (0x0060), so they are silent. The fixture sets
    // the tune PlayMode byte to 1 and gives channels 5-8 copies of the 1-4 position lists.
    const src = new Uint8Array(songBuffer('public/data/songs/musicline-editor/harmonic disorder.ml'));
    const tune = new TextDecoder('latin1').decode(src).indexOf('TUNE');
    const data = tune + 8; // chunk id + size
    expect(src[data + 39], 'tune channel count').toBe(8);
    const view = new DataView(src.buffer, src.byteOffset);
    const lens = Array.from({ length: 8 }, (_, i) => view.getUint32(data + 40 + i * 4));
    expect(lens.slice(4), 'channels 5-8 are an end word only').toEqual([2, 2, 2, 2]);
    const lists = data + 40 + 32;
    const head = lens.slice(0, 4).reduce((a, b) => a + b, 0);
    const out = new Uint8Array(src.length + head - 8);
    out.set(src.subarray(0, lists));
    out.set(src.subarray(lists, lists + head), lists);
    out.set(src.subarray(lists, lists + head), lists + head);
    out.set(src.subarray(lists + head + 8), lists + 2 * head);
    const outView = new DataView(out.buffer);
    for (let i = 0; i < 4; i++) outView.setUint32(data + 56 + i * 4, lens[i]);
    outView.setUint32(tune + 4, view.getUint32(tune + 4) + head - 8); // TUNE chunk size
    out[data + 38] = 1; // tune_PlayMode
    await send({ type: 'load', buffer: out.buffer });
    await send({ type: 'play' });
    for (let b = 0; b < (44100 * 4) / 128; b++) proc.process([], stereoOutputs(1));

    const osc = posted.filter((m) => m.type === 'oscData');
    expect(osc.length).toBeGreaterThan(20);
    const chans = osc[osc.length - 1].channels!;
    expect(chans.length).toBe(8);
    const peaks = chans.map((_, c) => Math.max(...osc.map((m) => Math.max(...m.channels![c].map(Math.abs)))));
    expect(peaks.filter((p) => p > 0).length, JSON.stringify(peaks)).toBeGreaterThanOrEqual(2);
    expect(peaks.slice(4).some((p) => p > 0), `channels 5-8 carry data: ${JSON.stringify(peaks)}`).toBe(true);
  }, 60_000);
});
