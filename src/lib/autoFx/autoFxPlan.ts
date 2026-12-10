/**
 * Auto FX: from a few facts about the loaded song (format family, tempo, the
 * role of each channel) pick a master chain and per-channel insert chains.
 *
 * Pure: no stores, no engine. The chains come from the measured FX_PRESETS
 * library, so every parameter set here was tuned and level-matched already;
 * this module only chooses and trims.
 */
import type { EffectConfig } from '@typedefs/instrument';
import type { ChannelRole } from '@/bridge/analysis/MusicAnalysis';
import { FX_PRESETS } from '@/constants/fxPresets';
import { bpmToSeconds, type SyncDivision } from '@/engine/bpmSync';

export type AutoFxFamily = 'amiga' | 'chip' | 'pc' | 'other';
export type AutoFxEffect = Omit<EffectConfig, 'id'>;

export interface AutoFxProfile {
  family: AutoFxFamily;
  bpm: number;
  roles: ReadonlyArray<ChannelRole>;
}

export interface AutoFxPlan {
  master: AutoFxEffect[];
  gainCompensationDb: number;
  /** One insert chain per channel, index = channel; empty = leave dry. */
  channels: AutoFxEffect[][];
}

/** A channel holds at most this many inserts (useMixerStore.addChannelInsertEffect). */
export const MAX_CHANNEL_INSERTS = 4;

const AMIGA_MODES = new Set(['hively', 'musicline', 'jamcracker', 'tfmx', 'maxtrax', 'suntronic']);
const CHIP_MODES = new Set(['furnace', 'goattracker', 'sidfactory2', 'cheesecutter', 'klystrack', 'sc68']);

/**
 * Sound family of the loaded song. `registryFamily` is the FormatRegistry
 * family of the source file name, `editorMode` the format store's editor.
 */
export function autoFxFamilyOf(song: {
  registryFamily?: string | null;
  songFormat?: string | null;
  editorMode?: string | null;
}): AutoFxFamily {
  const mode = song.editorMode ?? '';
  if (AMIGA_MODES.has(mode)) return 'amiga';
  if (CHIP_MODES.has(mode)) return 'chip';
  const family = song.registryFamily ?? '';
  if (family === 'amiga-native' || family === 'uade-only') return 'amiga';
  if (family === 'c64-chip' || family === 'chip-dump' || family === 'furnace') return 'chip';
  // ProTracker MOD is Paula music even though libopenmpt plays it.
  if ((song.songFormat ?? '').toUpperCase() === 'MOD') return 'amiga';
  if (family === 'pc-tracker' || family === 'libopenmpt') return 'pc';
  return 'other';
}

function preset(name: string): { effects: AutoFxEffect[]; gain: number } {
  const p = FX_PRESETS.find((x) => x.name === name);
  if (!p) throw new Error(`Auto FX: preset "${name}" is missing from FX_PRESETS`);
  return { effects: p.effects.map((e) => ({ ...e, parameters: { ...e.parameters } })), gain: p.gainCompensationDb ?? 0 };
}

const isCeiling = (e: AutoFxEffect): boolean => e.type === 'Maximizer' || e.type === 'Limiter';

/** The last stage of every auto master chain: nothing leaves above -1 dB. */
const CEILING: AutoFxEffect = { category: 'wasm', type: 'Maximizer', enabled: true, wet: 100, parameters: { ceiling: -1, release: 60, mix: 1 } };

function masterFor(family: AutoFxFamily): { effects: AutoFxEffect[]; gain: number } {
  if (family === 'amiga') {
    // Paula is hard-panned and dry: the measured Amiga chain plus a short
    // shared room, placed before the ceiling so the tail cannot clip.
    const base = preset('Modern Amiga Master');
    const room = preset('Room Glue').effects.find((e) => e.type === 'MVerb');
    if (room) {
      const at = base.effects.findIndex(isCeiling);
      base.effects.splice(at < 0 ? base.effects.length : at, 0, { ...room, wet: 8 });
    }
    return base;
  }
  if (family === 'chip') return preset('Chipgold');
  if (family === 'pc') return preset('Modern Glue & Air');
  return preset('Clean Master');
}

function delay(bpm: number, division: SyncDivision, wet: number): AutoFxEffect {
  // `time` is set from the tempo as well as flagged for sync: a bus that does
  // not follow bpmSync still starts in time.
  return { category: 'tonejs', type: 'PingPongDelay', enabled: true, wet,
    parameters: { time: Number(bpmToSeconds(bpm, division).toFixed(4)), feedback: 0.3, bpmSync: 1, syncDivision: division } };
}

function insertsFor(role: ChannelRole, bpm: number): AutoFxEffect[] {
  switch (role) {
    case 'bass': return preset('Warm Bass').effects.map((e) => (e.type === 'TapeSaturation' ? { ...e, wet: 35 } : e));
    case 'percussion': return preset('Punchy Drums').effects;
    case 'lead': return [delay(bpm, '1/8d', 12)];
    case 'arpeggio': return [delay(bpm, '1/16', 10)];
    case 'pad':
    case 'chord': return [{ category: 'tonejs', type: 'Chorus', enabled: true, wet: 20, parameters: { frequency: 0.3, delayTime: 5, depth: 0.8 } }];
    // skank, fx and empty channels stay dry: no safe guess improves them.
    default: return [];
  }
}

export function planAutoFx(profile: AutoFxProfile): AutoFxPlan {
  const bpm = Number.isFinite(profile.bpm) && profile.bpm > 0 ? profile.bpm : 125;
  const master = masterFor(profile.family);
  if (!master.effects.some(isCeiling)) master.effects.push({ ...CEILING, parameters: { ...CEILING.parameters } });
  return {
    master: master.effects,
    gainCompensationDb: master.gain,
    channels: profile.roles.map((role) => insertsFor(role, bpm).slice(0, MAX_CHANNEL_INSERTS)),
  };
}
