/**
 * Preset banks for the SID synths: C64SID, FurnaceC64, FurnaceSID6581, FurnaceSID8580 (one recipe list, the filter
 * cutoff fitted per chip model) and FurnaceSID3 (the voice in the instrument's own SID3 record, which the panel edits;
 * macros only for what moves).
 *
 * Only fields the engine applies are used: the c64 and sid3 blocks as FurnaceInstrumentEncoder writes it and the macros the
 * platforms read each tick (third-party/furnace-master/src/engine/platform/c64.cpp, sid3.cpp). Ring modulation and
 * hard sync are left out: they need a second voice, and a preset plays one.
 * Render check: __tests__/sidPresets.test.ts. Nobody has listened to these yet.
 */
import type { InstrumentPreset, FurnaceMacro, FurnaceC64Config, FurnaceSID3Config, SynthType } from '../../types/instrument';
import type { SynthPreset } from '../synthPresets/types';
import { FurnaceChipType } from '../../engine/chips/FurnaceChipEngine';

export type SidPresetGroup = 'Bass' | 'Lead' | 'Pad' | 'Arpeggio' | 'Drums' | 'Effects';
export type SidBankSynthType = 'C64SID' | 'FurnaceC64' | 'FurnaceSID6581' | 'FurnaceSID8580' | 'FurnaceSID3';

type Preset = InstrumentPreset['config'];

// Macro slots (DIV_MACRO_* order, the order the encoder writes them in)
const ARP = 1, DUTY = 2, WAVE = 3, PITCH = 4, ALG = 8, PAN_L = 12, PAN_R = 13;

const DIV_INS_SID3 = 66;
const TRI = 1, SAW = 2, PUL = 4, NOI = 8, SPECIAL = 16;

/** A macro: `loop` is the step it loops back to (-1 = play once), `speed` the ticks per step. */
export function macro(code: number, data: number[], loop = -1, speed = 1, delay = 0): FurnaceMacro {
  return { code, type: 0, data, loop, release: -1, mode: 0, speed, delay };
}
export const rep = (value: number, count: number): number[] => new Array<number>(count).fill(value);
/**
 * An absolute note in an arpeggio macro (the pitch no longer follows the key): drums and effects.
 * The engine adds 60 to a fixed step (engine.cpp calcArp), and its note number is MIDI + 48.
 */
export const fixed = (midi: number): number => (midi - 12) | 0x40000000;
/** One triangle cycle between lo and hi in 2 * half steps. */
function triangle(lo: number, hi: number, half: number): number[] {
  const up = Array.from({ length: half }, (_, i) => Math.round(lo + ((hi - lo) * i) / half));
  const down = Array.from({ length: half }, (_, i) => Math.round(hi - ((hi - lo) * i) / half));
  return [...up, ...down];
}
/** Vibrato after `delay` ticks: the pitch macro is an offset from the note. */
export const vibrato = (depth: number, delay = 14): FurnaceMacro =>
  macro(PITCH, [0, depth, 2 * depth, depth, 0, -depth, -2 * depth, -depth], 0, 1, delay);
export const arp = (notes: number[], speed = 1, loop = 0): FurnaceMacro => macro(ARP, notes, loop, speed);

// ── C64 (6581 / 8580) ────────────────────────────────────────────────────────

type FilterMode = 'lp' | 'bp' | 'hp';
interface C64Recipe {
  name: string;
  group: SidPresetGroup;
  wave: number;
  adsr: [number, number, number, number];
  duty?: number;
  /** Filter mode, cutoff in 8580 register units (about 6 Hz each), resonance 0-15. */
  filter?: [FilterMode, number, number];
  /** Pulse width sweep: step per tick and ticks per half cycle. */
  pwm?: [number, number];
  /** Relative cutoff steps per tick, in 8580 units. */
  cutoffSteps?: { data: number[]; loop?: number };
  macros?: FurnaceMacro[];
  volume?: number;
}

/** The 6581 cutoff register is far from linear: nearly closed below 300, then about 280 units per octave. */
function cutoff6581(cut8580: number): number {
  const hz = Math.max(cut8580 * 6, 300);
  return Math.max(0, Math.min(2047, Math.round(350 + 280 * Math.log2(hz / 300))));
}

