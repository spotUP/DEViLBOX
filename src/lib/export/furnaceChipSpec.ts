/**
 * Which single Furnace chip a composed (not imported) song is written for, as the `chip` spec
 * FurnaceModuleSong takes. A song on one of these chips plays through the same derived-native
 * route as a composed Neo Geo song: song -> .fur bytes -> parse -> C++ sequencer.
 *
 * Only chips whose instruments the module writer can hold in full are listed: FM and PSG voices
 * with no per-voice wavetable and no sample. The writer writes the song wave list and samples only for
 * ADPCM-A/B and NES DPCM, so an N163, SCC, FDS, SNES (BRR) or Amiga song would lose
 * its sound and stays on the hybrid route until the writer can hold it
 * (thoughts/spot/2026-11-26_ng4-widen-design.md). PCE is listed: its waves are the song's wave list
 * (song.furnaceWavetables, written as WAVE blocks), which the wave macro and 10xx index; a voice
 * holding its own legacy `furnace.wavetables` still stays off-route. GB is listed the same way (wave
 * channel 3 indexes the song's wave list) and writes its GB feature block (envelope, hardware sequence).
 */
import type { InstrumentConfig, FurnaceConfig } from '@typedefs/instrument';
import { getDefaultFurnaceConfig } from '@/engine/factories/furnaceDefaultConfig';
import { isReplacedInstrument } from '@/engine/replayer/hybridInstruments';
import { CHIP_CHANNELS, FILE_ID_TO_ENUM } from '@/lib/import/formats/FurnaceSongParser';
import { maxVolumeOfChannel } from '@/engine/furnace-dispatch/channelVolume';
import type { FurnaceModuleSong } from './FurnaceModuleExporter';

export type FurnaceChipSpec = NonNullable<FurnaceModuleSong['chip']>;

/**
 * Plain-chip .fur system id per synth type (FurnaceOPN is the YM2612 alone, not the Genesis compound),
 * and the DivInstrumentType a voice made without a config gets (FM 1, OPM 33, NES 34, AY 6, STD 0).
 */
const WRITABLE_CHIPS: Record<string, { id: number; name: string; insType: number }> = {
  FurnaceOPN: { id: 0x83, name: 'Yamaha YM2612', insType: 1 },
  FurnaceOPM: { id: 0x82, name: 'Yamaha YM2151', insType: 33 },
  FurnaceNES: { id: 0x06, name: 'NES (Ricoh 2A03)', insType: 34 },
  FurnaceAY: { id: 0x80, name: 'AY-3-8910', insType: 6 },
  FurnacePSG: { id: 0x03, name: 'TI SN76489', insType: 0 },
  FurnacePCE: { id: 0x05, name: 'PC Engine/TurboGrafx-16', insType: 5 },
  FurnaceGB: { id: 0x04, name: 'Game Boy', insType: 2 },
};

const isFurnaceType = (i: InstrumentConfig): boolean => (i.synthType ?? '').startsWith('Furnace');

// One object per synth type: the structural-edit watcher reads a new config reference as an edit.
const defaultConfigs = new Map<string, FurnaceConfig | undefined>();

/**
 * A Furnace instrument made without a config (`furnace` absent) plays the chip default, as
 * InstrumentFactory builds it, with the chip's own instrument type. Same array back when none lacks one.
 */
export function withFurnaceDefaults(instruments: readonly InstrumentConfig[]): readonly InstrumentConfig[] {
  if (instruments.every((i) => i.furnace || !isFurnaceType(i))) return instruments;
  return instruments.map((i) => {
    if (i.furnace || !isFurnaceType(i)) return i;
    const t = i.synthType ?? '';
    if (!defaultConfigs.has(t)) {
      const base = getDefaultFurnaceConfig(t);
      const insType = WRITABLE_CHIPS[t]?.insType;
      defaultConfigs.set(t, base && insType !== undefined ? { ...base, divInsType: insType } : base);
    }
    return { ...i, furnace: defaultConfigs.get(t) };
  });
}

/** A synth ToneEngine fires beside the chip from the hybrid block: not a chip voice, not a sample player. */
export function isHybridSynth(i: InstrumentConfig): boolean {
  return !isFurnaceType(i) && isReplacedInstrument(i, false);
}

/** The instruments the chip must play (default configs filled in): every one that is not a hybrid synth. */
export function chipVoices(instruments: readonly InstrumentConfig[]): InstrumentConfig[] {
  return withFurnaceDefaults(instruments).filter((i) => !isHybridSynth(i));
}

/** The chip spec for one synth type, or null when the writer cannot hold that chip yet. */
export function furnaceChipSpecForSynth(synthType: string): FurnaceChipSpec | null {
  const c = WRITABLE_CHIPS[synthType];
  if (!c) return null;
  const platform = FILE_ID_TO_ENUM[c.id];
  return {
    id: c.id,
    channels: CHIP_CHANNELS[c.id],
    synthType,
    volMax: (ch) => maxVolumeOfChannel(platform, ch),
    chipFlags: '',
    name: c.name,
  };
}

/** Can the writer hold this voice: Furnace config, no wavetable, no sample (NES DPCM excepted). */
function writableVoice(i: InstrumentConfig): boolean {
  const f = i.furnace;
  if (!f) return false;
  if (f.wavetables && f.wavetables.length > 0) return false;
  return !(f.userSample || f.userSamples?.length) || i.synthType === 'FurnaceNES';
}

/** The one writable chip every chip voice of a composed song sits on (hybrid synths beside it allowed), or null. */
export function composedFurnaceChip(instruments: readonly InstrumentConfig[]): FurnaceChipSpec | null {
  const voices = chipVoices(instruments);
  const first = voices[0];
  if (!first || !voices.every((i) => i.synthType === first.synthType && writableVoice(i))) return null;
  return furnaceChipSpecForSynth(first.synthType);
}
