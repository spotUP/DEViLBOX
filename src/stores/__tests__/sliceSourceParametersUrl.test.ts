/**
 * Symptom (owner, 2026-12-05): moving a Chop strip control (Stretch, Note Cut Gate, Roll Pitch Sweep,
 * Panning ...) showed "The source instrument has no sample to slice". A live chop change that adds a
 * reversed or sliding hit makes its slice instrument through createSlicedInstruments, which only
 * looked at sample.url / sample.audioBuffer. A break whose audio is in the legacy parameters.sampleUrl
 * (preset / Player samples; the Sample Editor writes its slices onto a sample record with url '') plays,
 * shows and slices everywhere else, so the store refused a source the rest of the app treats as a sample.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useInstrumentStore } from '@/stores';
import { notify } from '@/stores/useNotificationStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { BeatSlice } from '@typedefs/beatSlicer';

const RATE = 44100;
const LENGTH = 4096;
const data = Float32Array.from({ length: LENGTH }, (_, i) => Math.sin(i * 0.05) * 0.8);
const buffer = {
  numberOfChannels: 1, sampleRate: RATE, length: LENGTH, duration: LENGTH / RATE, getChannelData: () => data,
} as unknown as AudioBuffer;

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ decodeAudioData: async () => buffer, invalidateInstrument: () => undefined }),
}));

const URL_IN_PARAMETERS = 'data:audio/wav;base64,UklGRgAAAABXQVZF';
const slices: BeatSlice[] = [0, 1].map((i) => ({
  id: `s${i}`, label: `Slice ${i + 1}`, confidence: 1,
  startFrame: i * 2048, endFrame: (i + 1) * 2048, startTime: (i * 2048) / RATE, endTime: ((i + 1) * 2048) / RATE,
}));

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('slice source audio in parameters.sampleUrl', () => {
  it('createSlicedInstruments reads the break from parameters.sampleUrl instead of refusing it', async () => {
    const source = {
      id: 1, name: 'Break', type: 'sample', synthType: 'Sampler', effects: [], volume: 0, pan: 0,
      parameters: { sampleUrl: URL_IN_PARAMETERS },
      sample: { url: '', baseNote: 'C4', detune: 0, loop: false, loopStart: 0, loopEnd: 0, reverse: false, playbackRate: 1, slices },
    } as unknown as InstrumentConfig;
    useInstrumentStore.setState({ instruments: [source] });
    const fetchMock = vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(LENGTH * 2) }));
    vi.stubGlobal('fetch', fetchMock);
    const error = vi.spyOn(notify, 'error');

    const made = await useInstrumentStore.getState().createSlicedInstruments(1, slices, 'Reverse', true);

    expect(error).not.toHaveBeenCalledWith('The source instrument has no sample to slice');
    expect(fetchMock).toHaveBeenCalledWith(URL_IN_PARAMETERS);
    expect(made).toHaveLength(slices.length);
  });
});
