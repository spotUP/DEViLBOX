/**
 * The DJ one-shots as a DJ pad plays them: through the light part of their effect chain (the kits leave reverbs and echoes to
 * the dub bus), held for their own envelope. The nine that were levelled on 2026-12-26 must be heard and stay below full
 * scale there too; the softSynthPresetsDiffer test covers them without effects.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';
import { DJ_ONE_SHOT_PRESETS, padNoteOf } from '../djOneShotPresets';

const RATE = 44100;
const SECONDS = 4;
const LEVELLED = ['Pew Pew', 'Dark Growl', 'Tension Swell', 'Shimmer Rise', 'Dub Echo', 'Rewind Sound', 'Lo-Fi Stab', 'Metal Hit', 'Cymbal Wash'];
/** What a kit pad drops: all that is not in djPadPresets LIGHT_FX_TYPES */
const DUB_BUS = ['SpaceEcho', 'SpringReverb', 'Reverb', 'JCReverb', 'FeedbackDelay', 'PingPongDelay', 'BitCrusher'];

let Tone: typeof import('tone');
let InstrumentFactory: typeof import('@engine/InstrumentFactory')['InstrumentFactory'];
let setDevilboxAudioContext: typeof import('@/utils/audio-context')['setDevilboxAudioContext'];

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  // node-web-audio-api runs setTargetAtTime up to 3.4e38 once it has settled, which makes the siren NaN (idleSirenLaserCostNothing.test.ts)
  const approach = AudioParam.prototype.setTargetAtTime;
  AudioParam.prototype.setTargetAtTime = function (value, time, constant) {
    if (constant !== 0.002) return approach.call(this, value, time, constant);
    return this.setValueAtTime(1 - value, time).linearRampToValueAtTime(value, time + 0.006);
  };
  Tone = await import('tone');
  await import('@engine/registry/effects');
  ({ InstrumentFactory } = await import('@engine/InstrumentFactory'));
  ({ setDevilboxAudioContext } = await import('@/utils/audio-context'));
}, 300000);

type Preset = InstrumentConfig & { name: string };
interface Live {
  output: AudioNode;
  connect?(to: unknown): void;
  triggerAttack(...args: unknown[]): void;
  triggerRelease(...args: unknown[]): void;
}

/** Seconds a pad holds a one-shot (useMIDIPadRouting) */
const hold = ({ envelope: e }: Preset) => (e ? Math.max(500, Math.min(8000, (e.attack ?? 0) + (e.decay ?? 0) + (e.release ?? 0) + 200)) : 2000) / 1000;

async function pad(preset: Preset): Promise<Float32Array> {
  // A native offline context: the siren and laser connect native nodes.
  const raw = new OfflineAudioContext(2, SECONDS * RATE, RATE);
  const context = new Tone.OfflineContext(raw);
  const outer = Tone.getContext();
  Tone.setContext(context);
  setDevilboxAudioContext(raw as unknown as AudioContext);
  try {
    const synth = InstrumentFactory.createInstrument({ ...preset, id: 1 }) as unknown as Live;
    const effects = (preset.effects as EffectConfig[]).filter((fx) => !DUB_BUS.includes(fx.type));
    const chain = await InstrumentFactory.createEffectChain(effects);
    const nodes = [...chain, Tone.getDestination()] as unknown as Array<InstanceType<typeof Tone.Gain>>;
    // Tone synths and their wrappers connect themselves; the siren and laser give a native output.
    if (synth.connect) synth.connect(nodes[0]);
    else Tone.connect(synth.output, nodes[0]);
    nodes.slice(1).forEach((to, i) => Tone.connect(nodes[i], to));
    const note = padNoteOf(preset.synthType);
    const end = 0.02 + hold(preset);
    if (preset.synthType === 'NoiseSynth') synth.triggerAttack(0.02, 1);
    else synth.triggerAttack(note, 0.02, 1);
    // One voice of Tone's own and the siren take the time alone; the others take the note first.
    if (['NoiseSynth', 'MonoSynth', 'MembraneSynth', 'MetalSynth', 'DubSiren'].includes(preset.synthType) && !(synth instanceof Tone.PolySynth)) synth.triggerRelease(end);
    else synth.triggerRelease(note, end);
    return ((await context.render()).getChannelData(0) as Float32Array).slice();
  } finally {
    Tone.setContext(outer);
  }
}

const dB = (v: number) => 20 * Math.log10(v + 1e-9);
const peak = (s: Float32Array) => dB(s.reduce((max, v) => Math.max(max, Math.abs(v)), 0));
/** The loudest 4096 samples */
const level = (s: Float32Array) => {
  let most = 0;
  for (let i = 0; i + 4096 <= s.length; i += 1024) most = Math.max(most, s.subarray(i, i + 4096).reduce((sum, v) => sum + v * v, 0) / 4096);
  return dB(Math.sqrt(most));
};

