/**
 * Every control of Up Rough Ting changes the sound, through the real worklet and wasm, in a situation where it should.
 * A control on a SILENT list must change nothing. Each test prints the smallest difference between two of its values:
 * the level of (a - b) against the louder of a and b, so 0 dB is another sound and -100 dB is the same one.
 */
import { afterAll, describe, it, expect, vi } from 'vitest';
import { startWorklet } from '../../__tests__/workletHarness';
import { upRoughTingValues } from '../UpRoughTingSynth';
import { UP_ROUGH_TING_FIRST_NOTE, UP_ROUGH_TING_PARAMS, UP_ROUGH_TING_SILENT, type UpRoughTingConfig, type UpRoughTingSound } from '../upRoughTingParams';
import {
  TING_VOICE_EFFECTS, TING_VOICE_PARAMS, TING_VOICE_SILENT, tingVoiceSlots, tingVoiceState, tingVoiceValue, withTingVoiceEffect,
  withTingVoicePresetNumber, withTingVoiceRowValue, withTingVoiceTarget, withTingVoiceValue,
} from '../upRoughTingVoice';
import type { TingPreset } from '../upRoughTingPacks';

vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => ({ sampleRate: 48000, createGain: () => ({}) }),
}));

const RATE = 48000, TONE = 24000, U = 10000;
/** Less than this between two values is a control that nobody hears. */
const HEARD = -40;

/** Hits with noise over a rising tone that fades: no part of it is like another, backwards it is another sound. */
function hits(seconds: number, rate = TONE, low = 200, seed = 1): Float32Array {
  let noise = seed, phase = 0;
  return Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => {
    const t = i / rate;
    noise = (Math.imul(noise, 1103515245) + 12345) & 0x7fffffff;
    phase += (2 * Math.PI * low * 2 ** (3 * t / seconds)) / rate;
    return (0.4 * Math.sin(phase) + 0.25 * (noise / 0x40000000 - 1)) * Math.exp(-15 * (t % 0.125)) * (1 - 0.6 * t / seconds);
  });
}
const sound = (number: number, wave: Float32Array): UpRoughTingSound =>
  ({ number, name: `Test ${number}`, rate: TONE, channels: 1, pcm: Buffer.from(Int16Array.from(wave, (v) => Math.round(v * 30000)).buffer).toString('base64') });
const SOUNDS = [sound(1, hits(1)), sound(2, hits(1, TONE, 330, 7))];
const pcmOf = (s: UpRoughTingSound): Int16Array => { const b = Buffer.from(s.pcm, 'base64'); return new Int16Array(new Uint8Array(b).buffer); };

async function start(config: UpRoughTingConfig) {
  const { proc, send, posted } = await startWorklet('up-rough-ting', 'UpRoughTing');
  expect(posted.map((m) => [m.type, m.message])).toEqual([['ready', undefined]]);
  const set = async (c: UpRoughTingConfig) => {
    await send({ type: 'set', values: upRoughTingValues(c) });
    await send({ type: 'voice', ...tingVoiceState(c) });
  };
  await set(config);
  await send({ type: 'sounds', sounds: SOUNDS.map((s) => ({ ...s, pcm: pcmOf(s) })) });
  await send({ type: 'voiceSlots', slots: tingVoiceSlots({ ...config, sounds: SOUNDS }).map(({ sound: s, ...slot }) => ({ ...slot, rate: TONE, channels: 1, pcm: s ? pcmOf(s) : new Int16Array(0) })) });
  const heard: number[] = [];
  let at = 0;
  const play = (seconds: number, mic?: readonly Float32Array[]) => {
    for (let i = 0; i < (seconds * RATE) / 128; i++, at += 128) {
      const out = [new Float32Array(128), new Float32Array(128)];
      proc.process(mic ? [mic.map((m) => m.slice(at, at + 128))] : [], [out]);
      heard.push(...out[0], ...out[1]);
    }
  };
  return {
    heard, play, set, send,
    on: (pad = 0, more: { velocity?: number; pitch?: number } = {}) => send({ type: 'noteOn', note: UP_ROUGH_TING_FIRST_NOTE + pad, velocity: 127, ...more }),
    off: (pad = 0) => send({ type: 'noteOff', note: UP_ROUGH_TING_FIRST_NOTE + pad }),
  };
}
type Kit = Awaited<ReturnType<typeof start>>;
type Act = (k: Kit, config: UpRoughTingConfig) => Promise<void>;
const render = async (config: UpRoughTingConfig, act: Act): Promise<number[]> => { const k = await start(config); await act(k, config); return k.heard; };

