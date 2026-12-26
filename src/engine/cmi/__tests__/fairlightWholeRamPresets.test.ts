// @vitest-environment node
/**
 * Owner: "the fairlight cmi can sound a lot greater than our presets" and, of another chip, "presets sound very
 * similiar". The presets from wave 9 up play a wave that fills the whole wave RAM. Each must sound, differ clearly
 * from every other, sit within 3 dB of the rest, and come back the same from a saved instrument (which stores
 * only numbers). Real synth class, real worklet, shipped WASM.
 */
import { writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

const clock = globalThis as unknown as { __workletClock: number };
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({
    get currentTime() { return (globalThis as unknown as { __workletClock: number }).__workletClock; },
    createGain: () => ({ connect: () => {}, gain: { value: 1 } }),
  }),
}));
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import '@engine/registry/sdk/misc';
import { applyChipParameters } from '@engine/registry/sdk/mame';
import type { InstrumentConfig } from '@typedefs/instrument';
import { MAME_CHIP_PRESETS } from '@constants/mameChipPresets';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { CMISynth } from '@engine/cmi/CMISynth';
import { WAVE_NAMES, getBuiltinHarmonics } from '@engine/cmi/cmi-dsp-utils';
import { CMI_COMPUTED_WAVE_NAMES, CMI_FIRST_COMPUTED_WAVE, computedCmiWave } from '@engine/cmi/cmiComputedWaves';

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

const RATE = 48000;
const NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
const name = (midi: number) => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
type Preset = { name: string; volume: number; parameters: Record<string, number> };
// Without the panel's patches ("CMI ... Patch"): those are settings of the waves below, not sounds of their own
const ALL = MAME_CHIP_PRESETS.filter((p) => p.synthType === 'MAMECMI' && !p.name?.endsWith(' Patch')) as unknown as Preset[];
/** Owner, 2026-12-25: "keep all ... add many more awesome presets". The first 14 computed waves, then the many more */
const FIRST_MORE_WAVE = 23;
const NEW = ALL.filter((p) => p.parameters.wave_select >= CMI_FIRST_COMPUTED_WAVE && p.parameters.wave_select < FIRST_MORE_WAVE);
const MORE = ALL.filter((p) => p.parameters.wave_select >= FIRST_MORE_WAVE);
/** No one pitch to be in tune with: drums, effects, breath and clangs */
const UNPITCHED = new Set(['Whisper Choir', 'Gong', 'Ring Modulator', 'Kick Drum', 'Snare Drum', 'Tom Drum', 'Hand Clap', 'Hand Drum',
  'Crash Cymbal', 'Wind', 'Laser Zap', 'Explosion', 'Water Drops', 'Breaking Glass'].map((n) => `CMI ${n}`));
const gain = (p: Preset) => 10 ** (p.volume / 20);

