// @vitest-environment node
/**
 * "Presets sound very similar" (Apple Sound Chip): each preset is played through the real worklet and the shipped
 * WASM, one held C-4, and every pair must differ in its spectrum or in its envelope.
 * "They are beeps more or less": a key can play up to four chip voices and the wave can change while it sounds;
 * the presets that use it must be level with the others, and chords must stay below the chip's output limit.
 */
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
import { applyChipParameters } from '@engine/registry/sdk/mame';
import type { InstrumentConfig } from '@typedefs/instrument';
import { ASC_PRESETS, ascPresetParameters } from '../ascPresets';
import { ASCSynth } from '../ASCSynth';

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

const RATE = 48000;
const HELD = 1;
const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / Math.max(1, s.length));

/** Keys held for a second at full velocity, then one second after the key-off; both channels */
async function render(parameters: Record<string, unknown>, tail = 1, keys = ['C-4']): Promise<{ left: Float32Array; right: Float32Array }> {
  clock.__workletClock = 0;
  const { proc, send } = await startWorklet('mame', 'ASC', (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'), 'ASC', true);
  const synth = Object.assign(new ASCSynth(), {
    _isReady: true, romLoaded: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } },
  });
  applyChipParameters(synth as unknown as Parameters<typeof applyChipParameters>[0],
    { id: 1, name: 'x', type: 'synth', synthType: 'MAMEASC', volume: 0, pan: 0, effects: [], parameters } as unknown as InstrumentConfig);
  const blocks = (seconds: number) => Math.round(seconds * RATE / 128);
  const left = new Float32Array((blocks(HELD) + blocks(tail)) * 128);
  const right = new Float32Array(left.length);
  for (const key of keys) synth.triggerAttack(key, 0, 1);
  for (let b = 0; b * 128 < left.length; b++) {
    if (b === blocks(HELD)) for (const key of keys) synth.releaseNote(key, clock.__workletClock);
    const out = stereoOutputs(1);
    proc.process([], out);
    left.set(out[0][0], b * 128);
    right.set(out[0][1], b * 128);
    clock.__workletClock += 128 / RATE;
  }
  return { left, right };
}
/** One C-4, left channel */
const play = async (parameters: Record<string, unknown>, tail = 1) => (await render(parameters, tail)).left;

const peak = (s: Float32Array) => s.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
/** Level of the loudest 4096 samples */
const loudest = (s: Float32Array) => {
  let level = 0;
  for (let i = 0; i + 4096 <= s.length; i += 1024) level = Math.max(level, rms(s.subarray(i, i + 4096)));
  return level;
};
const SOUNDS = ASC_PRESETS.map((p) => [p.name!, p.parameters as Record<string, number>] as const);

const unit = (v: number[]) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
const distance = (a: number[], b: number[]) => Math.hypot(...a.map((x, i) => x - b[i]));

/** Loudness in 40 steps over the two seconds */
const envelope = (s: Float32Array) => {
  const step = Math.floor(s.length / 40);
  return unit(Array.from({ length: 40 }, (_, i) => rms(s.subarray(i * step, (i + 1) * step))));
};
/** Level at the partials of every octave the presets use (C-1 upwards), over the loudest 4096 samples */
const spectrum = (s: Float32Array) => {
  let from = 0;
  let loudest = -1;
  for (let i = 0; i + 4096 <= s.length; i += 1024) {
    const level = rms(s.subarray(i, i + 4096));
    if (level > loudest) { loudest = level; from = i; }
  }
  const base = 261.6256 / 4;
  return unit(Array.from({ length: 96 }, (_, k) => {
    let re = 0;
    let im = 0;
    for (let i = 0; i < 4096; i++) {
      const phase = 2 * Math.PI * base * (k + 1) * i / RATE;
      const w = s[from + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / 4096));
      re += w * Math.cos(phase);
      im += w * Math.sin(phase);
    }
    return Math.hypot(re, im);
  }));
};

