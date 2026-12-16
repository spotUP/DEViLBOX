import type { TB303Config } from '@typedefs/instrument';

/**
 * DB-303 panel control key -> Oomek Aggressor 3o3 (Devil Fish build) global
 * parameter index, from the machine table in
 * third-party/buzzmachines-master/Oomek/Aggressor/303_devilfish.cpp.
 * Buzz3o3 and Buzz3o3DF both run this machine, so both get all 17 controls.
 * The panel enables only these keys; BuzzmachineGenerator.applyTB303Config
 * writes every index.
 */
export const BUZZ3O3_PARAM_INDEX = {
  waveform: 0,        // OscType (saw / square switch)
  cutoff: 1,
  resonance: 2,
  envMod: 3,
  decay: 4,
  accent: 5,          // Accent Level
  tuning: 6,          // Finetune
  volume: 7,
  accentDecay: 8,
  vegDecay: 9,
  vegSustain: 10,
  softAttack: 11,
  filterTracking: 12,
  highResonance: 13,  // Hi-Res switch
  slideTime: 14,
  muffler: 15,        // 0 off, 1 soft, 2 hard
  sweepSpeed: 16,     // 0 fast, 1 normal, 2 slow
} as const;

export const BUZZ3O3_PARAMS: ReadonlySet<string> = new Set(Object.keys(BUZZ3O3_PARAM_INDEX));

const MUFFLER_BY_PARAM = ['off', 'soft', 'hard'] as const;
const SWEEP_BY_PARAM = ['fast', 'normal', 'slow'] as const;

/**
 * Inverse of BuzzmachineGenerator.applyTB303Config: turn raw Aggressor machine
 * parameters (a Buzz preset) into the DB-303 panel config the knobs read.
 * Indices the preset does not set keep the value from `base`. Without this,
 * a header preset moved the machine but no knob, and the next panel edit
 * wrote the old knob values back over the preset (2026-12-16).
 */
export function buzz3o3ParamsToTB303(params: Record<number, number>, base: TB303Config): TB303Config {
  const p = (key: keyof typeof BUZZ3O3_PARAM_INDEX): number | undefined => params[BUZZ3O3_PARAM_INDEX[key]];
  const tb: TB303Config = {
    ...base,
    oscillator: { ...base.oscillator },
    filter: { ...base.filter },
    filterEnvelope: { ...base.filterEnvelope },
    accent: { ...base.accent },
    slide: { ...base.slide },
    devilFish: base.devilFish ? { ...base.devilFish } : undefined,
  };
  const set = (key: keyof typeof BUZZ3O3_PARAM_INDEX, apply: (v: number) => void): void => {
    const v = p(key);
    if (v !== undefined) apply(v);
  };
  set('waveform', (v) => { tb.oscillator.type = v ? 'square' : 'sawtooth'; tb.oscillator.waveformBlend = v ? 1 : 0; });
  set('cutoff', (v) => { tb.filter.cutoff = v / 0xF0; });
  set('resonance', (v) => { tb.filter.resonance = v / 0x80; });
  set('envMod', (v) => { tb.filterEnvelope.envMod = v / 0x80; });
  set('decay', (v) => { tb.filterEnvelope.decay = v / 0x80; });
  set('accent', (v) => { tb.accent.amount = v / 0x80; });
  set('tuning', (v) => { tb.tuning = v / 0xC8; });
  set('volume', (v) => { tb.volume = v / 0x64; });
  set('slideTime', (v) => { tb.slide = { ...tb.slide, time: v / 100 }; });
  const df = tb.devilFish;
  if (df) {
    set('accentDecay', (v) => { df.accentDecay = v / 0x80; });
    set('vegDecay', (v) => { df.vegDecay = v / 0x80; });
    set('vegSustain', (v) => { df.vegSustain = v / 100; });
    set('softAttack', (v) => { df.softAttack = v / 100; });
    set('filterTracking', (v) => { df.filterTracking = v / 200; });
    set('highResonance', (v) => { df.highResonance = v !== 0; });
    set('muffler', (v) => { df.muffler = MUFFLER_BY_PARAM[v] ?? 'off'; });
    set('sweepSpeed', (v) => { df.sweepSpeed = SWEEP_BY_PARAM[v] ?? 'normal'; });
  }
  return tb;
}
