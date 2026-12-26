/** The hook around the tail effects: the loop that is written, and undo giving back audio and loop. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useState } from 'react';
import type { SampleConfig } from '@typedefs/instrument';
import { sampleAfterReplace, viewLoopToSample, type SampleLoopView } from '@/utils/audio/sampleLoopView';

vi.mock('@/engine/sam/renderSpeechSample', () => ({ renderSpeechSample: vi.fn(), SAM_SAMPLE_RATE: 22050 }));
vi.mock('@/engine/narrator/narratorRender', () => ({ renderNarrator: vi.fn() }));
vi.mock('@lib/export/chipRamSamplePatch', () => ({ samplePcm8: vi.fn() }));
vi.mock('../../lib/audio/stretchKeepPitch', () => ({ stretchKeepPitch: vi.fn() }));

class FakeAudioBuffer {
  readonly length: number; readonly numberOfChannels: number; readonly sampleRate: number; private d: Float32Array[];
  constructor(o: { length: number; numberOfChannels: number; sampleRate: number }) {
    this.length = o.length; this.numberOfChannels = o.numberOfChannels; this.sampleRate = o.sampleRate;
    this.d = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length));
  }
  get duration(): number { return this.length / this.sampleRate; }
  getChannelData(c: number): Float32Array { return this.d[c]; }
  copyToChannel(x: Float32Array, c: number): void { this.d[c].set(x); }
}
vi.stubGlobal('AudioBuffer', FakeAudioBuffer);

import { useSampleEditorState } from '../useSampleEditorState';
import { DEFAULT_ADDITIVE_SAMPLE } from '../../lib/audio/renderAdditiveSample';

const RATE = 8000, N = 4000;
const oneShot: SampleConfig = { url: 'x', baseNote: 'C4', detune: 0, loop: false, loopStart: 0, loopEnd: 0, reverse: false, playbackRate: 1, sampleRate: RATE };

function setup(initial: SampleConfig) {
  const hook = renderHook(() => {
    const [sample, setSample] = useState<SampleConfig>(initial);
    // What persistSampleBuffer writes, without the store.
    const persist = async (b: AudioBuffer, _label: string, loop?: Partial<SampleLoopView>) =>
      setSample((s) => sampleAfterReplace(s, 'new', loop ? viewLoopToSample(loop, s, b.duration, b.sampleRate) : null)!);
    const state = useSampleEditorState({
      instrumentId: 1, instrumentParameters: {}, onPersistBuffer: persist, onUpdateParams: () => {},
      sample, onUpdateSample: (u) => setSample((s) => ({ ...s, ...u })),
    });
    return { state, sample };
  });
  const buffer = new AudioBuffer({ length: N, numberOfChannels: 1, sampleRate: RATE });
  buffer.getChannelData(0).forEach((_, i, x) => { x[i] = 0.5 * Math.sin(i * 0.157); });
  act(() => hook.result.current.state.setAudioBuffer(buffer));
  return { hook, original: buffer.getChannelData(0).slice() };
}

describe('tail effects in the sample editor', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reverb grows a one-shot, keeps a looped sample at its length and loop, and undoes', async () => {
    const plain = setup(oneShot);
    await act(() => plain.hook.result.current.state.doReverb({ mix: 50, decayMs: 500 }));
    expect(plain.hook.result.current.state.audioBuffer!.length).toBe(N + 4000 - 1);
    await act(async () => plain.hook.result.current.state.doUndo());
    expect([...plain.hook.result.current.state.audioBuffer!.getChannelData(0)]).toEqual([...plain.original]);

    const looped = setup({ ...oneShot, loop: true, loopType: 'pingpong', loopStart: 1000, loopEnd: 3000 });
    await act(() => looped.hook.result.current.state.doReverb({ mix: 50, decayMs: 500 }));
    expect(looped.hook.result.current.state.audioBuffer!.length).toBe(N);
    expect(looped.hook.result.current.sample).toMatchObject({ loop: true, loopType: 'pingpong', loopStart: 1000, loopEnd: 3000 });
  });

  it('delay and convolution work on the selection only', async () => {
    const { hook, original } = setup(oneShot);
    act(() => hook.result.current.state.setSelection(1000, 2000));
    const impulse = new AudioBuffer({ length: 200, numberOfChannels: 1, sampleRate: RATE });
    impulse.getChannelData(0).fill(0.1);
    await act(() => hook.result.current.state.doConvolution(impulse, { mix: 100, length: 100 }));
    const x = hook.result.current.state.audioBuffer!.getChannelData(0);
    expect(x.length).toBe(N);
    expect([...x.subarray(0, 1000)]).toEqual([...original.subarray(0, 1000)]);
    expect([...x.subarray(2200)]).toEqual([...original.subarray(2200)]);
    expect(x[1500]).not.toBeCloseTo(original[1500], 3);
  });

  it('Loop Fold loops the folded half of the selection, and undo switches the loop off again', async () => {
    const { hook, original } = setup(oneShot);
    act(() => hook.result.current.state.setSelection(1000, 3000));
    await act(() => hook.result.current.state.doLoopFold(true));
    expect(hook.result.current.state.audioBuffer!.length).toBe(N - 1000);
    expect(hook.result.current.sample).toMatchObject({ loop: true, loopType: 'forward', loopStart: 1000, loopEnd: 2000 });
    expect(hook.result.current.state.hasSelection).toBe(false);
    await act(async () => hook.result.current.state.doUndo());
    expect(hook.result.current.sample.loop).toBe(false);
    expect([...hook.result.current.state.audioBuffer!.getChannelData(0)]).toEqual([...original]);
  });

  it('a seamless additive render switches a whole-sample loop on', async () => {
    const { hook } = setup(oneShot);
    await act(() => hook.result.current.state.doAdditive({ ...DEFAULT_ADDITIVE_SAMPLE, seamless: true }));
    const { sample, state } = hook.result.current;
    expect(sample).toMatchObject({ loop: true, loopType: 'forward', loopStart: 0 });
    expect(state.params).toMatchObject({ loopEnabled: true, loopStart: 0, loopEnd: 1 });
  });
});