const C64_RECIPES: C64Recipe[] = [
  // Bass
  { name: 'Round Triangle Sub', group: 'Bass', wave: TRI, adsr: [0, 9, 12, 4] },
  { name: 'Filtered Saw Bass', group: 'Bass', wave: SAW, adsr: [0, 8, 10, 3], filter: ['lp', 220, 8] },
  { name: 'Plucked Filter Bass', group: 'Bass', wave: SAW, adsr: [0, 8, 5, 3], filter: ['lp', 700, 10], cutoffSteps: { data: rep(-40, 14) } },
  { name: 'Square Sub Bass', group: 'Bass', wave: PUL, duty: 2048, adsr: [0, 8, 12, 3], filter: ['lp', 300, 2] },
  { name: 'Thin Pulse Bass', group: 'Bass', wave: PUL, duty: 400, adsr: [0, 6, 9, 3] },
  { name: 'Sweeping Pulse Bass', group: 'Bass', wave: PUL, duty: 1200, adsr: [0, 8, 11, 4], pwm: [40, 16], filter: ['lp', 450, 6] },
  { name: 'Resonant Squelch Bass', group: 'Bass', wave: SAW, adsr: [0, 9, 8, 3], filter: ['lp', 160, 15], cutoffSteps: { data: [...rep(60, 5), ...rep(-25, 10)] } },
  { name: 'Noise Click Pulse Bass', group: 'Bass', wave: PUL, duty: 1600, adsr: [0, 8, 9, 3], filter: ['lp', 500, 4], macros: [macro(WAVE, [NOI, PUL])] },
  { name: 'Octave Drop Bass', group: 'Bass', wave: PUL, duty: 1024, adsr: [0, 7, 10, 3], macros: [arp([12, 12, 0], 1, -1)] },
  { name: 'Hollow Band Bass', group: 'Bass', wave: PUL, duty: 2048, adsr: [0, 8, 10, 4], filter: ['bp', 300, 8] },
  // Lead
  { name: 'Wide Pulse Vibrato Lead', group: 'Lead', wave: PUL, duty: 2048, adsr: [0, 6, 12, 5], macros: [vibrato(4)] },
  { name: 'Narrow Pulse Lead', group: 'Lead', wave: PUL, duty: 300, adsr: [0, 5, 11, 4] },
  { name: 'Sweeping Pulse Lead', group: 'Lead', wave: PUL, duty: 1400, adsr: [0, 6, 12, 5], pwm: [48, 20] },
  { name: 'Bright Saw Vibrato Lead', group: 'Lead', wave: SAW, adsr: [0, 7, 11, 5], macros: [vibrato(5, 18)] },
  { name: 'Soft Triangle Flute', group: 'Lead', wave: TRI, adsr: [3, 6, 13, 6], macros: [vibrato(3, 24)] },
  { name: 'Breathy Triangle Flute', group: 'Lead', wave: TRI, adsr: [1, 6, 12, 6], macros: [macro(WAVE, [NOI, TRI])] },
  { name: 'Resonant Saw Lead', group: 'Lead', wave: SAW, adsr: [0, 7, 11, 5], filter: ['lp', 900, 12] },
  { name: 'High Pass Buzz Lead', group: 'Lead', wave: SAW, adsr: [0, 6, 12, 4], filter: ['hp', 500, 6] },
  { name: 'Nasal Band Lead', group: 'Lead', wave: PUL, duty: 800, adsr: [0, 6, 12, 5], filter: ['bp', 500, 12] },
  { name: 'Slow Opening Brass', group: 'Lead', wave: SAW, adsr: [4, 8, 11, 5], filter: ['lp', 200, 4], cutoffSteps: { data: rep(22, 18) } },
  // Pad
  { name: 'Slow Pulse Strings', group: 'Pad', wave: PUL, duty: 1600, adsr: [9, 8, 12, 10], pwm: [12, 48], filter: ['lp', 800, 2] },
  { name: 'Warm Saw Pad', group: 'Pad', wave: SAW, adsr: [10, 8, 12, 11], filter: ['lp', 420, 2] },
  { name: 'Glass Triangle Pad', group: 'Pad', wave: TRI, adsr: [8, 8, 13, 12] },
  { name: 'Breathing Filter Pad', group: 'Pad', wave: PUL, duty: 1800, adsr: [7, 8, 12, 10], filter: ['lp', 300, 7], cutoffSteps: { data: [...rep(10, 40), ...rep(-10, 40)], loop: 0 } },
  { name: 'Hollow Square Pad', group: 'Pad', wave: PUL, duty: 2048, adsr: [9, 8, 12, 10], filter: ['hp', 200, 0] },
  { name: 'Shimmering Pulse Pad', group: 'Pad', wave: PUL, duty: 1500, adsr: [8, 8, 12, 10], pwm: [90, 6] },
  { name: 'Dark Rising Pad', group: 'Pad', wave: SAW, adsr: [9, 8, 13, 11], filter: ['lp', 120, 9], cutoffSteps: { data: rep(4, 120) } },
  // Arpeggio
  { name: 'Major Chord Arpeggio', group: 'Arpeggio', wave: PUL, duty: 2048, adsr: [0, 6, 10, 4], macros: [arp([0, 4, 7])] },
  { name: 'Minor Chord Saw Arpeggio', group: 'Arpeggio', wave: SAW, adsr: [0, 6, 10, 4], macros: [arp([0, 3, 7])] },
  { name: 'Octave Flicker Arpeggio', group: 'Arpeggio', wave: PUL, duty: 600, adsr: [0, 6, 10, 4], macros: [arp([0, 12])] },
  { name: 'Slow Seventh Triangle Arpeggio', group: 'Arpeggio', wave: TRI, adsr: [0, 7, 12, 5], macros: [arp([0, 4, 7, 10], 3)] },
  { name: 'Sweeping Major Arpeggio', group: 'Arpeggio', wave: PUL, duty: 1400, adsr: [0, 7, 11, 5], pwm: [40, 18], macros: [arp([0, 4, 7, 12, 7, 4], 2)] },
  { name: 'Plucked Minor Arpeggio', group: 'Arpeggio', wave: PUL, duty: 900, adsr: [0, 8, 2, 6], macros: [arp([0, 3, 7, 12])] },
  { name: 'Suspended Band Arpeggio', group: 'Arpeggio', wave: SAW, adsr: [0, 6, 11, 5], filter: ['bp', 600, 8], macros: [arp([0, 5, 7], 2)] },
  // Drums
  { name: 'Kick Drum', group: 'Drums', wave: TRI, duty: 2048, adsr: [0, 6, 0, 3], volume: -6, macros: [macro(WAVE, [NOI, PUL, TRI]), macro(ARP, [72, 50, 45, 41, 38, 36, 34, 33, 32, 31].map(fixed))] },
  { name: 'Snare Drum', group: 'Drums', wave: NOI, duty: 2048, adsr: [0, 6, 0, 5], volume: -6, macros: [macro(WAVE, [NOI, PUL, NOI]), macro(ARP, [84, 55, 80, 78, 76].map(fixed))] },
  { name: 'Closed Hi-Hat', group: 'Drums', wave: NOI, adsr: [0, 2, 0, 1], volume: -6, macros: [macro(ARP, [fixed(100)])] },
  { name: 'Open Hi-Hat', group: 'Drums', wave: NOI, adsr: [0, 7, 0, 7], volume: -6, macros: [macro(ARP, [fixed(100)])], filter: ['hp', 1200, 0] },
  { name: 'Low Tom', group: 'Drums', wave: TRI, adsr: [0, 7, 0, 5], volume: -6, macros: [macro(ARP, [52, 50, 48, 47, 46, 45, 44].map(fixed), -1, 2)] },
  { name: 'High Tom', group: 'Drums', wave: TRI, adsr: [0, 6, 0, 4], volume: -6, macros: [macro(ARP, [66, 64, 62, 61, 60, 59, 58].map(fixed), -1, 2)] },
  { name: 'Rim Click', group: 'Drums', wave: PUL, duty: 1024, adsr: [0, 1, 0, 1], volume: -6, macros: [macro(ARP, [96, 84].map(fixed))] },
  // Effects
  { name: 'Laser Zap', group: 'Effects', wave: SAW, adsr: [0, 7, 0, 4], macros: [arp([24, 20, 16, 12, 8, 4, 0, -4, -8, -12, -16, -20, -24], 1, -1)] },
  { name: 'Two Tone Alarm', group: 'Effects', wave: PUL, duty: 2048, adsr: [0, 0, 15, 2], macros: [arp([0, 5], 8)] },
  { name: 'Falling Whistle', group: 'Effects', wave: TRI, adsr: [0, 0, 15, 6], macros: [arp(Array.from({ length: 37 }, (_, i) => 12 - i), 3, -1)] },
  { name: 'Computer Chatter', group: 'Effects', wave: PUL, duty: 1024, adsr: [0, 0, 15, 2], macros: [arp([0, 19, 7, 24, 3, 15, 10, 22], 2)] },
  { name: 'Power Up Run', group: 'Effects', wave: PUL, duty: 1400, adsr: [0, 9, 8, 4], macros: [arp([0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24], 2, -1)] },
  { name: 'Wind Noise', group: 'Effects', wave: NOI, adsr: [8, 8, 12, 9], filter: ['bp', 500, 10], cutoffSteps: { data: [...rep(12, 30), ...rep(-12, 30)], loop: 0 } },
  { name: 'Noise Explosion', group: 'Effects', wave: NOI, adsr: [0, 11, 0, 10], filter: ['lp', 900, 2], macros: [macro(ARP, [70, 66, 62, 58, 54, 50, 46, 42, 38, 34].map(fixed), -1, 3)] },
];

