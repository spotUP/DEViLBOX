/**
 * Play gate for a song COMPOSED in the app on the Neo Geo (YM2610) chip.
 *
 * Such a song has no `furnaceNative` (nothing was imported). Without it Play fell to the hybrid
 * route: an XM through libopenmpt plus `routeRowToChip` and the TypeScript tick code. With it,
 * it takes the same C++ sequencer path an imported .fur takes. This file only decides and
 * prepares data; sequencing and chip state stay in WASM.
 */
import type { TrackerSong } from '../TrackerReplayer';
import type { InstrumentConfig } from '@typedefs/instrument';
import { useProjectStore } from '@/stores/useProjectStore';
import { furnaceSettingsForExport } from '@/lib/export/furnaceSongSettings';
import { isNeoGeoInstrument, type FurnaceModuleSong } from '@/lib/export/FurnaceModuleExporter';
import { deriveFurnaceNativeFromSong, type DerivedFurnaceNative } from '@/lib/export/deriveFurnaceNative';
import { composedFurnaceChip, chipVoices, isHybridSynth } from '@/lib/export/furnaceChipSpec';
import { EMPTY_CELL, type Pattern, type TrackerCell } from '@/types/tracker';

/** Channels of the Neo Geo (YM2610) layout: FM 4, SSG 3, ADPCM-A 6, ADPCM-B 1. */
export const NEO_GEO_CHANNELS = 14;

/**
 * Order jump (Bxx), pattern break (Dxx), speed (Fxx), pattern loop (E6x) and pattern delay (EEx):
 * they steer the one song clock whichever channel carries them.
 */
function clockEffects(cell: TrackerCell): Partial<TrackerCell> {
  const clock = (t = 0, p = 0): boolean => t === 0x0b || t === 0x0d || t === 0x0f || (t === 0x0e && (p >> 4 === 0x6 || p >> 4 === 0xe));
  return {
    ...(clock(cell.effTyp, cell.eff) ? { effTyp: cell.effTyp, eff: cell.eff } : {}),
    ...(clock(cell.effTyp2, cell.eff2) ? { effTyp2: cell.effTyp2, eff2: cell.eff2 } : {}),
  };
}

/** A Sampler or Player: libopenmpt plays it (its sample effects live there), never the chip. */
const isSampleVoice = (i: InstrumentConfig): boolean => i.synthType === 'Sampler' || i.synthType === 'Player';
const withoutSampleVoices = (instruments: readonly InstrumentConfig[]): InstrumentConfig[] => instruments.filter((i) => !isSampleVoice(i));

/**
 * Does Play route this song to the C++ sequencer through a derived native?
 *
 * Every chip voice must sit on one chip the writer can hold (Neo Geo, or composedFurnaceChip).
 * Hybrid synths (ToneEngine) may sit beside the chip: the sequencer's position callback fires
 * their notes, as it does for a swapped instrument of an imported .fur. A Sampler or Player keeps
 * the song on libopenmpt (their sample effects live there), and so does an imported module.
 */
export function composedNeoGeoSequencerRoute(
  song: Pick<TrackerSong, 'furnaceNative' | 'instruments'> & Partial<Pick<TrackerSong, 'patterns' | 'libopenmptFileData'>>,
): boolean {
  if (song.furnaceNative) return false; // imported .fur: already on the sequencer
  const voices = chipVoices(song.instruments);
  if (voices.length === 0) return false;
  const chip = composedFurnaceChip(song.instruments);
  if (!chip && !voices.every((i) => isNeoGeoInstrument(i))) return false;
  if (voices.length === song.instruments.length) return true;
  if (song.libopenmptFileData) return false;
  // Mixed: song channel c is chip channel c. A chip voice or a clock effect past the chip's last
  // channel has no sequencer channel to live on.
  const channels = chip?.channels ?? NEO_GEO_CHANNELS;
  const voiceIds = new Set(voices.map((i) => i.id));
  return !(song.patterns ?? []).some((p) => p.channels.slice(channels).some((chan) =>
    chan.rows.some((cell) => voiceIds.has(cell.instrument) || Object.keys(clockEffects(cell)).length > 0)));
}

/**
 * Do the chip voices of this song play on the C++ sequencer BESIDE a module libopenmpt plays
 * (Samplers or Players next to the chip, a Furnace synth swapped into an XM/MOD)? libopenmpt owns
 * the clock there and the sequencer follows its rows (external clock). Ask only when
 * composedNeoGeoSequencerRoute said no.
 */
