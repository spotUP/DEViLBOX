/** The kit through its real worklet and wasm: what a pad's controls do to the sound that comes out. */
import { describe, it, expect, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';
import { startWorklet } from '../../__tests__/workletHarness';
import { ToneEngine } from '../../ToneEngine';
import { stopVoice, type VoiceState } from '../../tone/ChannelRouting';
import { UpRoughTingSynth, upRoughTingValues } from '../UpRoughTingSynth';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { TING_ROOM } from '../upRoughTingKit';
import { useTransportStore } from '@/stores/useTransportStore';
import { UP_ROUGH_TING_FIRST_NOTE, UP_ROUGH_TING_PARAMS, type UpRoughTingBlock, type UpRoughTingConfig } from '../upRoughTingParams';

vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => ({ sampleRate: 48000, createGain: () => ({ connect() {}, disconnect() {}, numberOfOutputs: 1, gain: { value: 1 } }) }),
}));
vi.mock('@engine/audio/loadOnce', async (original) => ({ ...(await original<object>()), addWorkletModuleOnce: async () => {} }));
vi.mock('@engine/audio/workletKeepalive', () => ({ connectKeepalive: () => {} }));
vi.mock('@engine/audio/endWorklet', () => ({ endWorklet: () => {} }));

const RATE = 48000, TONE = 24000; // samples a second of the sound: near the core's own rate
const tone = (seconds: number, hz = 500): Int16Array =>
  Int16Array.from({ length: Math.round(TONE * seconds) }, (_, i) => Math.round(20000 * Math.sin((2 * Math.PI * hz * i) / TONE)));

async function kit(config: UpRoughTingConfig, sounds: Int16Array[] = [tone(1)]) {
  const { proc, send, posted } = await startWorklet('up-rough-ting', 'UpRoughTing');
  expect(posted.map((m) => [m.type, m.message])).toEqual([['ready', undefined]]);
  await send({ type: 'set', values: upRoughTingValues(config) });
  await send({ type: 'sounds', sounds: sounds.map((pcm, i) => ({ number: i + 1, rate: TONE, channels: 1, pcm })) });
  const play = (seconds: number) => {
    const left: number[] = [], right: number[] = [];
    for (let i = 0; i < (seconds * RATE) / 128; i++) {
      const out = [new Float32Array(128), new Float32Array(128)];
      proc.process([], [out]);
      left.push(...out[0]); right.push(...out[1]);
    }
    return { left, right };
  };
  return {
    posted, play, send, module: () => proc.module,
    on: (pad: number, velocity = 127) => send({ type: 'noteOn', note: UP_ROUGH_TING_FIRST_NOTE + pad, velocity }),
    off: (pad: number) => send({ type: 'noteOff', note: UP_ROUGH_TING_FIRST_NOTE + pad }),
    song: (pad: number) => send({ type: 'noteOn', note: UP_ROUGH_TING_FIRST_NOTE + pad, velocity: 127, song: true }),
    set: (block: UpRoughTingBlock, index: number, key: string, value: number) =>
      send({ type: 'set', values: [[['pad', 'group', 'master'].indexOf(block), index, UP_ROUGH_TING_PARAMS[block].findIndex((p) => p.key === key), value]] }),
  };
}
type Posted = { type: string; values?: number[][]; note?: number; pitch?: number; song?: boolean };
/** The synth with a port that only keeps what it is sent. The caller calls `vi.unstubAllGlobals()`. */
async function silentSynth(config: UpRoughTingConfig) {
  const posted: Posted[] = [];
  const port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (m: Posted) => { posted.push(m); } };
  vi.stubGlobal('AudioWorkletNode', class { port = port; connect() {} });
  vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0), text: async () => '' }));
  const synth = new UpRoughTingSynth(config);
  await synth.ensureInitialized();
  port.onmessage!({ data: { type: 'ready' } });
  return { synth, posted };
}
const rms = (x: number[]) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
const crossings = (x: number[]) => x.filter((v, i) => i > 0 && x[i - 1] < 0 && v >= 0).length;

const PLAY_MODE = { oneshot: 0, key: 1, legato: 2, loop: 3 };
/** Layer Out: a loop that the hand switches off ends at once. The other ways out are in upRoughTingLayerOut.test.ts. */
const CUT = 3;

