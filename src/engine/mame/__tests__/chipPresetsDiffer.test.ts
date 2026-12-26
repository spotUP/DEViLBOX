// @vitest-environment node
/**
 * "It's important that all our synths have presets that shows the full potential of the synth/chip" (owner,
 * 2026-12-25). One row per chip whose preset set is finished: every preset sounds through the real worklet and the
 * shipped WASM, no two sound alike, the tones sit on the key at C-4 and at C-5, the set is level, one key stays below
 * full scale at the level the product plays it and a chord is no louder than the chip's chords were before the set. With CHIP_PRESET_LISTEN=<folder> the same renders are written as one listening
 * file per chip (WAV and a text file with the times).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({
    get currentTime() { return (globalThis as unknown as { __workletClock: number }).__workletClock; },
    createGain: () => ({ connect: () => {}, gain: { value: 1 } }),
  }),
}));
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { SN76477_PROGRAM_NAMES } from '@constants/chipProgramParameters';
import { MAME_CHIP_PRESETS } from '@constants/mameChipPresets';
import { AstrocadeSynth } from '@engine/astrocade/AstrocadeSynth';
import { CEM3394Synth } from '@engine/cem3394/CEM3394Synth';
import { ES5503Synth } from '@engine/es5503/ES5503Synth';
import { getNormalizedVolume } from '@engine/factories/volumeNormalization';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import '@engine/registry/sdk/misc';
import { SN76477Synth } from '@engine/sn76477/SN76477Synth';
import { TIASynth } from '@engine/tia/TIASynth';
import { TMS36XXSynth } from '@engine/tms36xx/TMS36XXSynth';
import { apart, type Chip, loudest, mockChipStart, type Note, onTheKey, peak, RATE, renderChip, renderNotes } from './chipPresetRender';

mockChipStart();

type Phrase = 'melody' | 'chords' | 'bass' | 'hits';
interface Row extends Chip {
  title: string;
  /** Fewest presets the set must hold */
  atLeast: number;
  /** Presets that are noise or a single hit: not asked to sit on the key */
  unpitched: string[];
  /** Presets whose two oscillators take turns, one cycle each: they sound an octave below the key */
  octaveBelow: string[];
  /** Presets that end by themselves within the level window: not part of the level comparison */
  short: string[];
  /** Peak of four keys as the product plays them, measured on the presets from before the set */
  chordLimit: number;
  /** What the listening file plays for a preset whose name holds the word; melody otherwise */
  phrases: Array<[string, Phrase]>;
  /** Presets from before the set, with the energy and upward zero crossings of a held C-4 as they were */
  before: Record<string, [number, number]>;
}

const SN76477_TONES = ['Square Lead', 'Pulse Bass', 'Soft Pad', 'Tremolo', 'Coin'];
const SN76477_ONE_SHOTS = ['Laser', 'Explosion', 'Kick Drum', 'Snare Drum', 'Hi-Hat', 'Short Laser', 'Heavy Laser', 'Small Explosion', 'Big Explosion', 'Gun Shot', 'Coin', 'Jump', 'Bomb Drop'];
const SN76477_EFFECTS = SN76477_PROGRAM_NAMES.filter((name) => !SN76477_TONES.includes(name)).map((name) => `SN76477 ${name}`);
const SN76477_HITS = SN76477_ONE_SHOTS.map((name) => `SN76477 ${name}`);

