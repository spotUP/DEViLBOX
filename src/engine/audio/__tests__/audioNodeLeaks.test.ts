/**
 * AUDIO-NODE-LEAKS (2026-10-14 hunt): nodes left wired straight to the
 * destination after their owner was done with them.
 *
 * - every worklet keepalive (110 sites) stayed connected after dispose;
 *   connectKeepalive ties it to the source's full disconnect().
 * - every Tone.setContext(rawContext) builds a new Tone wrapper with its own
 *   Destination gain on the raw destination; ToneEngine now restores its one
 *   wrapper instead of re-wrapping.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { installDestinationFeeders, destinationFeeders } from '../destinationFeeders';
import { connectKeepalive } from '../workletKeepalive';

const feedersOf = (ctx: BaseAudioContext): AudioNode[] =>
  destinationFeeders().find((g) => g.destination === ctx.destination)?.nodes.map((n) => n.node) ?? [];

describe('audio node leaks', () => {
  beforeAll(() => {
    installRealWebAudio();
    installDestinationFeeders(AudioNode.prototype as unknown as Record<string, unknown>);
  });

  it('a keepalive leaves the destination when its source is disconnected', () => {
    const ctx = new OfflineAudioContext(1, 128, 48000);
    const source = ctx.createGain(); // stands in for the worklet node
    const keepalive = connectKeepalive(source, ctx);
    expect(keepalive.gain.value).toBe(0);
    expect(feedersOf(ctx)).toEqual([keepalive]);

    source.disconnect(keepalive); // a targeted disconnect is a rewire, not a dispose
    expect(feedersOf(ctx)).toEqual([keepalive]);

    source.disconnect();
    expect(feedersOf(ctx)).toEqual([]);
  });

  it('restoring the saved Tone wrapper adds no destination feeder; re-wrapping the raw context does', async () => {
    const Tone = await import('tone');
    const original = Tone.getContext();
    try {
      const ctx = new OfflineAudioContext(2, 128, 48000);
      Tone.setContext(ctx);
      const wrapper = Tone.getContext();
      void wrapper.destination; // Tone builds Destination lazily, on first use
      const once = feedersOf(ctx).length;
      expect(once).toBeGreaterThan(0);

      Tone.setContext(original);
      Tone.setContext(wrapper); // what ToneEngine.getInstrument / TrackerReplayer do now
      expect(feedersOf(ctx).length).toBe(once);

      Tone.setContext(ctx); // what they did before: a second Destination on the same output
      void Tone.getContext().destination;
      expect(feedersOf(ctx).length).toBeGreaterThan(once);
    } finally {
      Tone.setContext(original);
    }
  });
});
