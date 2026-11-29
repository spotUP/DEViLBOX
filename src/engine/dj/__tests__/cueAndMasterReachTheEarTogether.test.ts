/**
 * "The headphones audio and audio out are not synced" (owner, 2026-11-28, gig day).
 *
 * The cue mix left through a MediaStream played by an <audio> element on the
 * headphone device. That path has its own output buffering, which the
 * browser never reports, while the master went straight to the context's
 * destination: the same deck sample reached the headphones later than the
 * speakers, by an amount nobody measured or compensated.
 *
 * Invariant: one deck sample reaches the cue and the master at the same time.
 * The cue now plays through a second AudioContext on the headphone device,
 * whose baseLatency + outputLatency is known, and the earlier output waits
 * for the later one by the measured difference.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const main = vi.hoisted(() => ({ sinkId: '', sampleRate: 48000, baseLatency: 0.01, outputLatency: 0.02 }));

vi.mock('tone', () => {
  class Gain {
    gain = { value: 1, rampTo: () => {} };
    constructor(v?: number) { this.gain.value = v ?? 1; }
    connect() { return this; }
    disconnect() { return this; }
    dispose() {}
  }
  return {
    Gain,
    getContext: () => ({
      rawContext: {
        get sinkId() { return main.sinkId; },
        get sampleRate() { return main.sampleRate; },
        get baseLatency() { return main.baseLatency; },
        get outputLatency() { return main.outputLatency; },
        createMediaStreamDestination: () => ({ stream: {} }),
      },
    }),
  };
});

class FakeAudio {
  srcObject: unknown = null;
  autoplay = false;
  paused = true;
  async setSinkId() {}
  async play() { this.paused = false; }
  pause() { this.paused = true; }
}

/** A headphone-device context whose device path is slower than the master's. */
class FakeAudioContext {
  static made: FakeAudioContext[] = [];
  state = 'suspended';
  sinkId = '';
  baseLatency = 0.01;
  outputLatency = 0.075;
  onstatechange: (() => void) | null = null;
  delay = { delayTime: { value: 0 }, connect() {} };
  destination = {};
  constructor() { FakeAudioContext.made.push(this); }
  createDelay() { return this.delay; }
  createMediaStreamSource() { return { connect() {} }; }
  async setSinkId(id: string) { this.sinkId = id; }
  async resume() { this.state = 'running'; }
  async suspend() { this.state = 'suspended'; }
  async close() { this.state = 'closed'; }
}

const devices = [
  { kind: 'audiooutput', deviceId: 'default', groupId: 'speakers' },
  { kind: 'audiooutput', deviceId: 'headphones-id', groupId: 'headphones' },
];

beforeEach(() => {
  FakeAudioContext.made = [];
  vi.stubGlobal('Audio', FakeAudio);
  vi.stubGlobal('HTMLAudioElement', FakeAudio);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices: async () => devices } });
});

describe('cue and master reach the ear together', () => {
  it('delays the earlier output by the measured latency difference', async () => {
    const { cueAlignmentDelays } = await import('../DJCueEngine');
    const later = cueAlignmentDelays({ baseLatency: 0.01, outputLatency: 0.02 }, { baseLatency: 0.01, outputLatency: 0.075 });
    expect(later.masterDelaySec).toBeCloseTo(0.055, 6);
    expect(later.cueDelaySec).toBe(0);
    const earlier = cueAlignmentDelays({ baseLatency: 0.01, outputLatency: 0.08 }, { baseLatency: 0.005, outputLatency: 0.01 });
    expect(earlier.masterDelaySec).toBe(0);
    expect(earlier.cueDelaySec).toBeCloseTo(0.075, 6);
  });

  it('plays the cue on a headphone context and holds the master back by its extra latency', async () => {
    const { DJCueEngine } = await import('../DJCueEngine');
    const cue = new DJCueEngine();
    const masterDelays: number[] = [];
    cue.setMasterDelaySink((sec) => masterDelays.push(sec));
    expect(await cue.init()).toBe('multi-output');

    await cue.setCueDevice('headphones-id');
    const [ctx] = FakeAudioContext.made;
    expect(ctx.sinkId).toBe('headphones-id');
    expect(cue.isCueOutputPlaying()).toBe(true);
    // (0.01 + 0.075) - (0.01 + 0.02): the speakers wait 55 ms for the headphones.
    expect(masterDelays.at(-1)).toBeCloseTo(0.055, 6);
    expect(ctx.delay.delayTime.value).toBe(0);

    // No headphones: nothing to wait for.
    await cue.setCueDevice(null);
    expect(masterDelays.at(-1)).toBe(0);
    cue.dispose();
  });
});