export function externalClockChipRoute(song: Pick<TrackerSong, 'furnaceNative' | 'instruments' | 'patterns'>): boolean {
  if (song.furnaceNative) return false;
  const own = withoutSampleVoices(song.instruments);
  const voices = chipVoices(own);
  if (voices.length === 0) return false;
  const chip = composedFurnaceChip(own);
  if (!chip && !voices.every((i) => isNeoGeoInstrument(i))) return false;
  // Song channel c is chip channel c: a chip voice past the chip's last channel has no place.
  const channels = chip?.channels ?? NEO_GEO_CHANNELS;
  const voiceIds = new Set(voices.map((i) => i.id));
  return !song.patterns.some((p) => p.channels.slice(channels).some((chan) => chan.rows.some((cell) => voiceIds.has(cell.instrument))));
}

/**
 * The patterns as the chip plays them in a mixed song: a cell that belongs to a hybrid synth is
 * cleared (its clock effects stay; a synth note on a chip channel ends the chip note there, as one
 * tracker channel holds one voice), channels past the chip's last are cleared. The same array
 * back when the song has no hybrid synth.
 */
export function chipPatterns(patterns: Pattern[], songPositions: readonly number[], instruments: readonly InstrumentConfig[]): Pattern[] {
  const hybrid = new Set(instruments.filter((i) => isHybridSynth(i) || isSampleVoice(i)).map((i) => i.id));
  if (hybrid.size === 0) return patterns;
  const channels = composedFurnaceChip(withoutSampleVoices(instruments))?.channels ?? NEO_GEO_CHANNELS;
  const out = [...patterns];
  const running: number[] = []; // per channel: the instrument a cell without one continues
  const done = new Set<number>();
  // shortcut: a pattern is cleared with the running instruments of its first use in the order list,
  // track per order position when a reused pattern must continue a different instrument unnamed.
  for (const p of [...songPositions, ...patterns.keys()]) {
    const pat = patterns[p];
    if (!pat || done.has(p)) continue;
    done.add(p);
    out[p] = { ...pat, channels: pat.channels.map((chan, c) => ({ ...chan, rows: chan.rows.map((cell) => {
      if (cell.instrument) running[c] = cell.instrument;
      if (c >= channels) return { ...EMPTY_CELL };
      if (!hybrid.has(running[c] ?? 0)) return cell;
      return { ...EMPTY_CELL, ...clockEffects(cell), ...(cell.note > 0 && cell.note < 97 ? { note: 97 } : {}) };
    }) })) };
  }
  return out;
}

export function composedNeoGeoModuleSong(
  song: Pick<TrackerSong, 'name' | 'patterns' | 'instruments' | 'songPositions' | 'initialSpeed' | 'initialBPM'>
    & Partial<Pick<TrackerSong, 'furnaceWavetables'>>,
): FurnaceModuleSong {
  return {
    name: song.name,
    patterns: chipPatterns(song.patterns, song.songPositions, song.instruments),
    instruments: chipVoices(withoutSampleVoices(song.instruments)), // hybrid synths and sample voices are not the writer's: no "left out" warning
    songPositions: song.songPositions,
    initialSpeed: song.initialSpeed,
    initialBPM: song.initialBPM,
    wavetables: song.furnaceWavetables, // the song's wave list: wave macros and 10xx index it
    ...furnaceSettingsForExport(useProjectStore.getState().metadata),
    chip: composedFurnaceChip(withoutSampleVoices(song.instruments)) ?? undefined, // undefined: the Neo Geo layout
  };
}

export function deriveComposedNeoGeo(song: TrackerSong): Promise<DerivedFurnaceNative> {
  return deriveFurnaceNativeFromSong(composedNeoGeoModuleSong(song));
}

/**
 * The hybrid block fires ToneEngine notes for instruments it counts as replaced. The sequencer
 * already plays every instrument of a derived song (they carry no INS2 blob of their own, so the
 * normal rule would count them as replaced and play each note twice).
 */
export function isReplacedForDerivedSong(inst: InstrumentConfig, derivedIds: ReadonlySet<number>): boolean {
  return !derivedIds.has(inst.id);
}

/** Do two derived sample lists hold the same sample data, in the same order? */
export function sameDerivedSamples(a: DerivedFurnaceNative['samples'], b: DerivedFurnaceNative['samples']): boolean {
  return a.length === b.length && a.every((s, i) => {
    const t = b[i];
    return s.rate === t.rate && s.data.length === t.data.length && s.data.every((v, j) => v === t.data[j]);
  });
}