const rms = (x: number[]) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
const apart = (a: number[], b: number[]): number =>
  Math.max(-200, 20 * Math.log10(rms(a.map((v, i) => v - b[i])) / Math.max(rms(a), rms(b), 1e-9)));
/** The smallest difference between any two of the renders. */
const closest = (all: number[][]): number => Math.min(...all.flatMap((a, i) => all.slice(i + 1).map((b) => apart(a, b))));
const lines: string[] = [];
const note = (name: string, db: number, more = '') => { lines.push(`${name}\t${db.toFixed(1)}${more}`); return db; };
afterAll(() => console.log(`CONTROLS\n${lines.join('\n')}`));

/* ---- pads, groups, main ---- */

type Values = Record<string, number>;
const kit = (pad: Values = {}, group: Values = {}, master: Values = {}): UpRoughTingConfig =>
  ({ pad: { 0: { sound: 1, ...pad } }, group: { 0: group }, master: { 0: { layerOut: 3, ...master } } });
const tap: Act = async (k) => { k.play(0.02); await k.on(); k.play(0.8); };
const key: Act = async (k) => { await k.on(); k.play(0.2); await k.off(); k.play(0.4); };
const pitched: Act = async (k) => { await k.on(0, { pitch: 67 }); k.play(0.5); };
const soft: Act = async (k) => { await k.on(0, { velocity: 50 }); k.play(0.5); };
const long: Act = async (k) => { await k.on(); k.play(2); };
const twoPads: Act = async (k) => { await k.on(0); k.play(0.2); await k.on(1); k.play(0.5); };
/** Two keys, the second while the first is held, then up, then a while: every play mode does something else. */
const keys: Act = async (k) => {
  await k.on(0, { pitch: 60 }); k.play(0.2); await k.on(0, { pitch: 64 }); k.play(0.2); await k.off(); k.play(1);
};
const loopOffByHand: Act = async (k) => { await k.on(); k.play(0.6); await k.on(); k.play(1.5); };

const wet = (kind: number, more: Values = {}) => kit({}, { effectSend: 255 }, { effects: 1 << (kind - 1), ...more });
type Scene = [config: UpRoughTingConfig, act: Act, values: number[]];
const effectScene = (kind: number, more?: Values): Scene => [wet(kind, more), tap, [0, 128, 255]];

