import { describe, expect, it } from 'vitest';
import { renderNarrator } from '../narratorRender';
import { DEFAULT_NARRATOR } from '@/types/instrument/tonejs';

describe('renderNarrator', () => {
  it('speaks English text with the free voice', () => {
    const out = renderNarrator(DEFAULT_NARRATOR);
    expect(out).not.toBeNull();
    expect(out!.sampleRate).toBeGreaterThan(20000);
    expect(out!.pcm.length).toBeGreaterThan(out!.sampleRate / 2);
    let peak = 0;
    for (const v of out!.pcm) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeGreaterThan(0.05);
    expect(peak).toBeLessThanOrEqual(1);
  });

  it('returns null for empty text', () => {
    expect(renderNarrator({ ...DEFAULT_NARRATOR, text: '  ' })).toBeNull();
  });
});