/** [seconds, midi notes down, midi notes up] in order */
type Step = [number, number[], number[]];
async function play(parameters: Record<string, unknown>, steps: Step[], seconds: number): Promise<Float32Array> {
  clock.__workletClock = 0;
  const { proc, send } = await startWorklet('mame', 'CMI', (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'), 'CMI', true);
  const sent: Promise<void>[] = [];
  const synth = Object.assign(new CMISynth(), {
    _isReady: true, romLoaded: true, workletNode: { port: { postMessage: (m: unknown) => { sent.push(send(m)); } } },
  });
  applyChipParameters(synth as unknown as Parameters<typeof applyChipParameters>[0],
    { id: 1, name: 'x', type: 'synth', synthType: 'MAMECMI', volume: 0, pan: 0, effects: [], parameters } as unknown as InstrumentConfig);
  await Promise.all(sent);
  const sound = new Float32Array(Math.round(seconds * RATE / 128) * 128);
  let next = 0;
  for (let i = 0; i < sound.length; i += 128) {
    while (next < steps.length && steps[next][0] <= clock.__workletClock) {
      for (const note of steps[next][2]) synth.releaseNote(name(note), clock.__workletClock);
      for (const note of steps[next][1]) synth.triggerAttack(name(note), clock.__workletClock, 1);
      next++;
    }
    const out = stereoOutputs(1);
    proc.process([], out);
    sound.set(out[0][0], i);
    clock.__workletClock += 128 / RATE;
  }
  return sound;
}

const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / (s.length || 1));
const decibel = (v: number) => 20 * Math.log10(v + 1e-12);
/** Loudest 200 ms */
const loudest = (s: Float32Array) => {
  let top = 0;
  for (let i = 0; i + 9600 <= s.length; i += 2400) top = Math.max(top, rms(s.subarray(i, i + 9600)));
  return top;
};
/** Level in 12 bands of half an octave from 90 Hz, in 8 slices of time: the shape of a sound in tone and time, level
 *  taken out. A band filter, not single frequencies: breath and other noise count too. */
function shape(s: Float32Array): number[] {
  const slice = Math.floor(s.length / 8);
  const out = new Array<number>(96).fill(0);
  for (let band = 0; band < 12; band++) {
    const w = (2 * Math.PI * 90 * 2 ** ((band + 0.5) / 2)) / RATE;
    const alpha = Math.sin(w) / (2 * 2.87);  // half an octave wide
    const b0 = alpha / (1 + alpha), a1 = (-2 * Math.cos(w)) / (1 + alpha), a2 = (1 - alpha) / (1 + alpha);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < slice * 8; i++) {
      const y = b0 * (s[i] - x2) - a1 * y1 - a2 * y2;
      x2 = x1; x1 = s[i]; y2 = y1; y1 = y;
      out[Math.floor(i / slice) * 12 + band] += y * y;
    }
  }
  const size = Math.sqrt(out.reduce((sum, v) => sum + v, 0)) || 1;
  return out.map((v) => Math.sqrt(v) / size);
}

/** Which of the first four harmonics of `hz` is strongest, and how many cents its energy sits from it (0.08 to 0.38 s) */
function tuning(sound: Float32Array, hz: number): { cents: number; harmonic: number } {
  const from = Math.round(0.08 * RATE), length = Math.round(0.3 * RATE);
  let best = { level: 0, cents: 0, harmonic: 0 };
  for (const harmonic of [1, 2, 3, 4]) {
    let top = 0, sum = 0, weight = 0;
    for (let cents = -60; cents <= 60; cents += 3) {
      const w = (2 * Math.PI * harmonic * hz * 2 ** (cents / 1200)) / RATE;
      let re = 0, im = 0;
      for (let i = 0; i < length; i++) {
        const v = (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / length)) * sound[from + i];
        re += v * Math.cos(w * i); im += v * Math.sin(w * i);
      }
      const power = re * re + im * im;
      top = Math.max(top, power); sum += power * cents; weight += power;
    }
    if (top > best.level) best = { level: top, cents: sum / weight, harmonic };
  }
  return best;
}

const CHORD: Step[] = [[0, [60, 64, 67], []], [1, [], [60, 64, 67]]];
/** Owner file: three notes, then a chord of four; low for the bass, high for the bells */
const SHIFT: Record<string, number> = { 'CMI Sampled Bass': -24, 'CMI Square Bass': -24, 'CMI Glass Bells': 12, 'CMI Plucked String': 0 };
const phrase = (shift: number): Step[] => {
  const n = (m: number) => m + shift;
  return [
    [0, [n(60)], []], [0.3, [n(64)], [n(60)]], [0.6, [n(67)], [n(64)]], [0.9, [n(60), n(64), n(67), n(72)], [n(67)]],
    [2.3, [], [n(60), n(64), n(67), n(72)]],
  ];
};