const ROWS: Row[] = [
  {
    synthType: 'MAMEES5503', stem: 'ES5503', make: () => new ES5503Synth(), title: 'Ensoniq ES5503',
    atLeast: 16,
    unpitched: ['ES5503 Noise Buzz', 'ES5503 One Shot Noise Hit', 'ES5503 One Shot Click'],
    octaveBelow: ['ES5503 Swap Sine Saw', 'ES5503 Swap Pulse'],
    short: ['ES5503 One Shot Noise Hit', 'ES5503 One Shot Click'],
    // 'ES5503 Default' reaches 2.45: the engine does not clamp ("four notes pass 1.0 and the instrument volume comes after this")
    chordLimit: 2.5,
    phrases: [['Pad', 'chords'], ['Strings', 'chords'], ['Organ', 'chords'], ['Drone', 'chords'], ['Bass', 'bass'], ['Cycle', 'bass'], ['Pair', 'chords'], ['Hit', 'hits'], ['Click', 'hits'], ['Noise', 'hits']],
    before: { 'ES5503 Default': [4373.943, 1019] },
  },
  {
    synthType: 'MAMESN76477', stem: 'SN76477', make: () => new SN76477Synth(), title: 'SN76477',
    atLeast: 30,
    // A sound effect chip: only the plain tones are asked to sit on the key. The sweeps start or end on it.
    unpitched: SN76477_EFFECTS,
    octaveBelow: [],
    short: SN76477_HITS,
    // One sound for all keys: four keys are no louder than one
    chordLimit: 0.99,
    phrases: [['Bass', 'bass'], ['Pad', 'chords'], ['Drum', 'hits'], ['Hi-Hat', 'hits'], ['Shot', 'hits'], ['Coin', 'hits'], ['Jump', 'hits'], ['Short Laser', 'hits']],
    before: {},
  },
];

const PHRASES: Record<Phrase, Note[]> = {
  melody: [
    ...['C-4', 'E-4', 'G-4', 'C-5', 'G-4', 'E-4'].map((key, i) => ({ key, on: i * 0.3, off: i * 0.3 + 0.26 })),
    ...['C-4', 'E-4', 'G-4'].map((key) => ({ key, on: 1.8, off: 3 })),
  ],
  chords: [
    ...['C-3', 'G-3', 'E-4', 'C-5'].map((key) => ({ key, on: 0, off: 1.5 })),
    ...['A-2', 'A-3', 'E-4', 'C-5'].map((key) => ({ key, on: 1.6, off: 3 })),
  ],
  bass: ['C-2', 'C-2', 'G-2', 'C-3', 'A#2', 'G-2', 'C-2', 'C-3'].map((key, i) => ({ key, on: i * 0.375, off: i * 0.375 + 0.3 })),
  hits: ['C-4', 'C-4', 'C-3', 'C-4', 'C-5', 'C-4', 'C-3', 'C-3'].map((key, i) => ({ key, on: i * 0.375, off: i * 0.375 + 0.12 })),
};
const PHRASE_SECONDS = 4.2;

const presetsOf = (row: Chip) => {
  // An unregistered chip has no offset: the CEM3394 read 21 dB too quiet that way
  if (!SynthRegistry.get(row.synthType)) throw new Error(`${row.synthType} is not registered`);
  return MAME_CHIP_PRESETS.filter((p) => p.synthType === row.synthType)
    .map((p) => ({ name: p.name!, parameters: p.parameters as Record<string, unknown>, gain: 10 ** (getNormalizedVolume(row.synthType, p.volume) / 20) }));
};