/** Two sounds this far apart in spectrum or envelope (0 = the same, 1.41 = nothing in common) */
const APART = 0.3;
async function pairs(sounds: Array<[string, Record<string, unknown>]>) {
  const heard: Array<{ name: string; spectrum: ReturnType<typeof spectrum>; envelope: ReturnType<typeof envelope> }> = [];
  for (const [name, parameters] of sounds) {
    const sound = await play(parameters);
    expect(rms(sound.subarray(0, RATE)), `${name} sounds`).toBeGreaterThan(0.001);
    heard.push({ name, spectrum: spectrum(sound), envelope: envelope(sound) });
  }
  return heard.flatMap((a, i) => heard.slice(i + 1).map((b) => ({
    pair: `${a.name} / ${b.name}`, spectrum: distance(a.spectrum, b.spectrum), envelope: distance(a.envelope, b.envelope),
  })));
}
const alike = (list: Awaited<ReturnType<typeof pairs>>) =>
  list.filter((p) => Math.max(p.spectrum, p.envelope) < APART).map((p) => `${p.pair} ${p.spectrum.toFixed(2)} ${p.envelope.toFixed(2)}`);

describe('the Apple Sound Chip presets', () => {
  it('no two of them sound alike', async () => {
    const list = await pairs(ASC_PRESETS.map((p) => [p.name!, p.parameters as Record<string, unknown>]));
    expect(list).toHaveLength(SOUNDS.length * (SOUNDS.length - 1) / 2);
    expect(SOUNDS.length).toBeGreaterThanOrEqual(32);
    const closest = [...list].sort((a, b) => Math.max(a.spectrum, a.envelope) - Math.max(b.spectrum, b.envelope)).slice(0, 5);
    console.log('closest pairs (spectrum, envelope):\n' + closest.map((p) => `${p.pair} ${p.spectrum.toFixed(2)} ${p.envelope.toFixed(2)}`).join('\n'));
    expect(alike(list)).toEqual([]);
  }, 60000);

  it('the bare waves of the chip, the presets before, have pairs that do', async () => {
    const list = await pairs(Array.from({ length: 8 }, (_, program) => [`wave ${program}`, { ...ascPresetParameters(program) }]));
    console.log('waves alike: ' + alike(list).join(', '));
    expect(alike(list)).not.toEqual([]);
  }, 60000);

  it('the octave moves the sound, and the key-off still ends it', async () => {
    const crossings = (s: Float32Array) => s.subarray(4800, 43200).reduce((n, v, i, a) => n + (i > 0 && a[i - 1] < 0 && v >= 0 ? 1 : 0), 0);
    const at = async (octave: number) => {
      const sound = await play({ ...ascPresetParameters(0), sustain: 1, release: 0.05, octave });
      expect(rms(sound.subarray(sound.length - 4800)), `octave ${octave} ends`).toBeLessThan(1e-5);
      return crossings(sound) / 0.8;
    };
    expect(Math.abs(await at(0) - 261.6)).toBeLessThan(4);
    expect(Math.abs(await at(2) - 1046.5)).toBeLessThan(6);
    expect(Math.abs(await at(-2) - 65.4)).toBeLessThan(4);
  }, 60000);

  it('are equally loud within 6 dB and one key stays far below the output limit', async () => {
    const rows: Array<{ name: string; level: number; peak: number }> = [];
    const unit: string[] = [];
    for (const [name, parameters] of SOUNDS) {
      const { left, right } = await render(parameters);
      rows.push({ name, level: Math.max(loudest(left), loudest(right)), peak: Math.max(peak(left), peak(right)) });
      // What the volume of a preset is worked out from: level and peak at chip volume 1, measured at 0.05 so the output limit is never met
      const quiet = await render({ ...parameters, volume: 0.05 });
      unit.push(`${name}|${(Math.max(loudest(quiet.left), loudest(quiet.right)) * 20).toFixed(4)}|${(Math.max(peak(quiet.left), peak(quiet.right)) * 20).toFixed(4)}`);
    }
    console.log('level and peak at chip volume 1:\n' + unit.join('\n'));
    console.log('level and peak as shipped:\n' + rows.map((r) => `${r.name} ${r.level.toFixed(3)} ${r.peak.toFixed(3)}`).join('\n'));
    expect(rows.filter((r) => r.peak > 0.245).map((r) => `${r.name} ${r.peak.toFixed(3)}`), 'one key peaks above 0.245').toEqual([]);
    const levels = rows.map((r) => r.level);
    expect(Math.max(...levels) / Math.min(...levels), 'loudest over quietest').toBeLessThan(2);
  }, 120000);

  it('a chord of four keys at full velocity does not reach the output limit', async () => {
    const clipped: string[] = [];
    for (const [name, parameters] of SOUNDS) {
      const { left, right } = await render(parameters, 0.2, ['C-4', 'E-4', 'G-4', 'C-5']);
      const top = Math.max(peak(left), peak(right));
      if (top >= 0.99) clipped.push(`${name} ${top.toFixed(3)}`);
    }
    expect(clipped).toEqual([]);
  }, 120000);

  it('the twelve presets from before still sound as they did', async () => {
    // Energy and upward zero crossings of the left channel at chip volume 0.8, taken with the module from before the voice stacks
    const BEFORE: Record<string, [number, number]> = {
      'ASC Bell': [1522.906, 1988],
      'ASC Organ': [2674.918, 269],
      'ASC Pluck Bass': [649.688, 23],
      'ASC Soft Pad': [3849.101, 523],
      'ASC Square Lead': [6165.496, 273],
      'ASC Piano': [923.889, 273],
      'ASC Strings': [2728.006, 790],
      'ASC Click Percussion': [50.888, 63],
      'ASC Flute': [5468.409, 573],
      'ASC Sub Bass': [7005.418, 70],
      'ASC Reed': [2559.149, 138],
      'ASC Brass': [2602.240, 287],
    };
    const now: Array<[string, number, number]> = [];
    for (const [name, parameters] of SOUNDS.slice(0, 12)) {
      const sound = await play({ ...parameters, volume: 0.8 });
      const energy = sound.reduce((sum, v) => sum + v * v, 0);
      const crossings = sound.reduce((n, v, i, a) => n + (i > 0 && a[i - 1] < 0 && v >= 0 ? 1 : 0), 0);
      now.push([name, energy, crossings]);
    }
    console.log('fingerprints:\n' + now.map(([name, energy, crossings]) => `'${name}': [${energy.toFixed(3)}, ${crossings}],`).join('\n'));
    expect(Object.keys(BEFORE)).toHaveLength(12);
    for (const [name, energy, crossings] of now) {
      expect(Math.abs(energy / BEFORE[name][0] - 1), `${name} energy`).toBeLessThan(0.001);
      expect(crossings, `${name} crossings`).toBe(BEFORE[name][1]);
    }
  }, 60000);

  it('more chip voices per key, their intervals and a wave change all reach the sound', async () => {
    const base = { ...ascPresetParameters(0), sustain: 1, volume: 0.1 };
    const one = await play(base);
    const four = await play({ ...base, voices: 4, detune: 0.3 });
    expect(rms(four.subarray(0, RATE)) / rms(one.subarray(0, RATE)), 'four voices are louder than one').toBeGreaterThan(1.3);
    const fifths = await play({ ...base, voices: 2, stack: 3 });
    expect(distance(spectrum(fifths), spectrum(one)), 'a fifth is added').toBeGreaterThan(APART);
    const changing = await play({ ...base, wave_end: 2, wave_time: 0.8 });
    const early = spectrum(changing.subarray(0, 4800));
    const late = spectrum(changing.subarray(RATE - 4800, RATE));
    expect(distance(early, spectrum(one.subarray(0, 4800))), 'the key starts on the first wave').toBeLessThan(0.1);
    expect(distance(late, early), 'and ends on the second').toBeGreaterThan(APART);
  }, 60000);
});
