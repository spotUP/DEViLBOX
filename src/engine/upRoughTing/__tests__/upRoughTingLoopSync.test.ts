/** Loop layers against the beat of the tracker, through the real worklet and wasm: when each hit comes out, in milliseconds. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { startWorklet } from '../../__tests__/workletHarness';
import { onSongRow, songRow, type SongRow } from '../../songClock';
import { UpRoughTingSynth, upRoughTingValues } from '../UpRoughTingSynth';
import { TING_LOOP_SLICES, tingValue } from '../upRoughTingKit';
import { useTransportStore } from '@/stores/useTransportStore';
import { UP_ROUGH_TING_FIRST_NOTE, UP_ROUGH_TING_PARAMS, type UpRoughTingConfig } from '../upRoughTingParams';

vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => ({ sampleRate: 48000, createGain: () => ({}) }),
}));
vi.mock('@engine/audio/loadOnce', () => ({ addWorkletModuleOnce: async () => {} }));
vi.mock('@engine/audio/workletKeepalive', () => ({ connectKeepalive: () => {} }));
vi.mock('@engine/audio/endWorklet', () => ({ endWorklet: () => {} }));

const RATE = 48000, FILE_RATE = 24000, BLOCK = 128, LIMIT_MS = 3;
const LOOP = 3, TEMPO = 1, BARS = 2, REVERSE = 3;
const TAPE_STOP = 1, CUT = 3; // Layer Out
const HIT = 0.03;
const clock = globalThis as { __workletClock?: number };

/** A loop of `beats` beats at its own tempo, with a short hit at each of `hits` (in beats), `late` seconds of silence in front. */
function loop(bpm: number, beats: number, hits: number[], late = 0): Int16Array {
  const pcm = new Int16Array(Math.round((beats * 60 / bpm + late) * FILE_RATE));
  for (const hit of hits) {
    const from = Math.round((hit * 60 / bpm + late) * FILE_RATE);
    for (let i = 0; i < HIT * FILE_RATE && from + i < pcm.length; i++) pcm[from + i] = Math.round(26000 * Math.cos((2 * Math.PI * 1000 * i) / FILE_RATE));
  }
  return pcm;
}
const pad = (sound: number, bpm: number, more: Record<string, number> = {}): Record<string, number> =>
  ({ sound, playMode: LOOP, timeMode: TEMPO, sampleTempo: bpm * 100, ...more });

