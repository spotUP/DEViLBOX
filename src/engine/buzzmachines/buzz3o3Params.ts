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
