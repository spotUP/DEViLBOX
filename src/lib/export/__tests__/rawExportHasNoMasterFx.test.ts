/**
 * Owner, 2026-12-27: "i exported it with raw module ticked but master fx was included" (anthrox_intro.dm2).
 *
 * The song plays on an own engine and has no UADE module file, so the raw option fell through to the live capture
 * behind the Master FX. The engine's own output and the export tap carry different signals here; the file must hold
 * the engine's, with the mixer at unity while it records, and a song with no such engine must be refused.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rate: 2000, volumeWhileRecording: -1, held: [] as boolean[] }));

type Processor = { onaudioprocess: ((e: unknown) => void) | null; connect(): void; disconnect(): void };
/** A node that plays a constant level into whatever records it. */
const source = vi.hoisted(() => (level: number, onRecord: () => void = () => {}) => ({
  connect: (proc: Processor) => {
    onRecord();
    for (let at = 0; at < 120 * h.rate; at += 4096) {
      const data = new Float32Array(4096).fill(level);
      proc.onaudioprocess?.({ inputBuffer: { numberOfChannels: 2, getChannelData: () => data } });
    }
  },
  disconnect: () => {},
}));

vi.mock('tone', async (orig) => {
  const ctx = {
    sampleRate: h.rate, destination: {},
    createGain: () => ({ gain: { value: 0 }, connect() {} }),
    createBuffer: (ch: number, length: number, sampleRate: number) => {
      const data = Array.from({ length: ch }, () => new Float32Array(length));
      return { numberOfChannels: ch, length, sampleRate, getChannelData: (c: number) => data[c] };
    },
    createScriptProcessor: () => ({ onaudioprocess: null, connect() {}, disconnect() {} }),
  };
  return { ...(await orig<object>()), start: async () => {}, getContext: () => ({ rawContext: ctx }) };
});
vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ exportTap: 'tap' } as Record<string, unknown>, {
    get: (_t, k) => (k === 'exportTap' ? 'tap' : k === 'exportTapFeed' ? null : k === 'then' ? undefined : () => undefined),
  }),
}));
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<object>()), getNativeAudioNode: (n: unknown) => (n === 'tap' ? source(0.25) : null),
}));
vi.mock('@/engine/deltamusic2/DeltaMusic2Engine', async () => {
  const { useMixerStore } = await import('@/stores/useMixerStore');
  const engine = {
    ready: async () => {},
    output: source(0.5, () => { h.volumeWhileRecording = useMixerStore.getState().channels[0].volume; }),
  };
  const cls = { getInstance: () => engine, hasInstance: () => true };
  return { DeltaMusic2Engine: cls };
});

import { exportAudio, rawRenderMethod } from '../audioExportService';
import * as routed from '@/engine/tone/ChannelRoutedEffects';
import { useFormatStore } from '@/stores/useFormatStore';
import { useMixerStore } from '@/stores/useMixerStore';
import { useTransportStore } from '@/stores/useTransportStore';

const firstSample = async (blob: Blob): Promise<number> =>
  new DataView(await blob.arrayBuffer()).getInt16(44 + 4 * 1000, true) / 0x7fff;

describe('raw module render of a song on an own engine', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useTransportStore.setState({ play: async () => {}, stop: () => {} } as never);
    useFormatStore.setState({ deltaMusic2FileData: null, originalModuleData: null } as never);
  });

  it('holds the sound of the engine, not the sound behind the Master FX', async () => {
    vi.spyOn(routed, 'holdChannelIsolation');
    useFormatStore.setState({ deltaMusic2FileData: new ArrayBuffer(16) } as never);
    useMixerStore.getState().setChannelVolume(0, 0.3);
    await vi.waitFor(() => expect(useMixerStore.getState().channels[0].volume).toBe(0.3));

    const raw = await exportAudio({ raw: true, durationSec: 2 });
    expect(await firstSample(raw.blob!)).toBeCloseTo(0.5, 2);
    expect(raw.method).toBe('engine-raw');
    await vi.waitFor(() => expect(useMixerStore.getState().channels[0].volume, 'mixer put back').toBe(0.3));

    const normal = await exportAudio({ durationSec: 2 });
    expect(await firstSample(normal.blob!), 'the normal export is still the mix').toBeCloseTo(0.25, 2);
    expect(normal.method).toBe('live-capture');
  }, 60_000);

  it('is refused for a song without a module engine instead of recording the mix', async () => {
    expect(await rawRenderMethod()).toBeNull();
    await expect(exportAudio({ raw: true, durationSec: 2 })).rejects.toThrow(/no raw module sound/);
  }, 60_000);
});
