/**
 * Buzzmachine Factory Presets
 * Formats internal Buzzmachine presets into standard InstrumentConfig objects
 * for inclusion in the main factory preset list.
 */

import type { InstrumentPreset, SynthType } from '@typedefs/instrument';
import { BUZZMACHINE_PRESETS } from './buzzmachinePresets';
import { BuzzmachineType } from '../engine/buzzmachines/BuzzmachineEngine';
import { buzz3o3ParamsToTB303 } from '../engine/buzzmachines/buzz3o3Params';
import { DEFAULT_TB303 } from '@typedefs/instrument';

const AGGRESSOR_TYPES: ReadonlySet<string> = new Set([BuzzmachineType.OOMEK_AGGRESSOR, BuzzmachineType.OOMEK_AGGRESSOR_DF]);

// List of Generator types to include in main presets
const GENERATOR_TYPES = [
  BuzzmachineType.FSM_KICK,
  BuzzmachineType.FSM_KICKXP,
  BuzzmachineType.JESKOLA_TRILOK,
  BuzzmachineType.JESKOLA_NOISE,
  BuzzmachineType.OOMEK_AGGRESSOR,
  BuzzmachineType.OOMEK_AGGRESSOR_DF,
  BuzzmachineType.MADBRAIN_4FM2F,
  BuzzmachineType.MADBRAIN_DYNAMITE6,
  BuzzmachineType.MAKK_M3,
  BuzzmachineType.MAKK_M4,
  BuzzmachineType.CYANPHASE_DTMF,
  BuzzmachineType.ELENZIL_FREQUENCYBOMB,
];

export const BUZZMACHINE_FACTORY_PRESETS: InstrumentPreset['config'][] = [];

// Iterate through generator types and convert their presets
for (const type of GENERATOR_TYPES) {
  const presets = BUZZMACHINE_PRESETS[type];
  if (presets) {
    for (const [presetName, config] of Object.entries(presets)) {
      // Create a nice display name
      const displayName = `Buzz ${presetName}`;
      
      BUZZMACHINE_FACTORY_PRESETS.push({
        name: displayName,
        type: 'synth',
        synthType: `Buzz${getShortName(type)}` as SynthType, // Construct dynamic synth type
        // Ideally we use 'Buzzmachine' synthType but set the specific config
        // But InstrumentFactory supports specific types like 'BuzzKick'
        // Let's use the specific type names handled by InstrumentFactory
        volume: -10,
        pan: 0,
        effects: [],
        // We need to pass the config. For specific types, InstrumentFactory
        // often just takes parameters directly or uses the 'Buzzmachine' generic path.
        // Let's rely on InstrumentFactory handling 'BuzzKick', 'BuzzNoise' etc.
        // which it does by looking at config.parameters
        // Where the Buzz editors and createBuzzGenerator read them. A top-level
        // `parameters` was read by neither: loading a preset changed nothing.
        buzzmachine: { machineType: type, parameters: { ...config.parameters } },
        // The Aggressor runs the DB-303 panel, whose knobs read tb303.
        ...(AGGRESSOR_TYPES.has(type) ? { tb303: buzz3o3ParamsToTB303(config.parameters, DEFAULT_TB303) } : {}),
      });
    }
  }
}

// Every machine's presets also under the generic 'Buzzmachine' synth type,
// which is what an instrument built on any Buzz machine (the effects -
// Arguru Distortion, Elak SVF ... - and generators loaded generically) uses.
// The header preset dropdown filters these by the instrument's machine. Only
// the generators were listed before, under their own synth types, so the
// dropdown was empty for every other Buzz machine and the Buzz editor grew a
// second, local preset box instead (2026-09-30).
export const BUZZMACHINE_GENERIC_PRESETS: InstrumentPreset['config'][] = [];
for (const [type, presets] of Object.entries(BUZZMACHINE_PRESETS)) {
  for (const [presetName, config] of Object.entries(presets ?? {})) {
    BUZZMACHINE_GENERIC_PRESETS.push({
      name: `Buzz ${presetName}`,
      type: 'synth',
      synthType: 'Buzzmachine' as SynthType,
      volume: -10,
      pan: 0,
      effects: [],
      buzzmachine: { machineType: type as BuzzmachineType, parameters: { ...config.parameters } },
    });
  }
}

// Helper to map BuzzmachineType to InstrumentFactory SynthType string
// e.g. 'FSMKick' -> 'BuzzKick'
function getShortName(type: string): string {
  switch (type) {
    case BuzzmachineType.FSM_KICK: return 'Kick';
    case BuzzmachineType.FSM_KICKXP: return 'KickXP';
    case BuzzmachineType.JESKOLA_TRILOK: return 'Trilok';
    case BuzzmachineType.JESKOLA_NOISE: return 'Noise';
    // InstrumentFactory handles specific strings. Let's check InstrumentFactory.ts
    // It handles: BuzzDTMF, BuzzFreqBomb, BuzzKick, BuzzKickXP, BuzzNoise, BuzzTrilok,
    // Buzz4FM2F, BuzzDynamite6, BuzzM3, Buzz3o3, Buzz3o3DF, BuzzM4.
    // OomekAggressor maps to Buzz3o3.
    // OomekAggressorDF maps to Buzz3o3DF.
    case BuzzmachineType.OOMEK_AGGRESSOR: return '3o3'; // -> Buzz3o3
    case BuzzmachineType.OOMEK_AGGRESSOR_DF: return '3o3DF'; // -> Buzz3o3DF
    case BuzzmachineType.MADBRAIN_4FM2F: return '4FM2F';
    case BuzzmachineType.MADBRAIN_DYNAMITE6: return 'Dynamite6';
    case BuzzmachineType.MAKK_M3: return 'M3';
    case BuzzmachineType.MAKK_M4: return 'M4';
    case BuzzmachineType.CYANPHASE_DTMF: return 'DTMF';
    case BuzzmachineType.ELENZIL_FREQUENCYBOMB: return 'FreqBomb';
    default: return type;
  }
}