describe('Fairlight presets with a wave of the whole wave RAM', () => {
  it('there are 14 and about 40 more, named plainly, each on its own wave, and the wave control reaches them', () => {
    expect(NEW.length).toBe(14);
    expect(MORE.length).toBeGreaterThanOrEqual(38);
    expect(new Set([...NEW, ...MORE].map((p) => p.parameters.wave_select)).size).toBe(NEW.length + MORE.length);
    expect(NEW.length + MORE.length, 'a preset for every wave').toBe(CMI_COMPUTED_WAVE_NAMES.length);
    expect(new Set(ALL.map((p) => p.name)).size).toBe(ALL.length);
    for (const p of [...NEW, ...MORE]) expect(p.name).toBe(`CMI ${WAVE_NAMES[p.parameters.wave_select]}`);
    const control = CHIP_SYNTH_DEFS.MAMECMI.parameters.find((p) => p.key === 'wave_select')!;
    expect(control.max).toBe(CMI_FIRST_COMPUTED_WAVE + CMI_COMPUTED_WAVE_NAMES.length - 1);
    expect(WAVE_NAMES.length).toBe(Number(control.max) + 1);
  });

  it('the old presets keep their names, waves and levels', () => {
    expect(ALL.slice(0, 6).map((p) => [p.name, p.parameters.wave_select, p.parameters.volume, p.volume])).toEqual([
      ['CMI Sine Voice', 0, 204, -8], ['CMI Sawtooth Lead', 1, 178, -10], ['CMI Square Bass', 2, 153, -10],
      ['CMI Organ', 6, 191, -10], ['CMI Soft Square', 5, 166, -10], ['CMI Harmonic Pad', 4, 140, -6],
    ]);
  });

  it('every wave is the same on each computation and uses the 8 bits', () => {
    // Only the chosen wave is computed, on its first use: that time is what the first key waits for
    const times: Array<[number, string]> = [];
    for (let wave = CMI_FIRST_COMPUTED_WAVE; wave < WAVE_NAMES.length; wave++) {
      const before = performance.now();
      const { data, loopStart } = computedCmiWave(wave)!;
      times.push([performance.now() - before, WAVE_NAMES[wave]]);
      expect(data.length).toBe(16384);
      expect(data.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeCloseTo(1, 5);
      expect(loopStart).toBeLessThan(16384);
      expect(Math.max(...getBuiltinHarmonics(wave)), 'harmonic page shows it').toBe(1);
    }
    expect(computedCmiWave(8)).toBeNull();
    times.sort((a, b) => b[0] - a[0]);
    console.log(`WAVE TIME slowest ${times[0][1]} ${times[0][0].toFixed(0)} ms, then ${times[1][1]} ${times[1][0].toFixed(0)} ms, median ${times[times.length >> 1][0].toFixed(0)} ms`);
    expect(times[0][0], 'the slowest wave').toBeLessThan(1000);
  });

  it('each one sounds, the new ones within 3 dB of each other inside the span of the old ones, and no two sound alike', async () => {
    const sounds: Array<[Preset, Float32Array]> = [];
    // Held 3 s: the slowest attack reaches its top
    for (const p of ALL) sounds.push([p, await play(p.parameters, [[0, [60, 64, 67], []], [3, [], [60, 64, 67]]], 3.5)]);
    const levels = sounds.map(([p, s]) => decibel(loudest(s) * gain(p)));
    sounds.forEach(([p], i) => console.log(`LEVEL ${p.name} ${levels[i].toFixed(1)} dB, volume for -11 dB: ${(p.volume - 11 - levels[i]).toFixed(1)}`));
    // The old presets keep their levels (5 dB apart); the new ones sit together in the middle of them
    const old = levels.slice(0, 6);
    const fresh = levels.slice(6, 20);
    expect(Math.max(...fresh) - Math.min(...fresh)).toBeLessThan(3);
    expect(Math.min(...fresh)).toBeGreaterThan(Math.min(...old));
    expect(Math.max(...fresh)).toBeLessThan(Math.max(...old));
    // The many more: inside the span of the 20 the owner approved
    const more = levels.slice(20);
    console.log(`LEVEL SPAN of the 20: ${Math.min(...old, ...fresh).toFixed(1)} to ${Math.max(...old, ...fresh).toFixed(1)} dB; of the ${more.length} more: ${Math.min(...more).toFixed(1)} to ${Math.max(...more).toFixed(1)} dB`);
    expect(Math.min(...more)).toBeGreaterThan(Math.min(...old, ...fresh));
    expect(Math.max(...more)).toBeLessThan(Math.max(...old, ...fresh));
    const shapes = sounds.map(([, s]) => shape(s));
    let nearest = 9, pair = '';
    for (let a = 0; a < sounds.length; a++) {
      for (let b = a + 1; b < sounds.length; b++) {
        const distance = Math.hypot(...shapes[a].map((v, i) => v - shapes[b][i]));
        if (distance < 0.2) console.log(`NEAR ${sounds[a][0].name} / ${sounds[b][0].name} ${distance.toFixed(3)}`);
        if (sounds[b][0].parameters.wave_select >= CMI_FIRST_COMPUTED_WAVE && distance < nearest) {
          nearest = distance; pair = `${sounds[a][0].name} / ${sounds[b][0].name}`;
        }
      }
    }
    console.log(`NEAREST ${nearest.toFixed(3)} ${pair}`);
    // The two old square presets are 0.08 apart and sound alike; a sine wave and a sawtooth are 0.4 apart
    expect(nearest, 'two presets sound alike').toBeGreaterThan(0.1);
  });

  it('a saved instrument reopens with the same sound, also after another wave was in the engine', async () => {
    for (const p of [NEW[0], NEW[2], NEW[5], MORE[0], MORE[MORE.length - 1]]) {
      const reopened = JSON.parse(JSON.stringify(p.parameters)) as Record<string, number>;
      const first = await play(p.parameters, CHORD, 0.6);
      expect(await play(reopened, CHORD, 0.6)).toEqual(first);
      expect(rms(first)).toBeGreaterThan(0.01);
    }
  });

  it('a sound with an attack plays the attack once: a struck note ends, at any pitch', async () => {
    const stab = NEW.find((p) => p.name === 'CMI Wooden Percussion')!;
    for (const note of [48, 60, 84]) {
      const sound = await play(stab.parameters, [[0, [note], []]], 3);
      expect(rms(sound.subarray(0, 4800)), `${note} sounds`).toBeGreaterThan(0.01);
      expect(rms(sound.subarray(2.5 * RATE)) / rms(sound.subarray(0, 4800)), `${note} ends`).toBeLessThan(0.01);
    }
  });

  it('each of the many more sounds, and is silent after the key is let go', async () => {
    for (const p of MORE) {
      const sound = await play(p.parameters, [[0, [60], []], [0.5, [], [60]]], 6);
      expect(loudest(sound.subarray(0, RATE)), `${p.name} sounds`).toBeGreaterThan(0.01);
      expect(rms(sound.subarray(5.75 * RATE)), `${p.name} ends`).toBe(0);
    }
  });

  it('each pitched one of the many more plays the key that is pressed, within 15 cents', async () => {
    const pitched = MORE.filter((p) => !UNPITCHED.has(p.name));
    expect(pitched.length).toBe(MORE.length - UNPITCHED.size);
    let worst = 0, which = '';
    for (const p of pitched) {
      const { cents, harmonic } = tuning(await play(p.parameters, [[0, [69], []]], 0.5), 440);
      if (Math.abs(cents) > Math.abs(worst)) { worst = cents; which = `${p.name} (harmonic ${harmonic})`; }
      expect(Math.abs(cents), `${p.name}: ${cents.toFixed(1)} cents on harmonic ${harmonic}`).toBeLessThan(15);
    }
    console.log(`TUNE worst ${worst.toFixed(1)} cents ${which}`);
  });

  it.runIf(process.env.CMI_MORE_RENDER_DIR)('owner file: a phrase that suits each of the many more', async () => {
    const hits = (notes: number[], gap: number): Step[] => notes.map((n, i) => [i * gap, [n], i ? [notes[i - 1]] : []] as Step);
    const DRUMS = hits([60, 60, 63, 60, 57, 60, 60, 65], 0.3);
    const EFFECT = hits([60, 53, 67], 1.3);
    const LOW: Record<string, number> = {
      'Fretless Bass': -24, 'Slap Bass': -24, 'Resonant Bass': -24, 'Timpani': -17, 'Church Bell': -12, 'Gong': -12, 'Solo Cello': -12,
      'Low Brass': -12, 'Warm Pad': -12, 'Harp': 7, 'Pan Pipes': 12, 'Vibraphone': 12,
    };
    const held = (shift: number): Step[] => [[0, [60, 64, 67, 72].map((n) => n + shift), []], [4, [], [60, 64, 67, 72].map((n) => n + shift)]];
    const parts: Float32Array[] = [];
    const times: string[] = [];
    let at = 0;
    for (const p of MORE) {
      const short = p.name.slice(4);
      const steps = /Drum|Clap|Cymbal/.test(short) && short !== 'Steel Drum' ? DRUMS
        : UNPITCHED.has(p.name) && !/Choir|Gong|Ring/.test(short) && short !== 'Wind' ? EFFECT
          : p.parameters.attack_time >= 100 || short === 'Wind' ? held(LOW[short] ?? 0) : phrase(LOW[short] ?? 0);
      const length = steps === DRUMS ? 3.4 : steps === EFFECT ? 4.6 : p.parameters.attack_time >= 100 || short === 'Wind' ? 5.6 : p.parameters.env_mode === 1 ? 5.2 : 3.6;
      const sound = (await play(p.parameters, steps, length)).map((v) => v * gain(p));
      times.push(`${Math.floor(at / 60)}:${String(Math.floor(at % 60)).padStart(2, '0')} ${short}`);
      parts.push(sound);
      at += sound.length / RATE;
    }
    const all = new Float32Array(parts.reduce((n, s) => n + s.length, 0));
    parts.reduce((offset, s) => { all.set(s, offset); return offset + s.length; }, 0);
    const peak = all.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    writeFileSync(`${process.env.CMI_MORE_RENDER_DIR}/more.f32`, Buffer.from(all.map((v) => (v / peak) * 0.9).buffer));
    writeFileSync(`${process.env.CMI_MORE_RENDER_DIR}/more.txt`, times.join('\n'));
  });

  it.runIf(process.env.CMI_RENDER_DIR)('owner file: one phrase per preset', async () => {
    const parts: Float32Array[] = [];
    const times: string[] = [];
    let at = 0;
    for (const p of [...NEW, ...ALL.slice(0, 6)]) {
      const sound = (await play(p.parameters, phrase(SHIFT[p.name] ?? 0), 3.6)).map((v) => v * gain(p));
      times.push(`${Math.floor(at / 60)}:${String(Math.floor(at % 60)).padStart(2, '0')} ${p.name}`);
      parts.push(sound);
      at += sound.length / RATE;
    }
    const all = new Float32Array(parts.reduce((n, s) => n + s.length, 0));
    parts.reduce((offset, s) => { all.set(s, offset); return offset + s.length; }, 0);
    const peak = all.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    writeFileSync(`${process.env.CMI_RENDER_DIR}/presets.f32`, Buffer.from(all.map((v) => (v / peak) * 0.9).buffer));
    writeFileSync(`${process.env.CMI_RENDER_DIR}/presets.txt`, times.join('\n'));

    // Chord before and after: the old engine cut the mix at full scale, the new one adds the voices
    const square = ALL[2];
    const chord = await play(square.parameters, [[0, [48, 52, 55], []], [1.5, [], [48, 52, 55]]], 2.2);
    const before = chord.map((v) => Math.max(-1, Math.min(1, v)));
    const both = new Float32Array(chord.length * 4);
    [before, chord, before, chord].forEach((s, i) => both.set(s.map((v) => v * 0.3), i * chord.length));
    writeFileSync(`${process.env.CMI_RENDER_DIR}/chord.f32`, Buffer.from(both.buffer));
  });
});
