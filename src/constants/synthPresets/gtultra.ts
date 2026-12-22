import type { SynthPreset } from './types';
import { DEFAULT_GTULTRA, type GTUltraConfig } from '../../types/instrument';
import { SID_PRESETS, type GTSIDPreset } from '../gtultraPresets';

/** The instrument bytes of a GoatTracker preset. Its table programs need free rows in a song: applyGTPreset writes those. */
export function gtPresetConfig(p: GTSIDPreset): GTUltraConfig {
  return {
    ...DEFAULT_GTULTRA, name: p.name, ad: p.ad, sr: p.sr, firstwave: p.waveform,
    vibdelay: p.vibdelay ?? DEFAULT_GTULTRA.vibdelay, gatetimer: p.gatetimer ?? DEFAULT_GTULTRA.gatetimer,
  };
}

const CATEGORY: Record<GTSIDPreset['category'], SynthPreset['category']> = {
  bass: 'bass', lead: 'lead', pad: 'pad', drum: 'drum', fx: 'fx', arp: 'lead', classic: 'lead', template: 'lead',
};

/** The one GoatTracker preset list (SID_PRESETS) in the shape the drum pads read. */
export const GTULTRA_PRESETS: SynthPreset[] = SID_PRESETS.map((p) => ({
  id: `gtu-${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
  name: p.name,
  description: p.description,
  category: CATEGORY[p.category],
  config: { ...gtPresetConfig(p) },
}));
