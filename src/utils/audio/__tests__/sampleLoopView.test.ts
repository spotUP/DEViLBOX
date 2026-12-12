/**
 * The sample editor shows and edits the sample's own loop.
 *
 * Owner report 2026-09-29: looped chip samples in micro15.mod did not loop
 * when played from the keyboard - only clicks. Opening the instrument editor
 * copied the editor's own loop state (off by default) over the sample and
 * set its rate to the decoded buffer's 48000 Hz. The editor now reads the
 * loop from `sample` and writes loop changes back to it in the sample's
 * own frames, and writes nothing when it opens.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { sampleLoopToView, viewLoopToSample } from '../sampleLoopView';
import { useSampleEditorState } from '@/hooks/useSampleEditorState';
import type { SampleConfig } from '@typedefs/instrument';

// micro15.mod sample 9: 222 bytes at 8363 Hz, loop 94..222, decoded to 48 kHz.
const CHIP: SampleConfig = {
  url: '', baseNote: 'C3', detune: 0, loop: true, loopType: 'forward', loopStart: 94, loopEnd: 222,
  sampleRate: 8363, reverse: false, playbackRate: 1,
};
const DURATION = 222 / 8363;
const DECODED = { duration: DURATION, sampleRate: 48000, length: Math.round(DURATION * 48000), numberOfChannels: 1 } as AudioBuffer;

describe('sample loop view', () => {
  it('shows an imported chip loop as looping, over the right span', () => {
    const v = sampleLoopToView(CHIP, DURATION, 48000);
    expect(v.loopEnabled).toBe(true);
    expect(v.loopStart).toBeCloseTo(94 / 222, 6);
    expect(v.loopEnd).toBeCloseTo(1, 6);
  });

  it('writes a moved loop point in the sample\'s own frames and keeps its rate', () => {
    expect(viewLoopToSample({ loopStart: 0.5 }, CHIP, DURATION, 48000)).toEqual({ loopStart: 111 });
  });

  it('a sample without a rate gets the buffer\'s with its frames', () => {
    const noRate = { ...CHIP, sampleRate: undefined };
    expect(viewLoopToSample({ loopEnd: 1 }, noRate, 1, 44100)).toEqual({ loopEnd: 44100, sampleRate: 44100 });
  });

  it('switching the loop on for an imported one-shot leaves no loopType off behind', () => {
    const oneShot = { ...CHIP, loop: false, loopType: 'off' as const };
    expect(viewLoopToSample({ loopEnabled: true }, oneShot, DURATION, 48000)).toEqual({ loop: true, loopType: 'forward' });
    // A pingpong sample switched off and on keeps its type; switching off writes no type.
    expect(viewLoopToSample({ loopEnabled: true }, { ...CHIP, loop: false, loopType: 'pingpong' }, DURATION, 48000)).toEqual({ loop: true });
    expect(viewLoopToSample({ loopEnabled: false }, CHIP, DURATION, 48000)).toEqual({ loop: false });
  });

  it('a loop switched on before the sample is decoded does not loop a 2-frame region as silence', () => {
    const modOneShot = { loop: false, loopStart: 0, loopEnd: 2, sampleRate: 8363 };
    // No buffer: the editor's 25%..75% region can not convert to frames.
    expect(viewLoopToSample({ loopEnabled: true, loopStart: 0.25, loopEnd: 0.75 }, modOneShot, 0, 0)).toEqual({ loop: true, loopStart: 0, loopEnd: 0 });
    // A real stored region is kept, and a decoded buffer places the region.
    expect(viewLoopToSample({ loopEnabled: true }, { ...modOneShot, loopStart: 2000, loopEnd: 4000 }, 0, 0)).toEqual({ loop: true });
    expect(viewLoopToSample({ loopEnabled: true, loopStart: 0.25, loopEnd: 0.75 }, modOneShot, 1, 8363)).toEqual({ loop: true, loopStart: 2091, loopEnd: 6272 });
  });

  it('loopEnd 0 (to the end) shows as the whole sample', () => {
    expect(sampleLoopToView({ ...CHIP, loopStart: 0, loopEnd: 0 }, DURATION, 48000).loopEnd).toBe(1);
  });
});

describe('sample editor state', () => {
  it('opening an imported chip sample writes nothing and shows its loop', () => {
    const onUpdateSample = vi.fn();
    const onUpdateParams = vi.fn();
    const { result } = renderHook(() => useSampleEditorState({
      instrumentId: 9, instrumentParameters: undefined, onPersistBuffer: async () => {}, onUpdateParams,
      sample: CHIP, onUpdateSample,
    }));
    act(() => result.current.setAudioBuffer(DECODED));
    expect(result.current.params.loopEnabled).toBe(true);
    expect(result.current.params.loopStart).toBeCloseTo(94 / 222, 6);
    expect(onUpdateSample).not.toHaveBeenCalled();
    expect(onUpdateParams).not.toHaveBeenCalled();
  });

  it('switching the loop off in the editor writes it to the sample', () => {
    const onUpdateSample = vi.fn();
    const { result } = renderHook(() => useSampleEditorState({
      instrumentId: 9, instrumentParameters: undefined, onPersistBuffer: async () => {}, onUpdateParams: vi.fn(),
      sample: CHIP, onUpdateSample,
    }));
    act(() => result.current.setAudioBuffer(DECODED));
    act(() => result.current.updateParam('loopEnabled', false));
    expect(onUpdateSample).toHaveBeenCalledWith({ loop: false });
  });
});

describe('loop write without a decoded buffer or sample record', () => {
  it('enable and type convert without a duration; positions are left alone', async () => {
    const { viewLoopToSample, newSampleConfig } = await import('../sampleLoopView');
    expect(viewLoopToSample({ loopEnabled: true, loopStart: 0.25, loopEnd: 0.75 }, undefined, 0, 0)).toEqual({ loop: true });
    const seeded = { ...newSampleConfig('x'), ...viewLoopToSample({ loopEnabled: true, loopStart: 0, loopEnd: 1 }, undefined, 1, 8000) };
    expect(seeded).toMatchObject({ url: 'x', loop: true, loopStart: 0, loopEnd: 8000, sampleRate: 8000 });
  });
});

// Owner reports 2026-12-12: a loop went silent at the wrap, the loop start handle could not
// be pulled, and moving a loop handle did not change the sound.
describe('sample loop is heard and can be dragged', () => {
  // A Tone.Player as far as the loop goes: the setters forward to the sounding source.
  const fakePlayer = () => {
    const source = { loop: false, loopStart: 0, loopEnd: 0 };
    const player = {
      state: 'started' as 'started' | 'stopped', source,
      stop: vi.fn(() => { player.state = 'stopped'; }),
      get loop() { return source.loop; }, set loop(v: boolean) { source.loop = v; },
      get loopStart() { return source.loopStart; }, set loopStart(v: number) { source.loopStart = v; },
      get loopEnd() { return source.loopEnd; }, set loopEnd(v: number) { source.loopEnd = v; },
    };
    return player;
  };

  it('a looping sample still loops on the next note after stop / release all', async () => {
    const { applyLoopToPlayer, stopPlayerKeepLoop } = await import('@/engine/tone/samplePlayerLoop');
    const player = fakePlayer();
    applyLoopToPlayer(player as never, CHIP, { duration: 222 / 8363 } as never);
    stopPlayerKeepLoop(player as never, 0);
    expect(player.stop).toHaveBeenCalledWith(0);
    expect(player.loop).toBe(true);
    stopPlayerKeepLoop(player as never); // already stopped: no second stop
    expect(player.stop).toHaveBeenCalledTimes(1);
  });

  it('a loop change during playback reaches the sounding source', async () => {
    const { applyLoopToPlayer } = await import('@/engine/tone/samplePlayerLoop');
    const player = fakePlayer();
    applyLoopToPlayer(player as never, CHIP, { duration: 222 / 8363 } as never);
    applyLoopToPlayer(player as never, { ...CHIP, loopStart: 40, loopEnd: 120 }, { duration: 222 / 8363 } as never);
    expect(player.source.loop).toBe(true);
    expect(player.source.loopStart).toBeCloseTo(40 / 8363, 9);
    expect(player.source.loopEnd).toBeCloseTo(120 / 8363, 9);
  });

  it('switching the loop on gives handles that can be pulled apart', async () => {
    const { loopRegionOnEnable, MIN_LOOP_VIEW_SPAN } = await import('../sampleLoopView');
    // A MOD "no loop" sample: 0..2 frames, both handles on the left edge.
    expect(loopRegionOnEnable(0, 2 / 20000)).toEqual({ loopStart: 0.25, loopEnd: 0.75 });
    expect(loopRegionOnEnable(0, 1)).toEqual({ loopStart: 0.25, loopEnd: 0.75 });
    expect(loopRegionOnEnable(0.1, 0.9)).toEqual({ loopStart: 0.1, loopEnd: 0.9 });
    expect(loopRegionOnEnable(0, MIN_LOOP_VIEW_SPAN)).toEqual({ loopStart: 0, loopEnd: MIN_LOOP_VIEW_SPAN });
  });

  it('the preview loop follows the handles in seconds of the buffer', async () => {
    const { previewLoopSeconds } = await import('../sampleLoopView');
    expect(previewLoopSeconds(0.25, 0.75, 2)).toMatchObject({ loopStartSec: 0.5, loopEndSec: 1.5 });
    expect(previewLoopSeconds(0.5, 0.5, 2).loopEndSec).toBeGreaterThan(1);
  });
});