describe.each(ROWS)('the presets of the $title', (row) => {
  const presets = presetsOf(row);

  it('all sound, and no two of them sound alike', async () => {
    expect(presets.length).toBeGreaterThanOrEqual(row.atLeast);
    const heard: Array<{ name: string; left: Float32Array }> = [];
    for (const p of presets) heard.push({ name: p.name, left: (await renderChip(row, p.parameters)).left });
    expect(heard.filter((h) => loudest(h.left) < 0.01).map((h) => h.name), 'silent').toEqual([]);
    const high: Array<{ name: string; left: Float32Array }> = [];
    for (const p of presets) high.push({ name: p.name, left: (await renderChip(row, p.parameters, ['C-5'])).left });
    const pairs = heard.flatMap((a, i) => heard.slice(i + 1).map((b) => ({ pair: `${a.name} / ${b.name}`, apart: apart(a.left, b.left) })));
    console.log(`${row.stem} closest pairs:\n` + [...pairs].sort((a, b) => a.apart - b.apart).slice(0, 8).map((p) => `${p.pair} ${p.apart.toFixed(2)}`).join('\n'));
    console.log(`${row.stem} share of the sound on the partials of the key, at C-4 and at C-5:\n` + heard.map((h, i) => `${h.name} ${onTheKey(h.left).toFixed(2)} ${onTheKey(high[i].left, 3).toFixed(2)}`).join('\n'));
    const now = heard.map((h) => [h.name, h.left.reduce((sum, v) => sum + v * v, 0), h.left.reduce((n, v, i, a) => n + (i > 0 && a[i - 1] < 0 && v >= 0 ? 1 : 0), 0)] as const);
    console.log(`${row.stem} fingerprints:\n` + now.map(([name, energy, crossings]) => `'${name}': [${energy.toFixed(3)}, ${crossings}],`).join('\n'));
    expect(pairs.filter((p) => p.apart < 0.3).map((p) => `${p.pair} ${p.apart.toFixed(2)}`)).toEqual([]);
    const below = (name: string) => (row.octaveBelow.includes(name) ? 1 : 0);
    const pitched = (name: string) => !row.unpitched.includes(name) && !(name in row.before);
    expect(heard.filter((h) => pitched(h.name) && onTheKey(h.left, 2 - below(h.name)) < 0.9).map((h) => h.name), 'off the key at C-4').toEqual([]);
    expect(high.filter((h) => pitched(h.name) && onTheKey(h.left, 3 - below(h.name)) < 0.9).map((h) => h.name), 'off the key at C-5').toEqual([]);
    for (const [name, [energy, crossings]] of Object.entries(row.before)) {
      const mine = now.find((n) => n[0] === name);
      expect(mine, `${name} is still there`).toBeDefined();
      expect(Math.abs(mine![1] / energy - 1), `${name} energy`).toBeLessThan(0.001);
      expect(mine![2], `${name} crossings`).toBe(crossings);
    }
  }, 240000);

  it('are level within 6 dB, and one key at full velocity stays below full scale in the product', async () => {
    const rows: Array<{ name: string; level: number; key: number; chord: number }> = [];
    for (const p of presets) {
      const one = await renderChip(row, p.parameters);
      const four = await renderChip(row, p.parameters, ['C-4', 'E-4', 'G-4', 'C-5'], 1, 0.2);
      rows.push({ name: p.name, level: Math.max(loudest(one.left), loudest(one.right)) * p.gain, key: Math.max(peak(one.left), peak(one.right)) * p.gain, chord: Math.max(peak(four.left), peak(four.right)) * p.gain });
    }
    console.log(`${row.stem} level and peak of one key and peak of four, as the product plays them:\n` + rows.map((r) => `${r.name}|${r.level.toFixed(4)}|${r.key.toFixed(3)}|${r.chord.toFixed(3)}`).join('\n'));
    expect(rows.filter((r) => r.key >= 0.99).map((r) => `${r.name} ${r.key.toFixed(3)}`), 'one key at full scale').toEqual([]);
    expect(rows.filter((r) => r.chord > row.chordLimit).map((r) => `${r.name} ${r.chord.toFixed(3)}`), 'a chord louder than before').toEqual([]);
    const levels = rows.filter((r) => !row.short.includes(r.name)).map((r) => r.level);
    expect(Math.max(...levels) / Math.min(...levels), 'loudest over quietest').toBeLessThan(2);
  }, 240000);

  it.skipIf(!process.env.CHIP_PRESET_LISTEN)('listening file', async () => {
    const folder = process.env.CHIP_PRESET_LISTEN!;
    mkdirSync(folder, { recursive: true });
    const takes: Array<{ name: string; left: Float32Array; right: Float32Array }> = [];
    for (const p of presets) {
      const phrase = row.phrases.find(([word]) => p.name.includes(word))?.[1] ?? 'melody';
      const { left, right } = await renderNotes(row, p.parameters, PHRASES[phrase], PHRASE_SECONDS);
      takes.push({ name: `${p.name}  keys ${PHRASES[phrase].map((n) => n.key).join(' ')}`, left: left.map((v) => v * p.gain), right: right.map((v) => v * p.gain) });
    }
    const top = Math.max(...takes.map((t) => Math.max(peak(t.left), peak(t.right))));
    const gain = 0.7 / top;
    const frames = takes.reduce((sum, t) => sum + t.left.length, 0);
    const wav = Buffer.alloc(44 + frames * 4);
    wav.write('RIFF', 0); wav.writeUInt32LE(36 + frames * 4, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(RATE * 4, 28);
    wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(frames * 4, 40);
    let at = 0;
    const lines: string[] = [];
    for (const t of takes) {
      const seconds = at / RATE;
      lines.push(`${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}  ${t.name}  level ${(loudest(t.left) * gain).toFixed(3)}  peak ${(Math.max(peak(t.left), peak(t.right)) * gain).toFixed(3)}`);
      for (let i = 0; i < t.left.length; i++, at++) {
        wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, t.left[i] * gain)) * 32767), 44 + at * 4);
        wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, t.right[i] * gain)) * 32767), 46 + at * 4);
      }
    }
    writeFileSync(join(folder, `${row.title} - all presets.wav`), wav);
    writeFileSync(join(folder, `${row.title} - all presets.txt`), lines.join('\n') + '\n');
    expect(takes.filter((t) => loudest(t.left) * gain < 0.01).map((t) => t.name), 'not heard in the file').toEqual([]);
  }, 240000);
});