const SCENES: Record<string, Scene> = {
  'pad.sound': [kit(), tap, [0, 1, 2]],
  'pad.amplitude': [kit(), tap, [30, 100, 200]],
  'pad.pitch': [kit(), tap, [-700, 0, 300]],
  'pad.playMode': [kit({ release: 60 }), keys, [0, 1, 2, 3]],
  'pad.pan': [kit(), tap, [-16, 0, 16]],
  'pad.trimStart': [kit(), tap, [0, 3000, 12000]],
  'pad.trimLength': [kit(), tap, [0, 3000, 12000]],
  'pad.attack': [kit(), tap, [0, 100, 200]],
  'pad.release': [kit({ playMode: 1 }), key, [0, 100, 255]],
  'pad.timeMode': [kit({ sampleTempo: 9000 }), long, [0, 1, 2, 3]],
  'pad.sampleTempo': [kit({ timeMode: 1 }), tap, [8000, 10000, 12000]],
  'pad.bars': [kit({ timeMode: 2 }), long, [1, 2, 4]],
  'pad.slices': [kit({ timeMode: 1, sampleTempo: 9000 }), tap, [0, 8, 16]],
  'pad.rootNote': [kit(), pitched, [48, 60, 67]],
  'pad.muteGroup': [{ ...kit(), pad: { 0: { sound: 1 }, 1: { sound: 2, muteGroup: 1 } } }, twoPads, [0, 1]],
  'pad.source': [kit(), tap, [0, 1]],
  'group.level': [kit(), tap, [100, 180, 255]],
  'group.pitch': [kit(), tap, [-700, 0, 300]],
  'group.effectSend': [wet(2), tap, [0, 100, 255]],
  'group.attack': [kit(), tap, [0, 100, 200]],
  'group.release': [kit({ playMode: 1 }), key, [0, 100, 255]],
  'group.pan': [kit(), tap, [-128, 0, 127]],
  'group.tune': [kit(), tap, [-100, 0, 100]],
  'group.velocity': [kit(), soft, [0, 128, 255]],
  'master.volume': [kit(), tap, [100, 180, 255]],
  'master.tempo': [kit({ timeMode: 1 }), tap, [9000, 12000, 15000]],
  'master.effect': [kit({}, { effectSend: 255 }), tap, [0, 1, 2, 3, 4, 5, 6, 7]],
  'master.effects': [kit({}, { effectSend: 255 }), tap, [0, 1, 2, 4, 8, 16, 32, 64, 127]],
  'master.delayTime': effectScene(1),
  'master.delayFeedback': effectScene(1),
  'master.reverbSize': effectScene(2),
  'master.reverbColour': effectScene(2),
  'master.distortionDrive': effectScene(3),
  'master.distortionColour': effectScene(3),
  'master.chorusRate': effectScene(4),
  'master.chorusFeedback': effectScene(4),
  'master.filterCutoff': effectScene(5),
  'master.filterResonance': effectScene(5, { filterCutoff: 60 }),
  'master.compressorDrive': effectScene(6),
  'master.compressorSpeed': effectScene(6, { compressorDrive: 220 }),
  'master.phaserRate': effectScene(7),
  'master.phaserFeedback': effectScene(7),
  'master.layerOut': [kit({ playMode: 3 }), loopOffByHand, [0, 1, 2, 3]],
};
const change = (config: UpRoughTingConfig, name: string, value: number): UpRoughTingConfig => {
  const [block, param] = name.split('.') as ['pad' | 'group' | 'master', string];
  return { ...config, [block]: { ...config[block], 0: { ...config[block]?.[0], [param]: value } } };
};
/** Not sound at all: which group control the fader of the front moves. */
const FRONT_ONLY = 'group.faderTarget';
const NAMES = (['pad', 'group', 'master'] as const).flatMap((b) => UP_ROUGH_TING_PARAMS[b].map((p) => `${b}.${p.key}`));
/** On the silent list by mistake: Source on Synth takes the sound of the pad away (ur_kit.c, ur_key_on). */
const LISTED_BUT_HEARD = ['pad.source'];
const silent = (name: string) => UP_ROUGH_TING_SILENT.has(name) || name === FRONT_ONLY;

/** A loop in time, a pad of another group with an effect on it, and a soft key: whatever a silent control could touch is there. */
const BUSY: UpRoughTingConfig = {
  pad: { 0: { sound: 1, playMode: 3, timeMode: 1, sampleTempo: 10000 }, 12: { sound: 2, playMode: 1, release: 90 } },
  group: { 0: { effectSend: 120 }, 1: { effectSend: 255 } }, master: { 0: { effects: 127 } },
};
const busy: Act = async (k) => {
  k.play(0.02); await k.on(0); k.play(0.3); await k.on(12, { velocity: 60, pitch: 65 }); k.play(0.3); await k.off(12); k.play(0.3); await k.on(0); k.play(0.6);
};