describe('Up Rough Ting, played', () => {
  it('plays a sample of four minutes, also near its end, and holds exactly the length the user is told', async () => {
    const frames = 11_680_000, late = 11_500_000;
    const long = new Int16Array(frames);
    for (const from of [0, late]) for (let i = 0; i < TONE; i++) long[from + i] = Math.round(20000 * Math.sin((2 * Math.PI * 500 * i) / TONE));
    const k = await kit({ pad: { 0: { sound: 1 }, 1: { sound: 1, trimStart: late } } }, [long]);
    const missing = () => k.posted.splice(0).filter((m) => m.type === 'soundsMissing').length;
    expect(missing()).toBe(0);
    for (const pad of [0, 1]) {
      await k.on(pad);
      const { left } = k.play(0.5);
      expect(rms(left)).toBeGreaterThan(0.05);
      expect(crossings(left) / 0.5).toBeGreaterThan(490);
      expect(crossings(left) / 0.5).toBeLessThan(510);
      await k.send({ type: 'allNotesOff' });
      k.play(0.5);
    }
    // the whole room in parts, which share one array here: one frame less than what is left fits, all that is left does not
    const part = 1 << 24, parts = Math.ceil(TING_ROOM / part) - 1, left = TING_ROOM - parts * (part + 4), pcm = new Int16Array(part);
    const load = (last: number) => k.send({ type: 'sounds', sounds: Array.from({ length: parts + 1 }, (_, i) => ({ number: i + 1, rate: TONE, channels: 1, pcm: i < parts ? pcm : pcm.subarray(0, last) })) });
    await load(left - 1);
    expect(missing()).toBe(0);
    await load(left);
    expect(missing()).toBe(1);
  }, 60_000);

  it('plays the last sound of a kit of 21 minutes, more than the 16 MB an Amiga address of 24 bits reaches', async () => {
    const half = new Int16Array(15_000_000);
    const k = await kit({ pad: { 0: { sound: 3 } } }, [half, half, tone(1)]);
    expect(k.posted.filter((m) => m.type === 'soundsMissing')).toEqual([]);
    await k.on(0);
    const { left } = k.play(0.5);
    expect(rms(left)).toBeGreaterThan(0.05);
    expect(crossings(left) / 0.5).toBeGreaterThan(490);
    expect(crossings(left) / 0.5).toBeLessThan(510);
  }, 60_000);

  it('plays a sound of 7 minutes backwards from its end', async () => {
    const long = new Int16Array(10_000_000);
    long.set(tone(1), long.length - TONE);
    const k = await kit({ pad: { 0: { sound: 1, timeMode: 3 } } }, [long]);
    await k.on(0);
    expect(rms(k.play(0.5).left)).toBeGreaterThan(0.05);
  }, 60_000);

  it('keeps the pitch of a loop of 21 minutes that follows the tempo', async () => {
    const long = new Int16Array(31_000_000);
    long.set(tone(4));
    const k = await kit({ pad: { 0: { sound: 1, playMode: PLAY_MODE.loop, timeMode: 1, sampleTempo: 18000 } } }, [long]);
    await k.send({ type: 'clock', beat: 0, bpm: 180, beatsPerBar: 4, sure: true });
    await k.song(0);
    k.play(0.1);
    const { left } = k.play(1);
    expect(crossings(left)).toBeGreaterThan(490);
    expect(crossings(left)).toBeLessThan(510);
  }, 60_000);

  it('a small kit takes little memory, and a big one gives its memory back to the next', async () => {
    const k = await kit({ pad: { 0: { sound: 1 } } });
    const size = () => (k.module() as { HEAPU8: Uint8Array }).HEAPU8.length;
    expect(size()).toBeLessThan(16 << 20); // 32 MB before the samples lay on the heap
    const big = { type: 'sounds', sounds: [{ number: 1, rate: TONE, channels: 1, pcm: new Int16Array(20_000_000) }] };
    await k.send(big);
    const once = size();
    for (let i = 0; i < 3; i++) await k.send(big);
    expect(size()).toBe(once);
  }, 60_000);

  it('tells the user which sounds the memory has no room for', async () => {
    const pcm = btoa('\0'.repeat(400));
    const told = () => useNotificationStore.getState().notifications.map((n) => n.message);
    useNotificationStore.getState().clearAll();
    let answer: ((e: { data: unknown }) => void) | null = null;
    vi.stubGlobal('AudioWorkletNode', class { port = { set onmessage(f: (e: { data: unknown }) => void) { answer = f; }, postMessage() {} }; connect() {} });
    vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0), text: async () => '' }));
    const synth = new UpRoughTingSynth({ sounds: [{ number: 1, name: 'short', rate: TONE, channels: 1, pcm }, { number: 2, name: 'whole song', rate: TONE, channels: 1, pcm }] });
    try {
      await synth.ensureInitialized();
      answer!({ data: { type: 'soundsMissing', numbers: [2], added: false } });
      expect(told()).toEqual([expect.stringMatching(/^No memory for whole song\. It does not play\./)]);
      answer!({ data: { type: 'soundsMissing', numbers: ['voice slot 3'] } });
      expect(told()[1]).toMatch(/^No memory for voice slot 3\. It does not play\./);
    } finally { synth.dispose(); useNotificationStore.getState().clearAll(); vi.unstubAllGlobals(); }
  });

  it('is silent without a sound, and plays the sound of the pad at its pitch', async () => {
    const k = await kit({ pad: { 0: { sound: 1 } } });
    await k.on(5);
    expect(rms(k.play(0.1).left)).toBe(0);
    await k.on(0);
    const { left, right } = k.play(0.5);
    expect(rms(left)).toBeGreaterThan(0.05);
    expect(rms(right)).toBeCloseTo(rms(left), 1);
    expect(crossings(left) / 0.5).toBeGreaterThan(490);
    expect(crossings(left) / 0.5).toBeLessThan(510);
  }, 60000);

  it('the live loop goes on when the song stops, tells its state, and ends when it is let go', async () => {
    const k = await kit({ pad: { 0: { sound: 1 } } });
    await k.send({ type: 'clock', beat: 0, bpm: 120, beatsPerBar: 4, sure: true });
    await k.song(0);
    k.play(1.9); // the tone is 1 s long: the bar of 2 s holds it once
    await k.send({ type: 'live', state: 1 });
    await k.send({ type: 'allNotesOff', loops: true }); // the song's Stop
    k.play(0.2);
    expect(rms(k.play(2).left)).toBeGreaterThan(0.03);
    await k.send({ type: 'live', state: 0 });
    k.play(0.1);
    expect(rms(k.play(2).left)).toBeLessThan(0.001);
    expect((k.posted as { type?: string; state?: number }[]).filter((m) => m.type === 'live').map((m) => m.state)).toEqual([1, 0]);
  }, 60000);

  describe('the live loop', () => {
    // the song at 120 BPM: a bar is 2 s
    const bar = { type: 'clock', beat: 0, bpm: 120, beatsPerBar: 4, sure: true };
    const states = (posted: unknown[]) => (posted as { type?: string; state?: number }[]).filter((m) => m.type === 'live').map((m) => m.state);
    const VOLUME = UP_ROUGH_TING_PARAMS.master.find((p) => p.key === 'volume')!.max;

    it('follows the master volume, also when it moved before the catch', async () => {
      const k = await kit({ pad: { 0: { sound: 1 } } }, [tone(8)]);
      await k.send(bar);
      await k.song(0);
      k.play(2);
      const full = rms(k.play(0.5).left);
      await k.set('master', 0, 'volume', VOLUME >> 1);
      k.play(0.05);
      await k.send({ type: 'live', state: 1 });
      k.play(0.1);
      expect(rms(k.play(1).left) / full).toBeCloseTo(0.5, 1);
      await k.set('master', 0, 'volume', 0);
      k.play(0.1);
      expect(rms(k.play(0.5).left)).toBe(0);
      await k.set('master', 0, 'volume', VOLUME);
      k.play(0.1);
      expect(rms(k.play(1).left) / full).toBeCloseTo(1, 1);
    }, 60000);

    it('caught at volume 0 is silent and comes back with the volume', async () => {
      const k = await kit({ pad: { 0: { sound: 1 } } }, [tone(8)]);
      await k.send(bar);
      await k.song(0);
      k.play(2);
      const full = rms(k.play(0.5).left);
      await k.set('master', 0, 'volume', 0);
      k.play(0.02);
      await k.send({ type: 'live', state: 1 });
      k.play(0.1);
      expect(rms(k.play(0.5).left)).toBe(0);
      await k.set('master', 0, 'volume', VOLUME);
      k.play(0.1);
      expect(rms(k.play(1).left) / full).toBeCloseTo(1, 1);
    }, 60000);

    it('gives the bar to a loop pad that is pressed when the song has stopped', async () => {
      const k = await kit({ pad: { 0: { sound: 1 }, 1: { sound: 1, playMode: PLAY_MODE.loop } } });
      const waiting = () => (k.posted as { type?: string; groups?: number[] }[]).filter((m) => m.type === 'waiting').at(-1)?.groups?.[0] ?? 0;
      await k.send(bar);
      await k.song(0);
      k.play(2.5);
      await k.send({ type: 'live', state: 1 });
      await k.send({ type: 'allNotesOff', loops: true });
      k.play(0.2);
      await k.on(1);
      k.play(0.2);
      expect(waiting()).toBe(2); // it blinks until the bar line at 4 s
      k.play(1.3);
      expect(waiting()).toBe(0);
    }, 60000);

    /** The loop of pad 0, started by hand, is caught; then `change`. How much louder it is than before. */
    const louder = async (change: (k: Awaited<ReturnType<typeof kit>>) => Promise<unknown>) => {
      const loop = { playMode: PLAY_MODE.loop };
      const k = await kit({ master: { 0: { layerOut: 2 } }, pad: { 0: { sound: 1, ...loop }, 1: { sound: 2, ...loop } } }, [tone(2), tone(2, 750)]);
      await k.send(bar);
      await k.on(0);
      k.play(4.5);
      await k.send({ type: 'live', state: 1 });
      k.play(0.2);
      const before = rms(k.play(0.5).left);
      await change(k);
      k.play(0.05);
      return rms(k.play(0.5).left) / before;
    };
    it('a caught loop pad that is switched off fades out unheard', async () => {
      expect(await louder((k) => k.on(0))).toBeCloseTo(1, 1);
    }, 60000);
    it('a loop pad played over it and switched off fades out heard', async () => {
      expect(await louder(async (k) => { await k.on(1); k.play(2); await k.on(1); })).toBeGreaterThan(1.1);
    }, 60000);
    it('a caught loop pad stays under it when its trim changes', async () => {
      expect(await louder((k) => k.set('pad', 0, 'trimStart', 2400))).toBeCloseTo(1, 1);
    }, 60000);

    it('caught again soon after it was let go, waits until a full bar was heard', async () => {
      const k = await kit({ pad: { 0: { sound: 1 } } }, [tone(8)]);
      await k.send(bar);
      k.play(2.5);
      await k.send({ type: 'live', state: 1 });
      k.play(1);
      await k.send({ type: 'live', state: 0 });
      k.play(0.1);
      await k.on(0);
      k.play(0.5);
      await k.send({ type: 'live', state: 1 });
      k.play(2.1);
      for (let i = 0; i < 8; i++) expect(rms(k.play(0.25).left)).toBeGreaterThan(0.05); // the old loop was silence
      expect(states(k.posted)).toEqual([1, 0, 3, 1]);
    }, 60000);

    it('starts with the whole bar again when it is caught before the worklet has answered', async () => {
      const { synth, posted } = await silentSynth({});
      try {
        synth.live(1);
        synth.liveState = 1; // the answer to the first catch
        synth.liveWindow({ size: 3 });
        synth.live(0);
        synth.live(1);
        synth.liveWindow({ start: 40 });
        expect(posted.at(-1)).toEqual({ type: 'liveWindow', size: 0, start: 40 });
      } finally {
        synth.dispose();
        vi.unstubAllGlobals();
      }
    });
  });

  it('a one-shot plays on after the key is up; in Key mode the release ends it', async () => {
    const k = await kit({ pad: { 0: { sound: 1, playMode: PLAY_MODE.oneshot }, 1: { sound: 1, playMode: PLAY_MODE.key, release: 0 } } });
    await k.on(0); k.play(0.1); await k.off(0);
    expect(rms(k.play(0.3).left)).toBeGreaterThan(0.05);
    k.play(1);
    await k.on(1); expect(rms(k.play(0.1).left)).toBeGreaterThan(0.05); await k.off(1); k.play(0.2);
    expect(rms(k.play(0.1).left)).toBeLessThan(0.002);
  }, 60000);

  it('the level of the group and the pan of the pad reach a sounding voice', async () => {
    const k = await kit({ pad: { 0: { sound: 1 } } }, [tone(3)]);
    await k.on(0);
    const full = rms(k.play(0.2).left);
    await k.set('group', 0, 'level', 50); k.play(0.05);
    expect(rms(k.play(0.2).left) / full).toBeLessThan(0.7);
    await k.set('pad', 0, 'pan', UP_ROUGH_TING_PARAMS.pad.find((p) => p.key === 'pan')!.max); k.play(0.05);
    const { left, right } = k.play(0.2);
    expect(rms(right)).toBeGreaterThan(4 * rms(left));
  }, 60000);

  it('a pad of a mute group stops the others of it', async () => {
    const k = await kit({ pad: { 0: { sound: 1, muteGroup: 1 }, 1: { sound: 2, muteGroup: 1 } } }, [tone(2), tone(0.05)]);
    await k.on(0); k.play(0.2); await k.on(1); k.play(0.3);
    expect(rms(k.play(0.2).left)).toBeLessThan(0.002);
  }, 60000);

  it('a loop pad sounds on every pass of a pattern, from its beginning, and stops with the note off; the hand switches it', async () => {
    // 0.2 s of tone, then 0.8 s of nothing: only the beginning of the loop is loud
    const sound = new Int16Array(TONE);
    sound.set(tone(0.2));
    const k = await kit({ pad: { 0: { sound: 1, playMode: PLAY_MODE.loop } }, master: { 0: { layerOut: CUT } } }, [sound]);
    const lights = () => (k.posted.filter((m) => m.type === 'sounding').at(-1) as { groups?: number[] } | undefined)?.groups;
    for (let pass = 0; pass < 4; pass++) { // the same row, every half second
      await k.song(0);
      expect(rms(k.play(0.1).left), `pass ${pass}`).toBeGreaterThan(0.05);
      k.play(0.4);
    }
    expect(lights()).toEqual([1, 0, 0, 0]);
    await k.song(0); k.play(0.05); await k.off(0); k.play(0.05);
    expect(rms(k.play(1).left)).toBeLessThan(0.002); // a whole pass of the loop: it is gone, not switched off
    expect(lights()).toEqual([0, 0, 0, 0]);

    await k.on(0); await k.off(0);
    expect(rms(k.play(0.1).left)).toBeGreaterThan(0.05); // the hand's loop runs on after the key is up
    k.play(0.9);
    expect(rms(k.play(0.1).left)).toBeGreaterThan(0.05);
    expect(lights()).toEqual([1, 0, 0, 0]);
    await k.on(0); k.play(0.9); // the second press: off, through the loud beginning too
    expect(rms(k.play(0.2).left)).toBeLessThan(0.002);
    expect(lights()).toEqual([0, 0, 0, 0]);
  }, 60000);

  /** A sound that stands still, so what comes out is the gain. */
  const flat = (seconds: number) => new Int16Array(TONE * seconds).fill(24000);
  const KEY = { sound: 1, playMode: PLAY_MODE.key, release: 0 };
  const dB = (x: number, one: number) => 20 * Math.log10(x / one);
  const mean = (x: number[]) => x.reduce((a, v) => a + v, 0) / x.length;
  type Kit = Awaited<ReturnType<typeof kit>>;
  /** Left and right of a pad while it is held. */
  async function held(k: Kit, pad = 0, velocity = 127): Promise<[number, number]> {
    await k.on(pad, velocity); k.play(0.03);
    const { left, right } = k.play(0.03);
    await k.off(pad); k.play(0.05);
    return [mean(left), mean(right)];
  }

  // Points of Kevin Morrill, ep-series-sysex (MIT), docs/measured-curves.md, measured on an EP-133
  it.each([[10, -47], [21, -39], [40, -28], [60, -18], [82, -10], [100, -6], [130, -2], [160, -1], [200, -0.5]])('Amplitude %i sounds at %f dB', async (amplitude, want) => {
    const k = await kit({ pad: { 0: KEY, 1: { ...KEY, amplitude } } }, [flat(1)]);
    const [one] = await held(k), [left] = await held(k, 1);
    console.log(`amplitude ${amplitude}: ${want} dB, rendered ${(dB(left, one) - 6).toFixed(2)}`);
    expect(Math.abs(dB(left, one) - 6 - want)).toBeLessThan(0.5);
  }, 60000);

  it.each([[8, -21.2], [16, -15.4], [32, -9.8], [46, -6.9], [64, -4.5], [79, -3], [96, -1.7], [112, -0.8]])('velocity %i sounds at %f dB, and at full when the group ignores velocity', async (velocity, want) => {
    const k = await kit({ pad: { 0: KEY } }, [flat(1)]);
    const [one] = await held(k), [left] = await held(k, 0, velocity);
    console.log(`velocity ${velocity}: ${want} dB, rendered ${dB(left, one).toFixed(2)}`);
    expect(Math.abs(dB(left, one) - want)).toBeLessThan(0.5);
    await k.set('group', 0, 'velocity', 0);
    expect((await held(k, 0, velocity))[0]).toBeCloseTo(one, 3);
  }, 60000);

  it('pan has constant power: 8 is 1.2 dB up near and 4.8 dB down far, 16 is silent far', async () => {
    const k = await kit({ pad: { 0: KEY, 1: { ...KEY, pan: 8 }, 2: { ...KEY, pan: -8 }, 3: { ...KEY, pan: 16 }, 4: { ...KEY, pan: -16 } } }, [flat(1)]);
    const [one] = await held(k), sides = [await held(k, 1), await held(k, 2), await held(k, 3), await held(k, 4)];
    console.log('pan 8, -8, 16, -16:', sides.map((s) => s.map((x) => dB(x, one).toFixed(2)).join(' / ')).join(', '));
    for (const [far, near] of [sides[0], [...sides[1]].reverse()]) {
      expect(Math.abs(dB(near, one) - 1.2)).toBeLessThan(0.5);
      expect(Math.abs(dB(far, one) + 4.8)).toBeLessThan(0.5);
    }
    for (const [far, near] of [sides[2], [...sides[3]].reverse()]) {
      expect(far).toBe(0);
      expect(Math.abs(dB(near, one) - 3)).toBeLessThan(0.5);
    }
  }, 60000);

  it('the group level is squared: half the way is 12 dB down', async () => {
    const k = await kit({ pad: { 0: KEY, 12: KEY }, group: { 1: { level: 128 } } }, [flat(1)]);
    const [one] = await held(k), [left] = await held(k, 12);
    expect(dB(left, one)).toBeCloseTo(-12, 0);
  }, 60000);

  // The core moves a level once in 1.12 ms: 0 and 64 fall between two of its times, so 12 percent there
  it.each([[0, 2, 0.13], [64, 12, 0.13], [160, 61, 0.1]])('Attack %i rises from 10 to 90 percent in %i ms', async (attack, want, off) => {
    const k = await kit({ pad: { 0: { sound: 1, attack } } }, [flat(1)]);
    await k.on(0);
    const { left } = k.play(0.4), top = left.at(-1)!;
    const ms = (left.findIndex((v) => v >= 0.9 * top) - left.findIndex((v) => v >= 0.1 * top)) / RATE * 1000;
    console.log(`attack ${attack}: ${want} ms, rendered ${ms.toFixed(1)}`);
    expect(Math.abs(ms / want - 1)).toBeLessThan(off);
  }, 60000);

  const downTo1Percent = (left: number[], top: number) => left.reduce((last, v, i) => (v > 0.01 * top ? i + 1 : last), 0) / RATE;
  it.each([[0, 0.02], [16, 0.04], [32, 0.23], [48, 0.48], [64, 0.84], [96, 1.89], [128, 3.25]])('a one-shot with Release %i is gone %f s after the note on, key up or not', async (release, want) => {
    const k = await kit({ pad: { 0: { sound: 1, release } } }, [flat(5)]);
    await k.on(0);
    const first = k.play(0.01).left; await k.off(0);
    const { left } = k.play(want * 1.3), all = [...first, ...left], start = all.findIndex((v) => v > 0);
    const seconds = downTo1Percent(all, Math.max(...first)) - start / RATE;
    console.log(`release ${release}: ${want} s, rendered ${seconds.toFixed(3)}`);
    expect(Math.abs(seconds / want - 1)).toBeLessThan(0.1);
  }, 60000);

  it('Release 64 of a Key pad fades in 145 ms from the note off; 255 plays through in Key and Oneshot', async () => {
    const k = await kit({ pad: { 0: { ...KEY, release: 64 }, 1: { ...KEY, release: 255 }, 2: { sound: 1 } } }, [flat(5)]);
    await k.on(0);
    const top = k.play(1).left.at(-1)!; await k.off(0);
    const seconds = downTo1Percent(k.play(0.3).left, top);
    console.log(`key release 64: 0.145 s, rendered ${seconds.toFixed(3)}`);
    expect(Math.abs(seconds / 0.145 - 1)).toBeLessThan(0.1);
    for (const pad of [1, 2]) {
      await k.on(pad); await k.off(pad);
      expect(k.play(4).left.at(-1)! / top).toBeCloseTo(1, 2);
      k.play(1.1);
    }
  }, 60000);

  // Group B (pad 12) into the main effect. The sound is a 50 ms tone, so everything behind it is the effect.
  const FX = { delay: 1, reverb: 2 };
  const B = 12, SHORT = 0.05;
  /** Both groups have the sound; only group B has a send. The master's tempo is 120 BPM and its delay 1/8 dotted, 375 ms. */
  const sent = async (effectSend: number, master: Record<string, number>) => {
    const k = await kit({ pad: { 0: { sound: 1 }, [B]: { sound: 1 } }, group: { 1: { effectSend } }, master: { 0: master } }, [tone(SHORT)]);
    k.play(0.01); // an effect switched on in silence is all the way in at the next block; in the block of the first note it would fade in
    return k;
  };
  const between = (x: number[], from: number, to: number) => rms(x.slice(Math.round(from * RATE), Math.round(to * RATE)));
  const starts = (x: number[]) => x.findIndex((v) => Math.abs(v) > 0.02) / RATE;

  it('Delay repeats a group at full send in step with the tempo, and only the effect sounds', async () => {
    const plain = await sent(0, {});
    await plain.on(B);
    const sound = between(plain.play(1).left, 0, SHORT);
    const k = await sent(255, { effect: FX.delay, delayFeedback: 128 });
    await k.on(B);
    const { left, right } = k.play(1);
    expect(between(left, 0, 0.36)).toBeLessThan(0.0005); // no direct sound
    expect(starts(left)).toBeGreaterThan(0.37);
    expect(starts(left)).toBeLessThan(0.385);
    expect(between(left, 0.38, 0.42) / sound).toBeCloseTo(1, 0); // the first repeat is as loud as the sound
    expect(Math.abs(dB(between(left, 0.755, 0.795), between(left, 0.38, 0.42)) - dB(128 / 255 * 0.95, 1))).toBeLessThan(1);
    expect(between(right, 0.38, 0.42)).toBeCloseTo(between(left, 0.38, 0.42), 2);
  }, 60000);

  it('at send 0 nothing repeats, and the other group stays as it is', async () => {
    const k = await sent(0, { effect: FX.delay });
    await k.on(B);
    const none = k.play(1).left;
    expect(between(none, 0, SHORT)).toBeGreaterThan(0.05);
    expect(between(none, 0.1, 0.99)).toBe(0);
    const off = await sent(255, {}), on = await sent(255, { effect: FX.delay });
    await off.on(0); await on.on(0);
    expect(on.play(1)).toEqual(off.play(1));
  }, 60000);

  it('half a send is half the sound and half the effect', async () => {
    const full = await sent(0, { effect: FX.delay }), k = await sent(128, { effect: FX.delay });
    await full.on(B); await k.on(B);
    const one = between(full.play(1).left, 0.01, 0.04), { left } = k.play(1);
    expect(dB(between(left, 0.01, 0.04), one)).toBeCloseTo(-6, 0);
    expect(Math.abs(dB(between(left, 0.385, 0.415), one) + 6)).toBeLessThan(1);
  }, 60000);

  it('the tempo moves the repeat, also while the kit plays; Delay Time chooses the part of the beat', async () => {
    const k = await sent(255, { effect: FX.delay, delayFeedback: 0 });
    const repeat = async () => { await k.on(B); const { left } = k.play(1.2); return starts(left); };
    expect(Math.abs(await repeat() - 0.375)).toBeLessThan(0.01);
    await k.set('master', 0, 'tempo', 9000); k.play(2); // the time glides there, as on tape
    expect(Math.abs(await repeat() - 0.5)).toBeLessThan(0.01);
    await k.set('master', 0, 'delayTime', 100); k.play(2); // 1/8 at 90 BPM
    expect(Math.abs(await repeat() - 1 / 3)).toBeLessThan(0.01);
    await k.set('master', 0, 'tempo', 4000); await k.set('master', 0, 'delayTime', 255); k.play(2); // 1/2 at 40 BPM is 3 s: a quarter of it
    expect(Math.abs(await repeat() - 0.75)).toBeLessThan(0.01);
  }, 60000);

  it('Reverb has a tail, longer with Size and brighter with Colour, and ends', async () => {
    const tail = async (reverbSize: number, reverbColour: number) => {
      const k = await kit({ pad: { [B]: { sound: 1 } }, group: { 1: { effectSend: 255 } }, master: { 0: { effect: FX.reverb, reverbSize, reverbColour } } },
        // 500 Hz and 3 kHz. It was 6.1 kHz: since 2026-12-28 (owner's choice by ear) the tank runs at a quarter of the rate, 7151 Hz,
        // and nothing above 3.6 kHz passes. At 3 kHz bright against dark is 2.4 with the old tank, 1.95 now, 1.2 with a Colour that does nothing below its middle.
        [tone(SHORT).map((v, i) => v / 2 + 8000 * Math.sin(2 * Math.PI * 3000 * i / TONE))]);
      await k.on(B);
      return { k, left: k.play(2).left };
    };
    const small = await tail(20, 128), large = await tail(230, 128), dark = await tail(128, 0), bright = await tail(128, 255);
    expect(between(large.left, 0.2, 0.5)).toBeGreaterThan(0.001);
    expect(between(large.left, 0.6, 1.2)).toBeGreaterThan(2 * between(small.left, 0.6, 1.2));
    const edge = (x: number[]) => rms(x.slice(1).map((v, i) => v - x[i])) / rms(x);
    expect(edge(bright.left.slice(4800, 24000))).toBeGreaterThan(1.3 * edge(dark.left.slice(4800, 24000)));
    small.k.play(8);
    expect(rms(small.k.play(0.5).left)).toBe(0);
  }, 60000);

  it('repeats at their most neither clip nor run away, and die down', async () => {
    const k = await kit({ pad: { 0: { sound: 1 }, [B]: { sound: 1 } }, group: { 0: { effectSend: 255 }, 1: { effectSend: 255 } },
      master: { 0: { effect: FX.delay, delayTime: 0, delayFeedback: 255, tempo: 12000 } } }, [tone(4)]);
    await k.on(0); await k.on(B); await k.on(0); await k.on(B);
    const { left } = k.play(4), top = left.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
    expect(top).toBeLessThan(1);
    expect(left.filter((v, i) => i > 0 && Math.abs(v) > 0.99 && v === left[i - 1]).length).toBeLessThan(left.length / 100);
    const early = rms(k.play(1).left), late = rms(k.play(1).left);
    expect(late).toBeLessThan(early / 2);
    k.play(10);
    expect(rms(k.play(0.5).left)).toBe(0);
  }, 60000);

  it('the synth sends the tempo of the tracker, not a stored one, and follows it until it is disposed', async () => {
    const bpm = useTransportStore.getState().bpm, id = UP_ROUGH_TING_PARAMS.master.findIndex((p) => p.key === 'tempo');
    const tempos = (posted: Posted[]) => posted.flatMap((m) => (m.type === 'set' ? m.values! : [])).filter((v) => v[0] === 2 && v[2] === id).map((v) => v[3]);
    try {
      useTransportStore.setState({ bpm: 96 });
      const { synth, posted } = await silentSynth({ master: { 0: { tempo: 20000 } } });
      expect(tempos(posted)).toEqual([9600]);
      useTransportStore.setState({ bpm: 140 });
      synth.applyConfig({ master: { 0: { tempo: 5000, effect: 1 } } });
      useTransportStore.setState({ bpm: 999 });
      expect(tempos(posted)).toEqual([9600, 14000, 30000]);
      synth.dispose();
      useTransportStore.setState({ bpm: 100 });
      expect(tempos(posted).length).toBe(3);
    } finally {
      useTransportStore.setState({ bpm });
      vi.unstubAllGlobals();
    }
  });

  it('a note that sounds goes into the effect when it is switched on, and back when it is off', async () => {
    const k = await kit({ pad: { [B]: { sound: 1 } }, group: { 1: { effectSend: 255 } } }, [tone(4)]);
    await k.on(B);
    const before = rms(k.play(0.3).left);
    expect(before).toBeGreaterThan(0.05);
    await k.set('master', 0, 'effects', 1 << (FX.delay - 1)); k.play(0.01);
    expect(rms(k.play(0.3).left)).toBeLessThan(before / 20);
    expect(rms(k.play(0.3).left)).toBeGreaterThan(before / 4);
    await k.set('master', 0, 'effects', 0); k.play(0.2);
    expect(dB(rms(k.play(0.3).left), before)).toBeCloseTo(0, 0);
  }, 60000);

  it('a pad plays at the key it is given: two keys at once, each let go by its own, and a loop of the song starts again', async () => {
    const k = await kit({ pad: { 0: { sound: 1, playMode: PLAY_MODE.key, release: 0 }, 1: { sound: 1, playMode: PLAY_MODE.loop } } }, [tone(4)]);
    const key = (type: 'noteOn' | 'noteOff', pad: number, pitch: number, song = false) =>
      k.send({ type, note: UP_ROUGH_TING_FIRST_NOTE + pad, pitch, velocity: 127, song });
    const hz = () => crossings(k.play(0.5).left) / 0.5;
    await key('noteOn', 0, 60); await key('noteOn', 0, 72); k.play(0.1);
    await key('noteOff', 0, 60); k.play(0.1);
    expect(hz() / 1000).toBeCloseTo(1, 1); // the octave stays
    await key('noteOff', 0, 72); k.play(0.1);
    expect(rms(k.play(0.1).left)).toBeLessThan(0.002);
    for (let pass = 0; pass < 2; pass++) { // from the hand the second one would switch the loop off
      await key('noteOn', 1, 72, true);
      expect(hz() / 1000, `pass ${pass}`).toBeCloseTo(1, 1);
    }
    await key('noteOff', 1, 72); k.play(0.1);
    expect(rms(k.play(0.1).left)).toBeLessThan(0.002);
  }, 60000);

  it('Keys on a loop: another key plays on at that key, the same key switches it off and on, also fitted to the tempo', async () => {
    for (const timeMode of [0, 1]) { // own speed; Tempo: 4 s at 120 BPM are two bars
      const k = await kit({ pad: { 0: { sound: 1, playMode: PLAY_MODE.loop, timeMode, sampleTempo: 12000 } }, master: { 0: { layerOut: CUT } } }, [tone(4)]);
      const press = (pitch: number) => k.send({ type: 'noteOn', note: UP_ROUGH_TING_FIRST_NOTE, pitch, velocity: 127 });
      const hz = () => { k.play(0.05); return crossings(k.play(0.5).left) / 0.5; };
      for (const [pitch, expected] of [[60, 500], [72, 1000], [67, 749], [48, 250]]) {
        await press(pitch);
        expect(Math.abs(hz() / expected - 1), `time mode ${timeMode}, key ${pitch}`).toBeLessThan(0.03);
      }
      await press(48); k.play(0.1);
      expect(rms(k.play(0.2).left), 'the same key: off').toBeLessThan(0.002);
      await press(72);
      expect(Math.abs(hz() / 1000 - 1), 'a key on a loop that is off: on').toBeLessThan(0.03);
    }
  }, 60000);

  it('a loop that waits for the bar takes another key and waits on; the same key calls it back', async () => {
    const loop = { sound: 1, playMode: PLAY_MODE.loop };
    const k = await kit({ pad: { 0: { ...loop, amplitude: 0 }, 1: loop } }, [tone(4)]);
    const press = (pad: number, pitch: number) => k.send({ type: 'noteOn', note: UP_ROUGH_TING_FIRST_NOTE + pad, pitch, velocity: 127 });
    await press(0, 60); k.play(0.2); // silent, gives the beat: a bar is 2 s
    await press(1, 60); await press(1, 72);
    k.play(2);
    expect(crossings(k.play(0.5).left) / 500).toBeCloseTo(1, 1);
    await press(1, 72); // off
    const other = await kit({ pad: { 0: { ...loop, amplitude: 0 }, 1: loop } }, [tone(4)]);
    const again = (pad: number, pitch: number) => other.send({ type: 'noteOn', note: UP_ROUGH_TING_FIRST_NOTE + pad, pitch, velocity: 127 });
    await again(0, 60); other.play(0.2);
    await again(1, 72); await again(1, 72);
    other.play(2);
    expect(rms(other.play(0.2).left)).toBeLessThan(0.002);
  }, 60000);

  it('the synth sends the Keys pad at the key of the hand, and lets a song note go at the key it began with', async () => {
    try {
      const { synth, posted } = await silentSynth({ keys: { on: 1, pad: 5 } });
      const notes = () => posted.splice(0).filter((m) => m.type.startsWith('note')).map((m) => [m.type, m.note, m.pitch, m.song]);
      notes();
      synth.triggerAttack('G4'); synth.triggerRelease('G4');
      expect(notes()).toEqual([['noteOn', 41, 67, true], ['noteOff', 41, 67, undefined]]);
      // Keys goes off while the key is down: its release still ends the note it began
      synth.triggerAttack('C4'); synth.applyConfig({}); synth.triggerRelease('C4');
      expect(notes()).toEqual([['noteOn', 41, 60, true], ['noteOff', 41, 60, undefined]]);
      synth.triggerAttack('G4'); synth.triggerRelease('G4');
      expect(notes()).toEqual([['noteOn', 67, undefined, undefined], ['noteOff', 67, undefined, undefined]]);
      // two channels hold the same pad at two keys: each release ends its own, and the hand, which holds nothing, ends none
      synth.songAttack('C2', undefined, 1, 60, 0); synth.songAttack('C2', undefined, 1, 64, 1);
      synth.triggerRelease('C2'); synth.releaseNote('C2', undefined, 1); synth.releaseNote('C2', undefined, 0);
      expect(notes().map((n) => n[2])).toEqual([60, 64, 64, 60]);
      synth.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a key of Keys on a loop pad sounds while it is held and ends when it is let go; a pad press runs on', async () => {
    const pad = { 5: { sound: 1, playMode: PLAY_MODE.loop } };
    const k = await kit({ pad }, [tone(0.5)]);
    try {
      const { synth, posted } = await silentSynth({ pad, keys: { on: 1, pad: 5 } });
      posted.length = 0;
      /** What the synth says goes to the real core. */
      const pass = async () => { for (const m of posted.splice(0)) if (m.type.startsWith('note')) await k.send(m); };
      const level = () => { k.play(0.3); return rms(k.play(0.2).left); };
      synth.triggerAttack('C4'); await pass();
      expect(level()).toBeGreaterThan(0.05);
      k.play(1); // past the end of the sound: it loops
      expect(level()).toBeGreaterThan(0.05);
      synth.triggerRelease('C4'); await pass();
      expect(level()).toBeLessThan(0.002);
      // the next key goes down before the one before it is up: only the last one ends the loop
      synth.triggerAttack('C4'); synth.triggerAttack('E4'); synth.triggerRelease('C4'); await pass();
      expect(level()).toBeGreaterThan(0.05);
      synth.triggerRelease('E4'); await pass();
      expect(level()).toBeLessThan(0.002);
      // Keys off: the pad is a switch, as before
      synth.applyConfig({ pad }); posted.length = 0;
      synth.triggerAttack('F2'); synth.triggerRelease('F2'); await pass();
      k.play(2.5); // it may wait for the bar
      expect(level()).toBeGreaterThan(0.05);
      synth.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  }, 60000);
});

