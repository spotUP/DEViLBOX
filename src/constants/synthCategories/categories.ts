/**
 * Synth Categories - the synth browser's groups.
 * Membership lives on each SYNTH_INFO entry (`categories`), so a new synth cannot miss the browser;
 * this file holds only the category metadata and their display order.
 */

import type { SynthCategory } from './types';
import { SYNTH_INFO } from './synthInfo';

const CATEGORY_META: Omit<SynthCategory, 'synths'>[] = [
  { id: 'bass', name: 'Bass', description: 'Deep and punchy bass synths' },
  { id: 'lead', name: 'Lead', description: 'Melodic lead synthesizers' },
  { id: 'drums', name: 'Drums', description: 'Percussion and drum synthesis' },
  { id: 'speech', name: 'Speech & Voice', description: 'Speech synthesis and voice generation' },
  { id: 'pads', name: 'Pads', description: 'Evolving textures and pads' },
  { id: 'dub', name: 'Dub & FX', description: 'Classic sound system and special effects' },
  { id: 'vintage', name: 'Keys', description: 'Keyboard instruments' },
  { id: 'samples', name: 'Samples', description: 'Sample-based instruments' },
  { id: 'plugins', name: 'Plugins', description: 'External Web Audio Modules (WAM 2.0)' },
  { id: 'fx', name: 'FX', description: 'Sound effects and noise generators' },
  { id: 'furnace', name: '🔥 Furnace Chips', description: 'All Furnace chip emulations - 70+ authentic retro sound chips' },
  { id: 'chiptune-fm', name: 'FM Chips', description: 'Yamaha FM synthesis chips (OPN, OPL, OPM families)' },
  { id: 'chiptune-console', name: 'Console Chips', description: 'Game console sound chips (Nintendo, Sega, etc.)' },
  { id: 'chiptune-computer', name: 'Computer Chips', description: 'Home computer sound chips (C64, Spectrum, etc.)' },
  { id: 'chiptune-arcade', name: 'Arcade PCM', description: 'Arcade game PCM/ADPCM chips (Sega, Namco, Konami, Capcom)' },
  { id: 'chiptune-other', name: 'Other Chips', description: 'Obscure and miscellaneous sound chips' },
  { id: 'buzzmachines', name: 'Buzzmachines', description: 'Jeskola Buzz machines - classic tracker synths and drums' },
  { id: 'mame-synths', name: 'MAME Hardware Synths', description: 'Hardware-accurate synth and keyboard chip emulations' },
  { id: 'mame-arcade', name: 'MAME Arcade & Retro', description: 'Arcade game and retro computer sound chips (MAME-emulated)' },
  { id: 'juce-synths', name: '🎛️ JUCE Synths', description: 'Professional quality WASM-based synth emulations' },
  { id: 'open-firmware', name: 'Open Firmware', description: 'Open-firmware synths on the shared VIBE panel: DUB-1, AMB-1, Chordism, Braids, Monk, Lace, Tulle, Bass303, K-WASUB Bass. New open-firmware ports are listed here.' },
  { id: 'scripted', name: '📝 Scripted', description: 'Live-coded and algorithmically scripted synthesis' },
  { id: 'vstbridge', name: '🔌 VST Bridge', description: 'Open-source synths ported via the generic VSTBridge framework' },
  { id: 'demoscene', name: '🎮 Demoscene', description: '4k/64k intro synths - WaveSabre, Oidos, Tunefish, V2' },
  { id: 'retromulator', name: '🎹 Retromulator', description: 'Classic keyboard and FM synth emulations via Retromulator/Gearmulator WASM' },
];

/** Synths inside a category keep SYNTH_INFO order. */
export const SYNTH_CATEGORIES: SynthCategory[] = CATEGORY_META.map((meta) => ({
  ...meta,
  synths: Object.values(SYNTH_INFO).filter((info) => info.categories.includes(meta.id)),
}));