describe('Up Rough Ting: every control is heard', () => {
  it('renders the same twice, and has a situation for each control', async () => {
    const [a, b] = [await render(BUSY, busy), await render(BUSY, busy)];
    expect(rms(a)).toBeGreaterThan(0.01);
    expect(a).toEqual(b);
    expect(NAMES.filter((n) => !silent(n) && !SCENES[n])).toEqual([]);
  }, 60000);

  it.each(NAMES.filter((n) => !silent(n)))('%s', async (name) => {
    const [config, act, values] = SCENES[name], all: number[][] = [];
    for (const v of values) all.push(await render(change(config, name, v), act));
    expect(Math.max(...all.map(rms))).toBeGreaterThan(0.005);
    expect(note(name, closest(all))).toBeGreaterThan(HEARD);
  }, 60000);

  it.each(NAMES.filter(silent))('%s is on the silent list and changes nothing', async (name) => {
    const [block, param] = name.split('.') as ['pad' | 'group' | 'master', string], { min, max, def } = UP_ROUGH_TING_PARAMS[block].find((p) => p.key === param)!;
    const plain = await render(BUSY, busy);
    let most = -200;
    for (const v of new Set([min, max, Math.round((min + max) / 2)])) if (v !== def) most = Math.max(most, apart(plain, await render(change(BUSY, name, v), busy)));
    note(name, most, '\tsilent list');
    if (LISTED_BUT_HEARD.includes(name)) expect(most).toBeGreaterThan(HEARD);
    else expect(most).toBe(-200);
  }, 60000);
});

/* ---- a loop: what is set before the pad is pressed, and what is turned while it plays ---- */

const LOOPS: Record<string, UpRoughTingConfig> = {
  'loop in time': kit({ playMode: 3, timeMode: 1, sampleTempo: 10000 }, { effectSend: 128 }, { effects: 2 }),
  'loop in time, sliced': kit({ playMode: 3, timeMode: 1, sampleTempo: 10000, slices: 8 }, { effectSend: 128 }, { effects: 2 }),
  'loop, time off': kit({ playMode: 3, timeMode: 0 }, { effectSend: 128 }, { effects: 2 }),
};
const LOOP_PARAMS = NAMES.filter((n) => !silent(n) && !/^master\.(delay|dist|chorus|filter|comp|phaser|effect$|layerOut)|muteGroup/.test(n));
/** Never heard on a loop pressed at full velocity without a key: a loop ends by Layer Out, not by its release, and plays at its root. */
const NEVER = ['pad.release', 'pad.rootNote', 'group.release', 'group.velocity'];
/** A fitted loop without slices has the pitch of its tempo. */
const NO_PITCH = ['pad.pitch', 'group.pitch', 'group.tune'];
/** The start of a note, over when the control turns. */
const START = ['pad.attack', 'group.attack'];
const OTHER_TIME_MODE = ['pad.sampleTempo', 'pad.slices', 'master.tempo'];
/** Taken at the next press only, and the next press switches the loop off: two presses. */
const LATE = ['pad.sound', 'pad.trimStart', 'pad.trimLength'];
const DEAD_BEFORE: Record<string, string[]> = {
  'loop in time': [...NEVER, ...NO_PITCH, 'pad.bars'],
  'loop in time, sliced': [...NEVER, 'pad.bars'],
  'loop, time off': [...NEVER, ...OTHER_TIME_MODE, 'pad.bars'],
};
/** Root Note turned under a loop moves its pitch, although the next press plays at the new root: see the report. */
const MOVES_ROOT = true;
const deadTurned = (situation: string): string[] => [
  ...DEAD_BEFORE[situation].filter((n) => !MOVES_ROOT || n !== 'pad.rootNote'), ...START, ...LATE, ...(situation === 'loop, time off' ? ['pad.playMode'] : []),
];