describe('the DJ one-shots on a pad', () => {
  it('the levelled ones are heard and none clips', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const dir = process.env.PRESET_LISTEN_DIR;
    const presets = (DJ_ONE_SHOT_PRESETS as Preset[]).filter((p) => dir || LEVELLED.includes(p.name));
    const heard: Array<{ name: string; synthType: string; level: number; peak: number }> = [];
    const all = new Float32Array(presets.length * SECONDS * RATE);
    for (const [i, preset] of presets.entries()) {
      const sound = await pad(preset);
      all.set(sound.subarray(0, SECONDS * RATE), i * SECONDS * RATE);
      heard.push({ name: preset.name, synthType: preset.synthType, level: +level(sound).toFixed(1), peak: +peak(sound).toFixed(1) });
    }
    if (dir) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'DJ one-shots.json'), JSON.stringify(heard, null, 1));
      writeFileSync(join(dir, 'DJ one-shots.f32'), new Uint8Array(all.buffer));
      writeFileSync(join(dir, 'DJ one-shots - all presets.txt'), `DJ one-shots: ${presets.length} presets, ${SECONDS} seconds each\n\n${presets.map((p, i) => `${Math.floor(i * SECONDS / 60)}:${String(i * SECONDS % 60).padStart(2, '0')}  ${p.name}`).join('\n')}\n`);
    }
    const levelled = heard.filter((h) => LEVELLED.includes(h.name));
    expect(levelled).toHaveLength(LEVELLED.length);
    for (const h of levelled) {
      expect(h.level, `${h.name} is heard`).toBeGreaterThan(-36);
      expect(h.peak, `${h.name} below full scale`).toBeLessThan(0);
    }
  }, 600000);
});

const at = (s: Float32Array, from: number, to: number) => s.subarray(Math.round(from * RATE), Math.round(to * RATE));
const rms = (s: Float32Array) => dB(Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / Math.max(1, s.length)));
/** Pitch of a plain tone in Hz, from its upward zero crossings */
const pitch = (s: Float32Array) => {
  let crossings = 0;
  for (let i = 1; i < s.length; i++) if (s[i - 1] < 0 && s[i] >= 0) crossings++;
  return crossings * RATE / s.length;
};
/** Brightness in Hz: the frequency a sine with this ratio of slope to level has */
const bright = (s: Float32Array) => {
  let slope = 0, power = 0;
  for (let i = 1; i < s.length; i++) { slope += (s[i] - s[i - 1]) ** 2; power += s[i] ** 2; }
  return Math.asin(Math.min(1, Math.sqrt(slope / (power + 1e-12)) / 2)) * RATE / Math.PI;
};
/** Level of one frequency in dB (Goertzel) */
const tone = (s: Float32Array, hz: number) => {
  const k = 2 * Math.cos(2 * Math.PI * hz / RATE);
  let a = 0, b = 0;
  for (const v of s) { const next = v + k * a - b; b = a; a = next; }
  return dB(Math.sqrt(Math.max(0, a * a + b * b - k * a * b)) * 2 / s.length);
};
/** Separate bursts of sound: 20 ms frames that come up at least 9 dB from the frame before and are heard */
const bursts = (s: Float32Array) => {
  let count = 0, before = -120;
  for (let i = 0; i + 882 <= s.length; i += 882) {
    const now = rms(s.subarray(i, i + 882));
    if (now > -45 && now > before + 9) count++;
    before = now;
  }
  return count;
};