function c64Preset(r: C64Recipe, synthType: SidBankSynthType, chipType: number, is6581: boolean): Preset {
  const [a, d, s, rel] = r.adsr;
  const filtered = !!r.filter;
  const [mode, cut, res] = r.filter ?? ['lp', 1024, 0];
  const c64: FurnaceC64Config = {
    triOn: !!(r.wave & TRI), sawOn: !!(r.wave & SAW), pulseOn: !!(r.wave & PUL), noiseOn: !!(r.wave & NOI),
    a, d, s, r: rel,
    duty: r.duty ?? 2048,
    // Without this the chip never takes the pulse width at note-on, and a pulse voice on a fresh chip is silent.
    resetDuty: true,
    ringMod: false, oscSync: false,
    toFilter: filtered, initFilter: filtered,
    filterCutoff: is6581 ? cutoff6581(cut) : cut, filterResonance: res,
    filterLP: filtered && mode === 'lp', filterBP: filtered && mode === 'bp', filterHP: filtered && mode === 'hp',
    filterCh3Off: false,
  };
  const macros: FurnaceMacro[] = [...(r.macros ?? [])];
  // The chip subtracts a relative duty step, so a positive step narrows the pulse.
  if (r.pwm) macros.push(macro(DUTY, [...rep(r.pwm[0], r.pwm[1]), ...rep(-r.pwm[0], r.pwm[1])], 0));
  if (r.cutoffSteps) {
    const k = is6581 ? 0.45 : 1;
    macros.push(macro(ALG, r.cutoffSteps.data.map((v) => Math.round(v * k) || Math.sign(v)), r.cutoffSteps.loop ?? -1));
  }
  return {
    type: 'synth' as const, name: r.name, synthType, volume: r.volume ?? -8, pan: 0, effects: [],
    furnace: { chipType, c64, ...(macros.length ? { macros } : {}) },
  };
}