async function rig(config: UpRoughTingConfig, sounds: Int16Array[]) {
  clock.__workletClock = 0;
  const { proc, send, posted } = await startWorklet('up-rough-ting', 'UpRoughTing', undefined, undefined, true);
  expect(posted.map((m) => [m.type, m.message])).toEqual([['ready', undefined]]);
  await send({ type: 'set', values: upRoughTingValues(config) });
  await send({ type: 'sounds', sounds: sounds.map((pcm, i) => ({ number: i + 1, rate: FILE_RATE, channels: 1, pcm })) });
  const heard: number[] = [];
  let blocks = 0, song: { next: number; row: number; bpm: number; swing: number } | null = null;
  const now = () => (blocks * BLOCK) / RATE;
  const r = {
    posted, send, heard, now,
    /** The tracker starts on a bar at `at`: four rows a beat, told 0.1 s ahead as the replayer does. */
    start: (at: number, bpm = 120, swing = 0) => { song = { next: at, row: 0, bpm, swing }; },
    tempo: (bpm: number) => { song!.bpm = bpm; },
    stop: async () => { song = null; await send({ type: 'allNotesOff', loops: true }); },
    async until(seconds: number) {
      while (now() < seconds) {
        clock.__workletClock = now();
        while (song && song.next < now() + 0.1) {
          const { row, bpm, swing } = song, late = row % 2 ? swing : 0;
          await send({ type: 'clock', time: song.next + late, beat: (row % 16) / 4, sure: row % 4 === 0, bpm, beatsPerBar: 4 });
          song.next += 15 / bpm; song.row++;
        }
        const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
        proc.process([], [out]);
        for (const v of out[0]) heard.push(v);
        blocks++;
      }
    },
    press: (n: number) => send({ type: 'noteOn', note: UP_ROUGH_TING_FIRST_NOTE + n, velocity: 127 }),
    note: (n: number, time?: number) => send({ type: 'noteOn', note: UP_ROUGH_TING_FIRST_NOTE + n, velocity: 127, song: true, time }),
    set: (index: number, key: string, value: number) =>
      send({ type: 'set', values: [[0, index, UP_ROUGH_TING_PARAMS.pad.findIndex((p) => p.key === key), value]] }),
    waiting: () => (posted.filter((m) => m.type === 'waiting').at(-1) as { groups?: number[] } | undefined)?.groups,
    /** The seconds at which a hit starts, after at least 60 ms of nothing. */
    hits(from = 0, to = now()): number[] {
      const at: number[] = [];
      let quiet = RATE;
      for (let i = Math.round(from * RATE); i < Math.min(heard.length, to * RATE); i++) {
        if (Math.abs(heard[i]) > 0.03) { if (quiet > 0.06 * RATE) at.push(i / RATE); quiet = 0; } else quiet++;
      }
      return at;
    },
  };
  return r;
}
/** The way from each expected time to the nearest hit, the worst one in ms. */
const worst = (hits: number[], expected: number[]): number =>
  Math.max(...expected.map((t) => Math.min(...hits.map((h) => Math.abs(h - t) * 1000), 9999)));
const every = (from: number, step: number, count: number): number[] => Array.from({ length: count }, (_, i) => from + i * step);

