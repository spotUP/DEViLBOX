/** A saved V2 Speech or Sam instrument ignored its vowel sequence and its loop switch until the sequence was edited. */
import { describe, expect, it, vi } from 'vitest';

interface FakeSource { buffer: { length: number } | null; loop: boolean }
const started: FakeSource[] = [];
vi.mock('@/utils/audio-context', async (orig) => {
  const actual = await orig<typeof import('@/utils/audio-context')>();
  const param = () => ({ value: 1, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} });
  const context = {
    currentTime: 0,
    createGain: () => ({ gain: param(), connect() {}, disconnect() {} }),
    createBuffer: (_channels: number, length: number) => ({ length, getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => {
      const source = { buffer: null, loop: false, playbackRate: param(), connect() {}, disconnect() {}, stop() {}, start: () => { started.push(source); } };
      return source;
    },
  };
  return { ...actual, getDevilboxAudioContext: () => context };
});
import { V2SpeechSynth } from '../V2SpeechSynth';
import { SAMSynth } from '@engine/sam/SAMSynth';
import { DEFAULT_SAM, DEFAULT_V2_SPEECH } from '@/types/instrument/defaults';

const strike = async (config: object): Promise<FakeSource> => {
  const synth = new V2SpeechSynth({ ...DEFAULT_V2_SPEECH, ...config });
  await synth.ready();
  synth.triggerAttack('C3');
  synth.dispose();
  return started[started.length - 1];
};

describe('a saved V2 Speech vowel sequence', () => {
  it('is sung from the first key, looped as its switch says', async () => {
    const text = await strike({});
    const once = await strike({ vowelSequence: ['AA'], vowelLoopSingle: false });
    const looped = await strike({ vowelSequence: ['AA'], vowelLoopSingle: true });
    expect(once.buffer!.length).not.toBe(text.buffer!.length);
    expect(once.loop).toBe(false);
    expect(looped.loop).toBe(true);
  });
});

describe('a saved Sam vowel sequence', () => {
  it('is sung from the first key, looped as its switch says', async () => {
    const sing = async (config: object): Promise<FakeSource> => {
      const synth = new SAMSynth({ ...DEFAULT_SAM, singmode: true, ...config });
      await synth.ready();
      synth.triggerAttack('C3');
      synth.dispose();
      return started[started.length - 1];
    };
    const text = await sing({});
    const looped = await sing({ vowelSequence: ['AA'], vowelLoopSingle: true });
    const once = await sing({ vowelSequence: ['AA'], vowelLoopSingle: false });
    expect(looped.buffer!.length).not.toBe(text.buffer!.length);
    expect(looped.loop).toBe(true);
    expect(once.loop).toBe(false);
  });
});