// ── SID3 (macros only) ───────────────────────────────────────────────────────

interface Sid3Recipe {
  name: string;
  group: SidPresetGroup;
  wave: number;
  /** Special wave index (with the SPECIAL wave bit): 0 sine, 1 half sine, 3 quarter sine, 4 squished sine, 6 half saw, 8 cubed saw, 18 absolute triangle. */
  special?: number;
  /** Wave mix mode: 0 = as the 8580, 1 AND, 2 OR, 3 XOR, 4 sum. */
  mix?: number;
  /** Pulse width 0-65535. */
  duty?: number;
  /** Attack, decay, sustain level, sustain rate, release: 0-255 each. */
  adsr: [number, number, number, number, number];
  macros?: FurnaceMacro[];
  volume?: number;
}

const dutySweep = (lo: number, hi: number, half: number): FurnaceMacro => macro(DUTY, triangle(lo, hi, half), 0);

const SID3_RECIPES: Sid3Recipe[] = [
  // Bass
  { name: 'Pure Sine Sub', group: 'Bass', wave: SPECIAL, special: 0, adsr: [0, 40, 220, 0, 20] },
  { name: 'Solid Saw Bass', group: 'Bass', wave: SAW, adsr: [0, 60, 180, 0, 20] },
  { name: 'Square Bass', group: 'Bass', wave: PUL, duty: 32768, adsr: [0, 60, 180, 0, 20] },
  { name: 'Thin Pulse Bass', group: 'Bass', wave: PUL, duty: 6000, adsr: [0, 50, 170, 0, 20] },
  { name: 'Cubed Saw Bass', group: 'Bass', wave: SPECIAL, special: 8, adsr: [0, 60, 190, 0, 20] },
  { name: 'Half Sine Bass', group: 'Bass', wave: SPECIAL, special: 1, adsr: [0, 60, 200, 0, 20] },
  { name: 'Sweeping Pulse Bass', group: 'Bass', wave: PUL, adsr: [0, 60, 190, 0, 25], macros: [dutySweep(9000, 40000, 20)] },
  { name: 'Octave Drop Bass', group: 'Bass', wave: PUL, duty: 16000, adsr: [0, 50, 180, 0, 20], macros: [arp([12, 12, 0], 1, -1)] },
  // Lead
  { name: 'Pure Sine Vibrato Lead', group: 'Lead', wave: SPECIAL, special: 0, adsr: [0, 40, 210, 0, 40], macros: [vibrato(4)] },
  { name: 'Wide Pulse Vibrato Lead', group: 'Lead', wave: PUL, duty: 32768, adsr: [0, 50, 190, 0, 40], macros: [vibrato(4)] },
  { name: 'Sweeping Pulse Lead', group: 'Lead', wave: PUL, adsr: [0, 50, 190, 0, 40], macros: [dutySweep(8000, 44000, 24)] },
  { name: 'Bright Saw Lead', group: 'Lead', wave: SAW, adsr: [0, 60, 180, 0, 40], macros: [vibrato(5, 18)] },
  { name: 'Soft Triangle Flute', group: 'Lead', wave: TRI, adsr: [30, 50, 210, 0, 50], macros: [vibrato(3, 24)] },
  { name: 'Half Saw Lead', group: 'Lead', wave: SPECIAL, special: 6, adsr: [0, 50, 190, 0, 40] },
  { name: 'Saw Against Pulse Lead', group: 'Lead', wave: SAW | PUL, mix: 3, duty: 20000, adsr: [0, 50, 190, 0, 40] },
  { name: 'Stacked Saw Pulse Lead', group: 'Lead', wave: SAW | PUL, mix: 4, duty: 26000, adsr: [0, 50, 180, 0, 40] },
  { name: 'Squished Sine Lead', group: 'Lead', wave: SPECIAL, special: 4, adsr: [0, 50, 200, 0, 40], macros: [vibrato(3, 20)] },
  { name: 'Narrow Pulse Lead', group: 'Lead', wave: PUL, duty: 4500, adsr: [0, 40, 190, 0, 30] },
  // Pad
  { name: 'Slow Sine Pad', group: 'Pad', wave: SPECIAL, special: 0, adsr: [120, 80, 220, 0, 130] },
  { name: 'Slow Pulse Strings', group: 'Pad', wave: PUL, adsr: [110, 80, 200, 0, 120], macros: [dutySweep(14000, 46000, 60)] },
  { name: 'Warm Saw Pad', group: 'Pad', wave: SAW, adsr: [130, 80, 190, 0, 130] },
  { name: 'Quarter Sine Organ Pad', group: 'Pad', wave: SPECIAL, special: 3, adsr: [90, 80, 210, 0, 110], macros: [arp([-12])] }, // the wave repeats twice a cycle: an octave down plays the key
  { name: 'Triangle Pulse Blend Pad', group: 'Pad', wave: TRI | PUL, mix: 4, duty: 30000, adsr: [110, 80, 200, 0, 120] },
  { name: 'Drifting Stereo Pad', group: 'Pad', wave: TRI, adsr: [110, 80, 210, 0, 130], macros: [macro(PAN_L, triangle(60, 255, 40), 0), macro(PAN_R, triangle(255, 60, 40), 0)] },
  // Arpeggio
  { name: 'Major Chord Arpeggio', group: 'Arpeggio', wave: PUL, duty: 32768, adsr: [0, 50, 180, 0, 30], macros: [arp([0, 4, 7])] },
  { name: 'Minor Chord Saw Arpeggio', group: 'Arpeggio', wave: SAW, adsr: [0, 50, 180, 0, 30], macros: [arp([0, 3, 7])] },
  { name: 'Octave Flicker Arpeggio', group: 'Arpeggio', wave: PUL, duty: 9000, adsr: [0, 50, 180, 0, 30], macros: [arp([0, 12])] },
  { name: 'Slow Seventh Sine Arpeggio', group: 'Arpeggio', wave: SPECIAL, special: 0, adsr: [0, 50, 210, 0, 40], macros: [arp([0, 4, 7, 10], 3)] },
  { name: 'Sweeping Major Arpeggio', group: 'Arpeggio', wave: PUL, adsr: [0, 50, 190, 0, 40], macros: [arp([0, 4, 7, 12, 7, 4], 2), dutySweep(9000, 42000, 18)] },
  { name: 'Suspended Triangle Arpeggio', group: 'Arpeggio', wave: TRI, adsr: [0, 50, 210, 0, 40], macros: [arp([0, 5, 7], 2)] },
  // Drums
  { name: 'Sine Kick Drum', group: 'Drums', wave: SPECIAL, special: 0, adsr: [0, 45, 0, 0, 30], macros: [macro(ARP, [60, 50, 45, 41, 38, 36, 34, 33, 32, 31].map(fixed))] },
  { name: 'Snare Drum', group: 'Drums', wave: NOI, adsr: [0, 45, 0, 0, 40], macros: [macro(WAVE, [NOI, TRI, NOI]), macro(ARP, [84, 55, 80, 78, 76].map(fixed))] },
  { name: 'Closed Hi-Hat', group: 'Drums', wave: NOI, adsr: [0, 14, 0, 0, 10], macros: [macro(ARP, [fixed(100)])] },
  { name: 'Open Hi-Hat', group: 'Drums', wave: NOI, adsr: [0, 70, 0, 0, 70], macros: [macro(ARP, [fixed(102)])] },
  { name: 'Low Tom', group: 'Drums', wave: TRI, adsr: [0, 60, 0, 0, 50], macros: [macro(ARP, [52, 50, 48, 47, 46, 45, 44].map(fixed), -1, 2)] },
  { name: 'High Tom', group: 'Drums', wave: TRI, adsr: [0, 50, 0, 0, 40], macros: [macro(ARP, [66, 64, 62, 61, 60, 59, 58].map(fixed), -1, 2)] },
  // Effects
  { name: 'Laser Zap', group: 'Effects', wave: SAW, adsr: [0, 60, 0, 0, 40], macros: [arp([24, 20, 16, 12, 8, 4, 0, -4, -8, -12, -16, -20, -24], 1, -1)] },
  { name: 'Two Tone Alarm', group: 'Effects', wave: PUL, duty: 32768, adsr: [0, 0, 255, 0, 20], macros: [arp([0, 5], 8)] },
  { name: 'Falling Whistle', group: 'Effects', wave: SPECIAL, special: 0, adsr: [0, 0, 255, 0, 60], macros: [arp(Array.from({ length: 37 }, (_, i) => 12 - i), 3, -1)] },
  { name: 'Computer Chatter', group: 'Effects', wave: PUL, duty: 16000, adsr: [0, 0, 255, 0, 20], macros: [arp([0, 19, 7, 24, 3, 15, 10, 22], 2)] },
  { name: 'Power Up Run', group: 'Effects', wave: PUL, duty: 22000, adsr: [0, 90, 130, 0, 40], macros: [arp([0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24], 2, -1)] },
  { name: 'Noise Explosion', group: 'Effects', wave: NOI, adsr: [0, 120, 0, 0, 110], macros: [macro(ARP, [70, 66, 62, 58, 54, 50, 46, 42, 38, 34].map(fixed), -1, 3)] },
];

