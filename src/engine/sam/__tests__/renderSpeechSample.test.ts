import { describe, it, expect } from 'vitest';
import { renderSpeechSample, DEFAULT_SPEECH_SAMPLE } from '../renderSpeechSample';

describe('renderSpeechSample', () => {
  it('renders text to audible PCM', () => {
    const pcm = renderSpeechSample('HELLO');
    expect(pcm).not.toBeNull();
    expect(pcm!.length).toBeGreaterThan(1000);
    expect(pcm!.some((v) => Math.abs(v) > 0.05)).toBe(true);
  });

  it('a slower speed gives a longer sample', () => {
    const fast = renderSpeechSample('HELLO', { ...DEFAULT_SPEECH_SAMPLE, speed: 50 })!;
    const slow = renderSpeechSample('HELLO', { ...DEFAULT_SPEECH_SAMPLE, speed: 120 })!;
    expect(slow.length).toBeGreaterThan(fast.length);
  });

  it('returns null for empty text', () => {
    expect(renderSpeechSample('   ')).toBeNull();
  });
});
