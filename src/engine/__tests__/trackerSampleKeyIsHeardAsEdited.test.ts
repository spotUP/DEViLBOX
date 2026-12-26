/**
 * Owner test of "flo boarding - level 1.xm" (2026-12-26): the sample editor's playhead ran at the recorded speed
 * while the key played 2.6 times as fast, a volume envelope pulled down changed nothing on the keyboard, and the
 * echoes of a Delay stopped with the key. A key on a tracker sample goes through the registry's Sampler hook, and the
 * engine returned right after it, before the envelope and the speed report of its own Player branch.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { EnvelopePoints } from '@typedefs/tracker';
import type * as ToneTypes from 'tone';
import { clearInstrumentAttack, getInstrumentLastAttackRate, isInstrumentReleased } from '../instrumentPlaybackTracker';

type Engine = import('../ToneEngine').ToneEngine;
let engine: Engine;
let Tone: typeof import('tone');
let sampleVoiceLoading: typeof import('../tone/samplePlayerLoop').sampleVoiceLoading;

const ID = 941;
const NOTE = 'C4';
/** One second of a flat 8-bit mono sample at 8363 Hz, as a WAV file. */
const wav = (): ArrayBuffer => {
  const n = 8363, v = new DataView(new ArrayBuffer(44 + n));
  [0x52494646, 0, 0x57415645, 0x666d7420, 0, 0, 0, 0, 0, 0x64617461].forEach((id, i) => { if (id) v.setUint32(i * 4, id); });
  v.setUint32(4, 36 + n, true); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, n, true); v.setUint32(28, n, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); v.setUint32(40, n, true);
  new Uint8Array(v.buffer, 44).fill(192);
  return v.buffer as ArrayBuffer;
};
const config = (metadata: object = {}, sample: object = {}): InstrumentConfig => ({
  id: ID, name: 'probe', type: 'sample', synthType: 'Sampler', effects: [], volume: 0, pan: 0,
  sample: { url: '', audioBuffer: wav(), baseNote: 'G3', detune: 0, loop: false, loopStart: 0, loopEnd: 0, playbackRate: 1, sampleRate: 8363, ...sample },
  metadata: { modPlayback: { usePeriodPlayback: true, periodMultiplier: 3546895, finetune: 0, defaultVolume: 64 }, ...metadata },
} as unknown as InstrumentConfig);
const envelope = (value: number, enabled = true): EnvelopePoints => ({
  enabled, points: [{ tick: 0, value }, { tick: 324, value }], sustainPoint: null, loopStartPoint: null, loopEndPoint: null,
});

/** The instrument's Player (or Sampler) with its sample decoded. */
const voiceFor = async <T extends ToneTypes.Player | ToneTypes.Sampler>(c: InstrumentConfig, kind: new () => T): Promise<T> => {
  const voice = engine.getInstrument(ID, c) as unknown as T;
  expect(voice).toBeInstanceOf(kind);
  await vi.waitFor(() => expect(sampleVoiceLoading(voice)).toBe(false), { timeout: 5000 });
  return voice;
};
const playerFor = (c: InstrumentConfig) => voiceFor(c, Tone.Player as new () => ToneTypes.Player);
const press = (c: InstrumentConfig) => engine.triggerPolyNoteAttack(ID, NOTE, 1, c);

