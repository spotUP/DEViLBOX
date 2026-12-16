/**
 * Synth Categories - Type definitions
 */

import type { SynthType, InstrumentConfig } from '@typedefs/instrument';

/** The synth browser's category ids (CategorizedSynthSelector, drumpad menu); metadata in categories.ts. */
export type SynthCategoryId =
  'bass'
  | 'lead'
  | 'drums'
  | 'speech'
  | 'pads'
  | 'dub'
  | 'vintage'
  | 'samples'
  | 'plugins'
  | 'fx'
  | 'furnace'
  | 'chiptune-fm'
  | 'chiptune-console'
  | 'chiptune-computer'
  | 'chiptune-arcade'
  | 'chiptune-other'
  | 'buzzmachines'
  | 'mame-synths'
  | 'mame-arcade'
  | 'juce-synths'
  | 'open-firmware'
  | 'scripted'
  | 'vstbridge'
  | 'demoscene'
  | 'retromulator';

export interface SynthInfo {
  type: SynthType;
  /** Browser categories this synth is listed under, in SYNTH_CATEGORIES order. Required so a new synth
   *  cannot silently miss the browser; [] = deliberately left out (song-only players, bridge-only, file players). */
  categories: SynthCategoryId[];
  name: string;
  shortName: string;
  description: string;
  bestFor: string[];
  icon: string; // Lucide icon name
  color: string; // Tailwind color class
  defaultConfig?: Partial<InstrumentConfig>; // Optional default config (e.g., xrns.synthType for WaveSabre variants)
}

export interface SynthCategory {
  id: SynthCategoryId;
  name: string;
  description: string;
  synths: SynthInfo[];
}