describe('the DJ one-shots do what their names say without the dub bus', () => {
  const sounds = new Map<string, Float32Array>();
  const moves: Record<string, string> = {};
  const sound = (name: string) => sounds.get(name)!;
  const note = (name: string, text: string) => { moves[name] = text; };

  beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const names = ['Chord Stab', 'Brass Stab', 'Tension Swell', 'Filter Sweep', 'Shimmer Rise', 'Sub Drop', 'Boom', 'Earthquake', 'DJ Laser', 'Glitch Zap', 'Cosmic Ray', 'Dub Echo', 'Rewind Sound', 'Lo-Fi Stab'];
    for (const preset of (DJ_ONE_SHOT_PRESETS as Preset[]).filter((p) => names.includes(p.name))) sounds.set(preset.name, await pad(preset));
  }, 600000);

  it('Chord Stab plays a minor chord: root, minor third and fifth', () => {
    const s = at(sound('Chord Stab'), 0.03, 0.18);
    const [root, third, fifth] = [261.63, 313.96, 392.44].map((hz) => +tone(s, hz).toFixed(1));
    note('Chord Stab', `root ${root} dB, minor third ${third} dB, fifth ${fifth} dB`);
    expect(third, 'minor third beside the root').toBeGreaterThan(root - 10);
    expect(fifth, 'fifth beside the root').toBeGreaterThan(root - 10);
  });

  it('Brass Stab scoops up into a note that lasts', () => {
    const s = sound('Brass Stab');
    const [first, then, tail] = [Math.round(bright(at(s, 0.021, 0.045))), Math.round(bright(at(s, 0.12, 0.25))), +rms(at(s, 0.4, 0.5)).toFixed(1)];
    note('Brass Stab', `brightness ${first} Hz at the start, ${then} Hz after the scoop, ${tail} dB at 0.4 s`);
    expect(then, 'brighter after the scoop').toBeGreaterThan(first * 1.3);
    expect(tail, 'still heard at 0.4 s').toBeGreaterThan(-40);
  });

  it.each(['Tension Swell', 'Shimmer Rise'])('%s rises', (name) => {
    const s = sound(name);
    const [low, high] = [Math.round(bright(at(s, 0.1, 0.4))), Math.round(bright(at(s, 0.9, 1.2)))];
    note(name, `brightness ${low} Hz at 0.1 s, ${high} Hz at 0.9 s`);
    expect(high).toBeGreaterThan(low * 1.8);
  });

  it('Filter Sweep sweeps', () => {
    const s = sound('Filter Sweep');
    const points = [0.05, 0.25, 0.45, 0.65, 0.85, 1.05].map((t) => Math.round(bright(at(s, t, t + 0.15))));
    note('Filter Sweep', `brightness ${points.join(', ')} Hz`);
    expect(Math.max(...points)).toBeGreaterThan(Math.min(...points) * 3);
  });

  it.each(['Sub Drop', 'Boom', 'Earthquake'])('%s ends in a sub', (name) => {
    const s = at(sound(name), 0.5, 0.8);
    const [hz, level] = [Math.round(pitch(s)), +rms(s).toFixed(1)];
    note(name, `${hz} Hz at ${level} dB from 0.5 to 0.8 s`);
    expect(hz).toBeLessThan(90);
    expect(level, 'the sub is heard').toBeGreaterThan(-45);
  });

  it.each(['DJ Laser', 'Glitch Zap', 'Cosmic Ray'])('%s is as loud as the others', (name) => {
    note(name, `level ${level(sound(name)).toFixed(1)} dB, peak ${peak(sound(name)).toFixed(1)} dB`);
    expect(level(sound(name))).toBeGreaterThan(-26);
  });

  it('Dub Echo repeats', () => {
    const count = bursts(sound('Dub Echo'));
    note('Dub Echo', `${count} separate hits`);
    expect(count).toBeGreaterThanOrEqual(4);
  });

  it('Rewind Sound spins up at least an octave', () => {
    const s = sound('Rewind Sound');
    const [from, to] = [Math.round(pitch(at(s, 0.03, 0.13))), Math.round(pitch(at(s, 0.55, 0.75)))];
    note('Rewind Sound', `${from} Hz at the start, ${to} Hz at 0.55 s`);
    expect(to).toBeGreaterThan(from * 1.9);
  });

  it('Lo-Fi Stab sags like a slowing tape', () => {
    const s = sound('Lo-Fi Stab');
    const [from, to] = [Math.round(pitch(at(s, 0.025, 0.085))), Math.round(pitch(at(s, 0.3, 0.4)))];
    note('Lo-Fi Stab', `${from} Hz at the start, ${to} Hz at 0.3 s`);
    expect(to).toBeLessThan(from * 0.85);
    expect(to).toBeGreaterThan(20);
  });

  it('Dub Echo follows its volume while its tremolo chops it', async () => {
    const preset = (DJ_ONE_SHOT_PRESETS as Preset[]).find((p) => p.name === 'Dub Echo')!;
    const quiet = await pad({ ...preset, volume: (preset.volume ?? 0) - 12 });
    const drop = level(sounds.get('Dub Echo')!) - level(quiet);
    expect(drop, `12 dB less volume gives ${drop.toFixed(1)} dB less sound`).toBeGreaterThan(9);
    expect(drop).toBeLessThan(15);
  }, 60000);

  it('none of them clips', () => {
    for (const [name, s] of sounds) expect(peak(s), `${name} below full scale`).toBeLessThan(0);
    if (process.env.PRESET_LISTEN_DIR) writeFileSync(join(process.env.PRESET_LISTEN_DIR, 'DJ one-shots movement.json'), JSON.stringify(moves, null, 1));
  });
});