describe('Up Rough Ting, loop layers and the beat', () => {
  beforeEach(() => useTransportStore.setState({ bpm: 120, speed: 6, timeSignature: [4, 4] }));
  afterEach(() => { delete clock.__workletClock; vi.unstubAllGlobals(); });

  it('four loops of different tempo and length, pressed anywhere, land on every beat for 32 bars', async () => {
    // Each layer hits on a beat of its own, so a hit names its layer
    const k = await rig({ pad: { 0: pad(1, 90), 1: pad(2, 128), 2: pad(3, 140), 3: pad(4, 75) } },
      [loop(90, 4, [0]), loop(128, 8, [1, 5]), loop(140, 4, [2]), loop(75, 16, [3, 7, 11, 15])]);
    k.start(0.2137);
    await k.until(0.5); await k.press(0);
    await k.until(0.93); await k.press(1); await k.press(3);
    await k.until(1.71); await k.press(2);
    await k.until(2.2);
    expect(k.hits()).toEqual([]); // nothing before the bar
    const bar1 = 2.2137;
    await k.until(bar1 + 32 * 2 + 0.05);
    const hits = k.hits(), off = every(bar1, 0.5, 128).map((t) => worst(hits, [t]));
    for (let layer = 0; layer < 4; layer++) {
      const own = off.filter((_, i) => i % 4 === layer);
      console.log(`layer ${layer + 1}: worst ${Math.max(...own).toFixed(2)} ms, first bar ${own[0].toFixed(2)}, bar 32 ${own[31].toFixed(2)}`);
      expect(Math.max(...own), `layer ${layer + 1}`).toBeLessThan(LIMIT_MS);
    }
    expect(hits.length).toBe(129);
  }, 120000);

  it('song stopped: the first loop starts at once and gives the beat, the next waits for its bar and blinks, a second press takes it back', async () => {
    const k = await rig({ pad: { 0: pad(1, 90), 13: pad(2, 140) } }, [loop(90, 4, [0]), loop(140, 4, [2])]);
    await k.until(0.3); await k.press(0);
    await k.until(0.9); await k.press(13); await k.until(1);
    expect(k.waiting()).toEqual([0, 2, 0, 0]);
    await k.press(13); await k.until(1.1);
    expect(k.waiting()).toEqual([0, 0, 0, 0]);
    await k.press(13);
    await k.until(6.4);
    expect(k.waiting()).toEqual([0, 0, 0, 0]);
    const hits = k.hits();
    expect(worst(hits, [0.3, 2.3, 3.3, 4.3, 5.3, 6.3])).toBeLessThan(LIMIT_MS);
    expect(hits.length).toBe(6);
  }, 60000);

  it('Play takes the loops that run to the bar of the song, Stop leaves them running, all off ends them', async () => {
    const k = await rig({ pad: { 0: pad(1, 90) } }, [loop(90, 4, [0])]);
    await k.press(0);
    await k.until(2.9);
    k.start(3.05);
    await k.until(9);
    expect(worst(k.hits(3.2), [5.05, 7.05])).toBeLessThan(LIMIT_MS);
    await k.until(9.5); await k.stop();
    await k.until(13.2);
    expect(worst(k.hits(9.6), [11.05, 13.05])).toBeLessThan(LIMIT_MS);
    await k.send({ type: 'allNotesOff' });
    await k.until(15.5);
    expect(k.hits(13.3)).toEqual([]);
  }, 60000);

  it('a change of tempo and swung rows leave every layer on the beat', async () => {
    const k = await rig({ pad: { 0: pad(1, 90), 1: pad(2, 140) } }, [loop(90, 4, [0]), loop(140, 4, [2])]);
    k.start(0, 120, 0.02);
    await k.press(0); await k.press(1);
    await k.until(5.95); // the rows up to 6.0 are told
    expect(worst(k.hits(), [2, 3, 4, 5])).toBeLessThan(LIMIT_MS);
    k.tempo(100);
    const change = 6.125; // the first row told at the new tempo comes one old row after the last
    await k.until(16);
    // beats after the change: 6.125 is a quarter of a beat into the bar
    const beat = (n: number) => change + (n - 0.25) * 0.6;
    expect(worst(k.hits(), [beat(2), beat(4), beat(6), beat(8), beat(10), beat(12)])).toBeLessThan(LIMIT_MS);
  }, 60000);

  it('a loop switched off and on keeps its place', async () => {
    // Layer Out on Cut: the loop is silent at once, which is what the empty window below measures
    const k = await rig({ pad: { 0: pad(1, 90) }, master: { 0: { layerOut: 3 } } }, [loop(90, 4, [0, 1, 2, 3])]);
    k.start(0);
    await k.press(0);
    await k.until(4.2); await k.press(0);
    await k.until(5.2); await k.press(0);
    await k.until(8.7);
    expect(k.hits(4.3, 5.1)).toEqual([]);
    expect(worst(k.hits(5.2), every(5.5, 0.5, 7))).toBeLessThan(LIMIT_MS);
  }, 60000);

  it('by slices, by bars and in reverse a loop is as long as its bars', async () => {
    const k = await rig({ pad: {
      0: pad(1, 90, { slices: 4 }), 1: pad(2, 100, { timeMode: BARS, bars: 2 }), 2: pad(3, 150, { timeMode: REVERSE }),
    } }, [loop(90, 4, [0]), loop(100, 4, [0.25]), loop(150, 4, [3])]);
    k.start(0);
    await k.press(0); await k.press(1); await k.press(2); // on the bar itself: they start with it
    await k.until(18.6);
    const hits = k.hits();
    expect(worst(hits, every(0, 2, 9)), 'slices').toBeLessThan(LIMIT_MS);
    expect(worst(hits, every(0.25, 4, 5)), 'bars: a quarter of a beat of four is half a beat of eight').toBeLessThan(LIMIT_MS);
    // the hit of 30 ms at beat 3 ends 0.4 s - 30 ms before the end, stretched from 150 to 120
    expect(worst(hits, every((0.4 - HIT) * 1.25, 2, 9)), 'reverse').toBeLessThan(LIMIT_MS);
  }, 60000);

  it('the 8 slices of a new Loop pad stay on the beat when Pitch is turned', async () => {
    for (const pitch of [-500, 300]) {
      const k = await rig({ pad: { 0: pad(1, 90, { slices: TING_LOOP_SLICES, pitch }) } }, [loop(90, 4, [0, 1, 2, 3])]);
      k.start(0);
      await k.press(0);
      await k.until(8.6);
      expect(worst(k.hits(), every(0, 0.5, 17)), `pitch ${pitch}`).toBeLessThan(LIMIT_MS);
    }
  }, 60000);

  it('a slice that is over before its time brings no early hit, pitched up or in a slower song', async () => {
    for (const [bpm, pitch] of [[120, 700], [120, 100], [140, 0]]) {
      const k = await rig({ pad: { 0: pad(1, bpm, { slices: TING_LOOP_SLICES, pitch }) } }, [loop(bpm, 4, [0, 1, 2, 3])]);
      k.start(0);
      await k.press(0);
      await k.until(8.6);
      const hits = k.hits();
      expect(worst(hits, every(0, 0.5, 18)), `${bpm} BPM, pitch ${pitch}`).toBeLessThan(LIMIT_MS);
      expect(hits.length, `${bpm} BPM, pitch ${pitch}`).toBe(18); // the last one at 8.5 s
    }
  }, 60000);

  it('silence in front of the first hit does not make a loop late', async () => {
    const k = await rig({ pad: { 0: pad(1, 90) } }, [loop(90, 4, [0], 0.018)]);
    k.start(0);
    await k.press(0);
    await k.until(12.2);
    expect(worst(k.hits(), every(2, 2, 6))).toBeLessThan(LIMIT_MS);
  }, 60000);

  it('a loop cut to its beats keeps the late first hit it was played with', async () => {
    const k = await rig({ pad: { 0: pad(1, 90) } }, [loop(90, 4, [0.03])]);
    k.start(0);
    await k.press(0);
    await k.until(12.2);
    // 20 ms at 90 BPM are 15 ms at 120
    expect(worst(k.hits(), every(2.015, 2, 6))).toBeLessThan(LIMIT_MS);
  }, 60000);

  it.each([
    ['by bars', loop(90, 4, [0.03]), { timeMode: BARS, bars: 1 }],
    ['when its file ends 12 ms before its last beat', loop(90, 4, [0.03]).slice(0, -0.012 * FILE_RATE), {}],
  ])('a loop keeps the late first hit it was played with %s', async (_, pcm, more) => {
    const k = await rig({ pad: { 0: pad(1, 90, more) } }, [pcm]);
    k.start(0);
    await k.press(0);
    await k.until(12.2);
    expect(worst(k.hits(), every(2.015, 2, 6))).toBeLessThan(LIMIT_MS);
  }, 60000);

  it('a note of the song and a one-shot start at once, inside the audio block', async () => {
    const k = await rig({ pad: { 0: pad(1, 90), 1: { sound: 2 } } }, [loop(90, 4, [0]), loop(120, 1, [0])]);
    k.start(0);
    await k.until(0.6); await k.note(0, 0.7013);
    await k.until(1.1); await k.press(1);
    await k.until(1.5);
    expect(worst(k.hits(), [0.7013])).toBeLessThan(LIMIT_MS);
    expect(worst(k.hits(1), [1.1])).toBeLessThan(2 * (BLOCK / RATE) * 1000);
  }, 60000);

  it('shows a tempo for a loop whose file gives none, near the tempo of the song, and never over a value the user set', () => {
    const pcm = Buffer.from(loop(95, 8, [0]).buffer).toString('base64');
    const config: UpRoughTingConfig = { pad: { 0: { sound: 1, playMode: LOOP }, 1: { sound: 1 }, 2: pad(1, 80, { timeMode: 0 }) }, sounds: [{ number: 1, name: 'a', rate: FILE_RATE, channels: 1, pcm }] };
    const shown = (n: number) => [tingValue(config, 'pad', n, 'timeMode'), Math.round(tingValue(config, 'pad', n, 'sampleTempo') / 100)];
    expect([shown(0), shown(1), shown(2)]).toEqual([[TEMPO, 95], [0, 120], [0, 80]]);
    const id = UP_ROUGH_TING_PARAMS.pad.findIndex((p) => p.key === 'timeMode');
    expect(upRoughTingValues(config).filter((v) => v[0] === 0 && v[1] < 3 && v[2] === id).map((v) => v[3])).toEqual([TEMPO, 0, 0]);
  });

  it('counts the beat of the song in ticks, through a change of speed', () => {
    const rows: SongRow[] = [], off = onSongRow((r) => rows.push(r));
    songRow(0, 1); songRow(1, 1.1);
    useTransportStore.setState({ speed: 3 });
    for (let row = 2; row < 6; row++) songRow(row, 1 + row / 10);
    off(); songRow(6, 2);
    expect(rows.map((r) => r.beat)).toEqual([0, 0.25, 0.375, 0.5, 0.625, 0.75]);
    expect(rows.map((r) => r.sure)).toEqual([true, false, false, false, false, false]);
  });

  it('tells the tempo the beats really have, when the song alternates its speed', () => {
    useTransportStore.setState({ bpm: 125, speed: 12 });
    const rows: SongRow[] = [], off = onSongRow((r) => rows.push(r));
    let time = 50;
    const play = (count: number, second: number): void => {
      for (let i = 0; i < count; i++) { songRow(i % 64, time + Math.sin(i * 7) * 0.004); time += i % 2 ? second : 0.24; }
    };
    play(130, 0.14); // rows of 12 and 7 ticks, told up to 4 ms early or late, through the end of a pattern
    expect(rows[0].bpm).toBe(125);
    for (const r of rows.slice(4)) expect(r.bpm).toBeCloseTo(60 / 0.38, 6);
    time += 9; rows.length = 0; // Stop, then Play of a song with even rows
    play(130, 0.24);
    expect(new Set(rows.map((r) => r.bpm))).toEqual(new Set([125]));
    off();
  });

  it('a sound added to the kit leaves a running loop alone; the whole kit again ends it', async () => {
    const beat = loop(120, 4, [0, 1, 2, 3]), more = { number: 9, rate: FILE_RATE, channels: 1, pcm: loop(120, 1, [0]) };
    const r = await rig({ pad: { 0: pad(1, 120) } }, [beat]);
    await r.press(0);
    await r.until(1);
    await r.send({ type: 'sounds', added: true, sounds: [more] });
    await r.until(4);
    expect(r.hits(1.1, 4).length).toBeGreaterThanOrEqual(5);
    await r.send({ type: 'sounds', sounds: [{ ...more, number: 1, pcm: beat }, more] });
    await r.until(6);
    expect(r.hits(4.1, 6)).toEqual([]);
  });

  it('a loop switched off with Tape Stop before it began does not stop the instrument when the whole kit comes again', async () => {
    const pcm = loop(120, 4, [0, 1, 2, 3]);
    const r = await rig({ pad: { 0: pad(1, 120) }, master: { 0: { layerOut: TAPE_STOP } } }, [pcm]);
    await r.press(0);
    await r.press(0);
    await r.send({ type: 'sounds', sounds: [{ number: 1, rate: FILE_RATE, channels: 1, pcm }] });
    await r.until(0.5); // was a division by zero in the core
    await r.press(0);
    await r.until(3);
    expect(r.hits(0.5, 3).length).toBeGreaterThanOrEqual(3);
  });

  it('a press without a key silences a loop that the song plays at another key; a press with another key moves a loop of the hand', async () => {
    const r = await rig({ pad: { 0: pad(1, 120) }, master: { 0: { layerOut: CUT } } }, [loop(120, 4, [0, 1, 2, 3])]);
    await r.send({ type: 'noteOn', note: UP_ROUGH_TING_FIRST_NOTE, pitch: 65, velocity: 127, song: true });
    await r.until(1.2);
    expect(r.hits(0, 1.2).length).toBeGreaterThanOrEqual(2);
    await r.press(0);
    await r.until(4);
    expect(r.hits(1.3, 4)).toEqual([]);
    await r.press(0);
    await r.until(6);
    await r.send({ type: 'noteOn', note: UP_ROUGH_TING_FIRST_NOTE, pitch: 65, velocity: 127 });
    await r.until(8);
    expect(r.hits(6.1, 8).length).toBeGreaterThanOrEqual(3);
  });

  it('the synth sends one new sound alone, a new kit whole, and the whole kit when the memory is full', async () => {
    const posted: { type: string; added?: boolean; sounds?: { number: number }[] }[] = [];
    const port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (m: { type: string }) => { posted.push(m); } };
    vi.stubGlobal('AudioWorkletNode', class { port = port; connect() {} });
    vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0), text: async () => '' }));
    const sound = (number: number, name = 'a') => ({ number, name, rate: 22050, channels: 1 as const, pcm: btoa(name.repeat(4)) });
    const synth = new UpRoughTingSynth({ sounds: [sound(1), sound(2)] });
    const sent = () => posted.splice(0).filter((m) => m.type === 'sounds').map((m) => [!!m.added, m.sounds!.map((s) => s.number)]);
    try {
      await synth.ensureInitialized();
      port.onmessage!({ data: { type: 'ready' } });
      expect(sent()).toEqual([[false, [1, 2]]]);
      synth.applyConfig({ sounds: [sound(1), sound(3)] });
      expect(sent()).toEqual([[true, [3]]]);
      synth.applyConfig({ sounds: [sound(1), sound(2)] }); // the core still has it
      expect(sent()).toEqual([]);
      synth.applyConfig({ sounds: [sound(1, 'b'), sound(2)] }); // another sound under a number in use
      expect(sent()).toEqual([[false, [1, 2]]]);
      synth.applyConfig({ sounds: [sound(4), sound(5)] });
      expect(sent()).toEqual([[false, [4, 5]]]);
      synth.applyConfig({ sounds: [sound(4), sound(5), sound(6)] });
      port.onmessage!({ data: { type: 'soundsMissing', numbers: [6], added: true } });
      expect(sent()).toEqual([[true, [6]], [false, [4, 5, 6]]]);
    } finally { synth.dispose(); }
  });

  it('Stop leaves the loops of the hand, Stop again ends them, Play in between does not', async () => {
    const posted: { type: string; loops?: boolean }[] = [];
    const port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (m: { type: string }) => { posted.push(m); } };
    vi.stubGlobal('AudioWorkletNode', class { port = port; connect() {} });
    vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0), text: async () => '' }));
    const synth = new UpRoughTingSynth({});
    await synth.ensureInitialized();
    port.onmessage!({ data: { type: 'ready' } });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    try {
      const all = () => posted.filter((m) => m.type === 'allNotesOff').map((m) => !!m.loops);
      songRow(0, 0);
      synth.triggerRelease(); synth.triggerRelease(); vi.advanceTimersByTime(1000);
      expect(all()).toEqual([true, true]);
      synth.triggerRelease(); vi.advanceTimersByTime(60); songRow(0, 1); vi.advanceTimersByTime(1000); // Play
      expect(all()).toEqual([true, true, true]);
      synth.triggerRelease(); vi.advanceTimersByTime(1000);
      synth.triggerRelease(); vi.advanceTimersByTime(1000);
      expect(all()).toEqual([true, true, true, true, true, false]);
    } finally { synth.dispose(); vi.useRealTimers(); }
  });
});
