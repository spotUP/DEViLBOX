/**
 * Owner 2026-12-27: a MOD just loaded, never played, had its mixer inserts, sends and output locked, because no
 * engine was registered yet. The answer now comes from the engine Play will start the song on. And what the mixer
 * holds before Play reaches that engine before its first sample.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FILE_DATA_FIELDS } from '@engine/formatFileDataFields';
import { getChannelIsolationSnapshot, refreshChannelIsolation, settleChannelIsolationBeforeRender } from '@engine/tone/ChannelRoutedEffects';
import { LibopenmptEngine } from '@engine/libopenmpt/LibopenmptEngine';
import { useFormatStore } from '@stores/useFormatStore';
import { useMixerStore } from '@stores/useMixerStore';
import { loadedSongEngine } from '../loadedSongEngine';

const load = (song: Record<string, unknown>) => useFormatStore.setState(
  { ...Object.fromEntries(FILE_DATA_FIELDS.map((f) => [f, null])), editorMode: 'classic', ...song } as never);
const bytes = () => new ArrayBuffer(8);
const usable = async () => {
  await refreshChannelIsolation();
  const s = getChannelIsolationSnapshot();
  return s.engine !== null || s.switches === true;
};

beforeEach(() => { load({}); useMixerStore.getState().loadMixerState({ channels: [] }); });
afterEach(() => vi.restoreAllMocks());

describe('the mixer before the first Play', () => {
  it('is open for a MOD, fader included', async () => {
    load({ libopenmptFileData: bytes() });
    expect(await usable()).toBe(true);
    expect(await loadedSongEngine()).toEqual({ isolates: true, fader: true });
  });

  it('stays locked for a song whose engine gives out only the mix', async () => {
    load({ adplugFileData: bytes() });
    expect(await usable()).toBe(false);
  });

  it('says so when channels can leave the mix but the engine has no channel volume', async () => {
    load({ oktalyzerFileData: bytes() });
    expect(await loadedSongEngine()).toEqual({ isolates: true, fader: false });
  });

  it('hands fader and mute to the engine before the first sample', async () => {
    const gains: number[] = [];
    const engine = { setMuteMask: vi.fn(), setChannelGain: (ch: number, gain: number) => { gains[ch] = gain; } };
    vi.spyOn(LibopenmptEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(LibopenmptEngine, 'getInstance').mockReturnValue(engine as unknown as LibopenmptEngine);
    load({ libopenmptFileData: bytes() });
    useMixerStore.getState().setChannelVolume(1, 0.25);
    useMixerStore.getState().setChannelMute(2, true);
    await vi.waitFor(() => expect(useMixerStore.getState().channels[1].volume).toBe(0.25));
    gains.length = 0;
    await settleChannelIsolationBeforeRender();
    expect(gains.slice(0, 4)).toEqual([1, 0.25, 0, 1]);
  });

  it('sends a moved fader at once, with the value it was moved to', async () => {
    const sent: [number, number][] = [];
    const engine = { setMuteMask: vi.fn(), setChannelGain: (ch: number, gain: number) => { sent.push([ch, gain]); } };
    vi.spyOn(LibopenmptEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(LibopenmptEngine, 'getInstance').mockReturnValue(engine as unknown as LibopenmptEngine);
    load({ libopenmptFileData: bytes() });
    await settleChannelIsolationBeforeRender(); // the engine list is loaded
    sent.length = 0;
    useMixerStore.getState().setChannelVolume(3, 0.5);
    expect(sent).toEqual([[3, 0.5]]);
  });
});
