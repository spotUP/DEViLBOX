export interface SynthPreset {
  id: string;
  name: string;
  description: string;
  category: 'bass' | 'lead' | 'pad' | 'key' | 'fx' | 'drum' | 'pluck' | 'string';
  /** Submenu in the preset dropdown, for synths whose presets are sorted by music style. */
  genre?: string;
  config: Record<string, unknown>;
}