describe('a key on a tracker sample', () => {
  beforeAll(async () => {
    installRealWebAudio();
    Tone = await import('tone'); // after the real Web Audio is installed
    engine = (await import('../ToneEngine')).getToneEngine();
    ({ sampleVoiceLoading } = await import('../tone/samplePlayerLoop'));
    await import('../registry/builtin/sampler'); // the app registers this hook at start: every key on a sample goes through it
    void Tone.start(); // a key on a context that is not running yet is dropped; the promise of this silent one never settles
    await vi.waitFor(() => expect(engine.isContextActuallyRunning()).toBe(true), { timeout: 5000 });
  }, 60000);
  beforeEach(() => { engine.invalidateInstrument(ID); clearInstrumentAttack(ID); });
  afterEach(() => { engine.releaseAll(); });

  it('reports the speed it plays at, for the playhead', async () => {
    const c = config();
    const player = await playerFor(c);
    press(c);
    expect(player.playbackRate).not.toBeCloseTo(1, 1);
    expect(getInstrumentLastAttackRate(ID)).toBe(player.playbackRate);
    engine.triggerPolyNoteRelease(ID, NOTE, c);
  });

  it('follows the volume envelope, and only while it is on', async () => {
    const levelOf = async (env: EnvelopePoints): Promise<number> => {
      const c = config({ originalEnvelope: env });
      const player = await playerFor(c);
      press(c);
      const level = player.volume.getValueAtTime(Tone.now() + 0.5) as number;
      engine.triggerPolyNoteRelease(ID, NOTE, c);
      return level;
    };
    const full = await levelOf(envelope(64));
    expect(await levelOf(envelope(16))).toBeCloseTo(full - 12.04, 1);
    expect(await levelOf(envelope(0))).toBeLessThan(-100);
    expect(await levelOf(envelope(0, false))).toBeCloseTo(full, 3);
  });

  it('plays a one-shot to its end after key-up, echoes included, until Stop', async () => {
    const c = config();
    const player = await playerFor(c);
    press(c);
    engine.triggerPolyNoteRelease(ID, NOTE, c);
    expect(isInstrumentReleased(ID)).toBe(false); // the playhead stays with the sound
    expect(player.state).toBe('started');
    engine.releaseAll();
    expect(player.state).toBe('stopped');
  });

  it('does the same for an unlooped S3M or IT sample, which is a Sampler and plays chords', async () => {
    const c = (env: object = {}) => config({ modPlayback: { usePeriodPlayback: false, periodMultiplier: 3546895, finetune: 0, defaultVolume: 64 }, ...env });
    type Source = ToneTypes.ToneBufferSource;
    const keyOf = async (cfg: InstrumentConfig, note = NOTE): Promise<Source> => {
      const sampler = await voiceFor(cfg, Tone.Sampler as new () => ToneTypes.Sampler);
      engine.triggerPolyNoteAttack(ID, note, 1, cfg);
      const sources = (sampler as unknown as { _activeSources: Map<number, Source[]> })._activeSources.get(Tone.Frequency(note).toMidi()) ?? [];
      return sources[sources.length - 1];
    };
    const plain = await keyOf(c());
    expect(getInstrumentLastAttackRate(ID)).toBeCloseTo(2 ** (5 / 12), 3); // C4 on a G3 sample
    engine.triggerPolyNoteRelease(ID, NOTE, c());
    expect(plain.getStateAtTime(Tone.now() + 0.3)).toBe('started');
    engine.releaseAll();
    expect(plain.getStateAtTime(Tone.now() + 0.3)).toBe('stopped');
    engine.invalidateInstrument(ID);

    const gains: ToneTypes.Gain[] = [];
    const connect = vi.spyOn(Tone.ToneBufferSource.prototype, 'connect').mockImplementation(function (this: Source, to) {
      if (to instanceof Tone.Gain) gains.push(to);
      return Tone.ToneAudioNode.prototype.connect.call(this, to) as unknown as Source;
    });
    await keyOf(c({ originalEnvelope: envelope(0) }));
    await keyOf(c({ originalEnvelope: envelope(16) }), 'E4');
    connect.mockRestore();
    expect(gains.map(g => g.gain.getValueAtTime(Tone.now() + 0.3))).toEqual([0, 0.25]);
  });

  it('plays the first key after an edit, while an unlooped S3M or IT sample is still decoded', async () => {
    const c = config({ modPlayback: { usePeriodPlayback: false, periodMultiplier: 3546895, finetune: 0, defaultVolume: 64 } });
    expect(sampleVoiceLoading(engine.getInstrument(ID, c))).toBe(true);
    press(c);
    await vi.waitFor(() => expect(getInstrumentLastAttackRate(ID)).toBeCloseTo(2 ** (5 / 12), 3), { timeout: 5000 });
  });

  it('ends a looping sample, and one with an envelope, at key-up', async () => {
    for (const c of [config({}, { loop: true, loopStart: 100, loopEnd: 8000 }), config({ originalEnvelope: envelope(64) })]) {
      const player = await playerFor(c);
      press(c);
      engine.triggerPolyNoteRelease(ID, NOTE, c);
      expect(isInstrumentReleased(ID)).toBe(true);
      expect(player.state).toBe('stopped');
      engine.invalidateInstrument(ID);
    }
  });
});
