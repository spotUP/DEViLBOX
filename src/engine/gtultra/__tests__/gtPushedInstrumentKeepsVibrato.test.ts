/**
 * A GT Ultra instrument that enters the engine (new, or from a loaded project) keeps its Vibrato Delay and Gate Timer.
 * pushInstrument left both out: the engine kept vibrato delay 0, which is no vibrato, so the speed pointer was silent too.
 */
import { describe, it, expect, vi } from 'vitest';
import { DEFAULT_GTULTRA } from '@/types/instrument/defaults';
import type { GTUltraConfig } from '@/types/instrument/exotic';
import { GTUltraEngine } from '../GTUltraEngine';

describe('GT Ultra pushInstrument', () => {
  it('sends every sound field of the instrument', () => {
    const post = vi.fn();
    const config: GTUltraConfig = { ...DEFAULT_GTULTRA, ad: 1, sr: 2, firstwave: 3, vibdelay: 4, gatetimer: 5, wavePtr: 6, pulsePtr: 7, filterPtr: 8, speedPtr: 9 };
    GTUltraEngine.prototype.pushInstrument.call(Object.assign(Object.create(GTUltraEngine.prototype), { post }), 7, config);
    const sent = post.mock.calls.map(([msg]) => msg);
    expect(sent).toContainEqual({ type: 'setInstrumentVibdelay', instrument: 7, value: 4 });
    expect(sent).toContainEqual({ type: 'setInstrumentGatetimer', instrument: 7, value: 5 });
    expect(sent.map((msg) => msg.value).sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(sent.every((msg) => msg.instrument === 7)).toBe(true);
  });
});