// Volume 0 dB: the SID3 output is about a third of the C64's at the same level.
function sid3Preset(r: Sid3Recipe): Preset {
  const [a, d, s, sr, rel] = r.adsr;
  // The voice goes in the record, never in one-step macros: a macro overrides the record on the first tick, and the
  // panel edits the record, so its wave, envelope, mix and width controls did nothing on these presets.
  const sid3: FurnaceSID3Config = {
    triOn: (r.wave & TRI) !== 0, sawOn: (r.wave & SAW) !== 0, pulseOn: (r.wave & PUL) !== 0, noiseOn: (r.wave & NOI) !== 0,
    specialWaveOn: (r.wave & SPECIAL) !== 0, specialWave: r.special ?? 0,
    a, d, s, sr, r: rel, mixMode: r.mix ?? 0, duty: r.duty ?? 32768, dutyIsAbs: true, resetDuty: false,
    ringMod: false, oscSync: false, phaseMod: false, ringModSource: 0, syncSource: 0, phaseModSource: 0,
    oneBitNoise: false, separateNoisePitch: false, doWavetable: false, phaseInv: 0, feedback: 0, filters: [],
  };
  return {
    type: 'synth' as const, name: r.name, synthType: 'FurnaceSID3' as const, volume: r.volume ?? 0, pan: 0, effects: [],
    furnace: { chipType: FurnaceChipType.SID, divInsType: DIV_INS_SID3, sid3, macros: r.macros ?? [] },
  };
}