const TING = { id: 7, name: 'ting', synthType: 'UpRoughTing', effects: [] } as unknown as InstrumentConfig;
/** The engine, the synth and the core in a row. The sound is 500 Hz at key 60 and 1000 Hz at key 72. */
async function ting(playMode: number, extra: UpRoughTingConfig = {}) {
  const pad = { sound: 1, playMode, release: 0 }, config: UpRoughTingConfig = { pad: { 0: pad, 5: pad }, ...extra };
  const k = await kit(config, [tone(8)]);
  const { synth, posted } = await silentSynth(config);
  vi.unstubAllGlobals();
  posted.length = 0;
  const engine = Object.assign(Object.create(ToneEngine.prototype) as object, {
    activeVoices: new Map(), channelMaxVoices: new Map(), channelLastNote: new Map(), channelSynthLanes: new Map(), instruments: new Map([[7 << 16, synth]]),
    instrumentSynthTypes: new Map(), retryingAttack: new Map(), getSafeTime: (t?: number) => t ?? 0, getInstrument: () => synth,
    createVoice: (channel: number, instrument: unknown, note: string) => ({ instrument, note, channel, nodes: {}, fadeoutStep: 0 }),
  }) as unknown as ToneEngine;
  Object.defineProperty(engine, '_channelCtx', { value: { activeVoices: new Map(), channelOutputs: new Map() } });
  Object.defineProperty(engine, '_laneCtx', { value: { lanes: new Map() } });
  return {
    synth,
    song: (channel: number, key?: number) => engine.triggerNote(7, 'C2', 0, 0, 1, TING, false, false, channel, undefined, undefined, 0, false, key),
    end: (channel: number) => engine.triggerNoteRelease(7, 'C2', 0, TING, channel),
    /** The frequency that sounds, 0 in silence, after what was sent has reached the core. */
    async heard(): Promise<number> {
      for (const m of posted.splice(0)) await k.send(m);
      k.play(0.2);
      const end = k.play(0.2).left;
      if (rms(end) < 0.002) return 0;
      return Math.round(crossings(end) / 0.2 / 100) * 100;
    },
  };
}
describe('a release of Up Rough Ting ends the note it belongs to', () => {
  it.each([[0, 1, 1000], [1, 0, 500]])('two channels on one pad: channel %i lets go first and channel %i plays on', async (first, second, left) => {
    const t = await ting(PLAY_MODE.key);
    t.song(0, 60); t.song(1, 72);
    await t.heard();
    t.end(first);
    expect(await t.heard()).toBe(left);
    t.end(second);
    expect(await t.heard()).toBe(0);
  }, 60000);

  it('a hand key of Keys leaves the song note of the pad with its number alone, and the song leaves the hand note', async () => {
    const t = await ting(PLAY_MODE.key, { keys: { on: 1, pad: 5 } });
    t.song(0, 72);
    t.synth.triggerAttack('C2'); // the hand: pad 6 at key 36
    await t.heard();
    t.synth.triggerRelease('C2');
    expect(await t.heard()).toBe(1000);
    t.synth.triggerAttack('C4');
    t.end(0);
    expect(await t.heard()).toBe(500);
    t.synth.triggerRelease('C4');
    expect(await t.heard()).toBe(0);
  }, 60000);

  it.each([['Key', PLAY_MODE.key], ['Legato', PLAY_MODE.legato], ['Loop', PLAY_MODE.loop]])('%s: a note that took the voice of another owner outlives the release of that one', async (_name, mode) => {
    const t = await ting(mode, { keys: { on: 1, pad: 0 } });
    t.synth.triggerAttack('C4');
    await t.heard();
    t.song(0, 60);
    t.synth.triggerRelease('C4');
    expect(await t.heard()).toBe(500);
    t.synth.triggerAttack('C4');
    t.end(0);
    expect(await t.heard()).toBe(500);
    t.synth.triggerRelease('C4');
    expect(await t.heard()).toBe(0);
  }, 60000);

  it('a loop started by hand plays on under a key of Keys on its pad, and the key ends with its release', async () => {
    const t = await ting(PLAY_MODE.loop, { keys: { on: 1, pad: 0 }, pad: { 0: { sound: 1, playMode: PLAY_MODE.loop, amplitude: 60 } } });
    const press = () => { t.synth.padAttack('C2'); t.synth.triggerRelease('C2'); };
    press();
    expect(await t.heard()).toBe(500);
    t.synth.triggerAttack('C6'); // two octaves up: more crossings
    expect(await t.heard()).not.toBe(500);
    t.synth.triggerRelease('C6');
    expect(await t.heard()).toBe(500);
    t.synth.triggerAttack('C5');
    await t.heard();
    press(); // the pad switches its loop off (Echo Out may ring), the key stays
    t.synth.triggerRelease('C5');
    t.synth.triggerRelease(); // Stop
    for (let i = 0; i < 40; i++) await t.heard();
    expect(await t.heard()).toBe(0);
  }, 60000);

  it('a second key of the same channel ends the first one, and a release that comes twice ends nothing more', async () => {
    const t = await ting(PLAY_MODE.key);
    t.song(0, 60);
    await t.heard();
    t.song(0, 72);
    expect(await t.heard()).toBe(1000);
    t.end(0); t.song(1, 72); t.end(0);
    expect(await t.heard()).toBe(1000);
  }, 60000);

  it('a channel that goes to another instrument ends its own note and not the notes of the others', async () => {
    const t = await ting(PLAY_MODE.key);
    t.song(0, 60); t.song(1, 72);
    await t.heard();
    const node = { dispose() {} };
    stopVoice({ instrument: t.synth, note: 'C2', channel: 0, nodes: { gain: node, filter: node, panner: node } } as unknown as VoiceState, 0);
    expect(await t.heard()).toBe(1000);
  }, 60000);
});