/** Chips that still wait for a full set: what their few presets must hold already */
const FEW: Array<Chip & { /** no sound on the real chip */ silent?: string; /** one sound on the real chip */ same?: string }> = [
  { synthType: 'MAMEAstrocade', stem: 'Astrocade', make: () => new AstrocadeSynth() },
  // AUDC 0 holds the output at a constant level, and AUDC 4 and 5 are the same divide-by-two tone: facts of the TIA, and every built-in program stays in the list
  { synthType: 'MAMETIA', stem: 'TIA', make: () => new TIASynth(), silent: 'TIA Constant', same: 'TIA Square / TIA Pure Alt' },
  { synthType: 'MAMETMS36XX', stem: 'TMS36XX', make: () => new TMS36XXSynth() },
  { synthType: 'CEM3394', stem: 'CEM3394', make: () => new CEM3394Synth() },
];

describe.each(FEW)('the few presets of the $stem', (chip) => {
  it('sound, differ, and play one key at a usable level below full scale in the product', async () => {
    const heard: Array<{ name: string; left: Float32Array; level: number; top: number }> = [];
    for (const p of presetsOf(chip)) {
      const { left, right } = await renderChip(chip, p.parameters);
      heard.push({ name: p.name, left, level: Math.max(loudest(left), loudest(right)) * p.gain, top: Math.max(peak(left), peak(right)) * p.gain });
    }
    const pairs = heard.flatMap((a, i) => heard.slice(i + 1).map((b) => `${a.name} / ${b.name} ${apart(a.left, b.left).toFixed(2)}`));
    console.log([...heard.map((h) => `${h.name} level ${h.level.toFixed(4)} peak ${h.top.toFixed(3)}`), ...pairs].join('\n'));
    expect(pairs.filter((p) => Number(p.split(' ').pop()) < 0.3), 'alike').toEqual(chip.same ? [`${chip.same} 0.00`] : []);
    // Held, after the step of the key-on
    expect(heard.filter((h) => loudest(h.left.subarray(RATE / 5, RATE)) < 0.0001).map((h) => h.name), 'silent').toEqual(chip.silent ? [chip.silent] : []);
    expect(heard.filter((h) => h.name !== chip.silent && h.level < 0.1).map((h) => `${h.name} ${h.level.toFixed(4)}`), 'quiet').toEqual([]);
    expect(heard.filter((h) => h.top >= 0.99).map((h) => `${h.name} ${h.top.toFixed(3)}`), 'full scale').toEqual([]);
  }, 60000);
});

it.each(['SN76477 Laser', 'SN76477 Explosion', 'SN76477 Engine', 'SN76477 Siren', 'Astrocade Noise Buzz', 'Astrocade Noise Rumble', 'TIA Square', 'TIA Buzz'])('%s loads the built-in sound of that kind', (name) => {
  const preset = MAME_CHIP_PRESETS.find((p) => p.name === name)!;
  const program = (preset.parameters as { _program: number })._program;
  const words = name.split(' ').slice(1);
  const loaded = CHIP_SYNTH_DEFS[preset.synthType!].presetNames![program];
  expect(words.some((word) => loaded.includes(word)), `${name} loads ${loaded}`).toBe(true);
});