describe('Up Rough Ting: the controls of a loop', () => {
  const dead = async (situation: string, when: string, act: (to: UpRoughTingConfig) => [UpRoughTingConfig, Act]): Promise<string[]> => {
    const config = LOOPS[situation], plain = await render(...act(config)), none: string[] = [];
    for (const name of LOOP_PARAMS) {
      const values = SCENES[name][2];
      let most = -200;
      for (const v of [values[0], values.at(-1)!]) most = Math.max(most, apart(plain, await render(...act(change(config, name, v)))));
      if (note(`${situation}: ${name}`, most, `\t${when}`) <= HEARD) none.push(name);
    }
    return none.sort();
  };
  it.each(Object.keys(LOOPS))('%s, set before the press', async (situation) => {
    expect(await dead(situation, 'before', (to) => [to, async (k) => { k.play(0.02); await k.on(); k.play(1.5); await k.on(); k.play(0.5); }])).toEqual([...DEAD_BEFORE[situation]].sort());
  }, 120000);
  it.each(Object.keys(LOOPS))('%s, turned while it plays', async (situation) => {
    expect(await dead(situation, 'turned', (to) => [LOOPS[situation], async (k) => { k.play(0.02); await k.on(); k.play(0.5); await k.set(to); k.play(2.5); }])).toEqual(deadTurned(situation).sort());
  }, 120000);
});

/* ---- the voice section ---- */

const row = (name: string) => TING_VOICE_EFFECTS.findIndex((e) => e.name === name);
const chain = (name: string, values: Values = {}, config: UpRoughTingConfig = {}): UpRoughTingConfig =>
  Object.entries(values).reduce((c, [k, v]) => withTingVoiceRowValue(c, 0, TING_VOICE_EFFECTS[row(name)].params.findIndex((p) => p.key === k), v), withTingVoiceEffect(config, 0, row(name)));
const voiced = (config: UpRoughTingConfig, values: Values): UpRoughTingConfig => Object.entries(values).reduce((c, [k, v]) => withTingVoiceValue(c, k, v), config);
const MIC = [hits(3, RATE, 250, 3), hits(3, RATE, 400, 9)];
const speak: Act = async (k) => { k.play(1, MIC); };
const sample: Act = async (k, c) => {
  const slot = tingVoiceValue(c, 'slot') - 1;
  await k.send({ type: 'voicePlay', slot, on: true }); k.play(0.3); await k.send({ type: 'voicePlay', slot, on: false }); k.play(1);
};
const sampleOf = (n: number): Act => async (k) => {
  await k.send({ type: 'voicePlay', slot: n, on: true }); k.play(0.3); await k.send({ type: 'voicePlay', slot: n, on: false }); k.play(0.3);
  await k.send({ type: 'voicePlay', slot: n, on: true }); k.play(2);
};
const speakOver = (n: number): Act => async (k) => { await k.send({ type: 'voicePlay', slot: n, on: true }); k.play(0.8, MIC); };
const OPEN = chain('LOWPASS'), HALF = chain('LOWPASS', { cutoff: 3000 });
const moved = (mover: 'handle' | 'shake' | 'lfo') => withTingVoiceTarget(HALF, mover, { row: 0, param: 0, depth: 5000 });
const PRESETS: TingPreset[] = ['RING', 'DIST'].map((effect, position) => ({ position, name: effect, comment: '', rows: [{ effect, values: {} }] }));

