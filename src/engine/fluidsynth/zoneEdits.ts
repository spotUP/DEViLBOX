/**
 * Zone edits of a FluidSynth instrument: which SoundFont file an instrument's preset comes from, and that
 * file with the instrument's zone edits written in (lib/soundfont/sf2Zones), ready for the synth to load.
 */
import { applySf2ZoneEdits, parseSf2, type Sf2ZoneEdits } from '@/lib/soundfont/sf2Zones';
import type { FluidSynthConfig } from './FluidSynthSynth';
import { loadGMSoundFont } from './gmSoundFont';
import { getUserSoundFont } from './userSoundFonts';

type FontChoice = Pick<FluidSynthConfig, 'bank' | 'program' | 'soundFont' | 'userSoundFont'>;

/** Name of the font a config addresses; with the edits it keys the edited copy in the host. */
export const zoneFontId = (config: FontChoice): string => config.userSoundFont?.hash ?? config.soundFont ?? 'default';

export const hasZoneEdits = (edits: Sf2ZoneEdits | undefined): edits is Sf2ZoneEdits => !!edits && Object.keys(edits).length > 0;

/**
 * The bytes of the SoundFont that holds the config's preset: the imported font, else the General MIDI font
 * when the instrument uses it and it has the preset, else the built-in default.sf2 (the order the synth resolves in).
 */
export async function zoneSourceFont(config: FontChoice): Promise<Uint8Array | null> {
  if (config.userSoundFont) return getUserSoundFont(config.userSoundFont.hash);
  if (config.soundFont === 'gm') {
    const gm = await loadGMSoundFont();
    if (gm) {
      const bytes = new Uint8Array(gm);
      if (parseSf2(bytes).presets.some((p) => p.bank === (config.bank ?? 0) && p.program === (config.program ?? 0))) return bytes;
    }
  }
  const res = await fetch(`${import.meta.env.BASE_URL || '/'}fluidsynth/default.sf2`);
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
}

/** The source font with the edits written in. shortcut: the whole font is loaded a second time (the General MIDI font is about 30 MB); write only the edited preset if memory becomes a problem. */
export async function editedSoundFont(config: FontChoice, edits: Sf2ZoneEdits): Promise<Uint8Array | null> {
  const source = await zoneSourceFont(config);
  return source && applySf2ZoneEdits(source, edits);
}