// ── Banks ────────────────────────────────────────────────────────────────────

const GROUPS = new WeakMap<object, SidPresetGroup>();
function bank(presets: Preset[], recipes: readonly { group: SidPresetGroup }[]): Preset[] {
  presets.forEach((p, i) => GROUPS.set(p, recipes[i].group));
  return presets;
}
const c64Bank = (synthType: SidBankSynthType, chipType: number, is6581: boolean): Preset[] =>
  bank(C64_RECIPES.map((r) => c64Preset(r, synthType, chipType, is6581)), C64_RECIPES);

/** One bank per synth type. A C64SID voice plays its preset on the Furnace 6581 (InstrumentFactory). */
export const SID_PRESET_BANKS: Record<SidBankSynthType, Preset[]> = {
  C64SID: c64Bank('C64SID', FurnaceChipType.SID_6581, true),
  FurnaceC64: c64Bank('FurnaceC64', FurnaceChipType.SID, true),
  FurnaceSID6581: c64Bank('FurnaceSID6581', FurnaceChipType.SID_6581, true),
  FurnaceSID8580: c64Bank('FurnaceSID8580', FurnaceChipType.SID_8580, false),
  FurnaceSID3: bank(SID3_RECIPES.map(sid3Preset), SID3_RECIPES),
};

export const SID_BANK_PRESETS: Preset[] = Object.values(SID_PRESET_BANKS).flat();

/** The preset's group (its submenu in the preset dropdown). */
export function sidPresetGroup(preset: object): SidPresetGroup | undefined {
  return GROUPS.get(preset);
}

const SYNTH_PRESET_CATEGORY: Record<SidPresetGroup, SynthPreset['category']> = {
  Bass: 'bass', Lead: 'lead', Pad: 'pad', Arpeggio: 'pluck', Drums: 'drum', Effects: 'fx',
};

/** The same banks in the by-synth-type list shape (synthPresets/allPresets.ts): the config is spread onto the instrument. */
export function sidSynthPresets(synthType: SynthType): SynthPreset[] | undefined {
  const presets = (SID_PRESET_BANKS as Record<string, Preset[] | undefined>)[synthType];
  return presets?.map((p, i) => {
    const group = GROUPS.get(p) ?? 'Lead';
    return {
      id: `${synthType}-bank-${i}`, name: p.name ?? '', description: `${group} preset`, category: SYNTH_PRESET_CATEGORY[group],
      genre: group, config: { furnace: p.furnace },
    };
  });
}