const VOICE_SCENES: Record<string, Scene> = {
  slot: [voiced(chain('SAMPLE'), { sound1: 1, sound2: 2 }), sample, [1, 2, 3]],
  level: [OPEN, speak, [100, 180, 255]],
  inputGain: [OPEN, speak, [40, 128, 255]],
  handle: [moved('handle'), speak, [0, 4000, U]],
  shake: [moved('shake'), speak, [0, 4000, U]],
  lfoShape: [voiced(moved('lfo'), { lfoSpeed: 5 * U }), speak, [0, 1, 2, 3]],
  lfoSpeed: [moved('lfo'), speak, [U, 5 * U, 200 * U]],
  lfoPhase: [voiced(moved('lfo'), { lfoSpeed: 3 * U }), speak, [0, 2500, 5000]],
  ...Object.fromEntries([1, 2, 3, 4].flatMap((n): [string, Scene][] => {
    const base = voiced(chain('SAMPLE'), { [`sound${n}`]: 1 });
    return [
      [`sound${n}`, [base, sampleOf(n - 1), [0, 1, 2]]],
      [`playMode${n}`, [base, sampleOf(n - 1), [0, 1, 2]]],
      [`loop${n}`, [base, sampleOf(n - 1), [0, 1]]],
      [`duck${n}`, [base, speakOver(n - 1), [0, 5000, U]]],
    ];
  })),
};
const DULL = { cutoff: 3000 };
/** What a value of a row needs beside it to be heard. */
const ROW_NEEDS: Record<string, Values> = {
  'HIGHPASS.Q': DULL, 'LOWPASS.Q': DULL, 'EQUALIZER.cutoff': { gain: U }, 'EQUALIZER.Q': { gain: U, cutoff: 3000 }, 'EQUALIZER.gain': DULL,
  ...Object.fromEntries(['time', 'lowpass-cutoff', 'highpass-cutoff', 'wet-level', 'cross-feed', 'balance'].map((k) => [`DELAY.${k}`, { echo: 6000, time: 1500 }])),
  'HARMONY.dry-level': { pitch: 15000 },
};

describe('Up Rough Ting voice section: every control is heard', () => {
  it('has a situation for each control, and the number of a preset loads its chain', async () => {
    expect(TING_VOICE_PARAMS.map((p) => p.key).filter((k) => k !== 'preset' && !TING_VOICE_SILENT.has(k) && !VOICE_SCENES[k])).toEqual([]);
    const all: number[][] = [];
    for (const n of [0, 1, 2]) all.push(await render(withTingVoicePresetNumber(OPEN, PRESETS, n), speak));
    expect(note('voice.preset', closest(all))).toBeGreaterThan(HEARD);
  }, 60000);

  it.each(Object.keys(VOICE_SCENES))('%s', async (name) => {
    const [config, act, values] = VOICE_SCENES[name], all: number[][] = [];
    for (const v of values) all.push(await render(withTingVoiceValue(config, name, v), act));
    expect(Math.max(...all.map(rms))).toBeGreaterThan(0.005);
    expect(note(`voice.${name}`, closest(all))).toBeGreaterThan(HEARD);
  }, 60000);

  it.each([...TING_VOICE_SILENT])('%s is on the silent list and changes nothing', async (name) => {
    const plain = await render(OPEN, speak);
    expect(note(`voice.${name}`, apart(plain, await render(withTingVoiceValue(OPEN, name, 255), speak)), '\tsilent list')).toBe(-200);
  }, 60000);

  it.each(TING_VOICE_EFFECTS.flatMap((e) => e.params.map((p) => [`${e.name}.${p.key}`, e.name, p] as const)))('%s', async (name, effect, p) => {
    const all: number[][] = [];
    const base = effect === 'SAMPLE' ? voiced({}, { sound1: 1 }) : {};
    for (const at of [0.1, 0.5, 0.9]) {
      const config = chain(effect, { ...ROW_NEEDS[name], [p.key]: Math.round(p.low + (p.high - p.low) * at) }, base);
      all.push(await render(config, effect === 'SAMPLE' ? sample : speak));
    }
    expect(Math.max(...all.map(rms))).toBeGreaterThan(0.002);
    expect(note(`voice row ${name}`, closest(all))).toBeGreaterThan(HEARD);
  }, 60000);
});
