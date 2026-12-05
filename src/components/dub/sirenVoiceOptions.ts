import { DUB_SIREN_PRESETS } from '@/constants/synthPresets/dubSiren';
import { SID_SIREN_PRESETS } from '@/engine/dub/SIDDubSynths';

// Manual siren fires play the pick; the bus plays SID presets only on SID songs.
export const SIREN_VOICE_OPTIONS = [
  ...DUB_SIREN_PRESETS.map((p) => ({ value: p.id, label: `Synth: ${p.name}` })),
  ...SID_SIREN_PRESETS.map((p) => ({ value: p.id, label: `SID chip (SID songs only): ${p.name}` })),
];
