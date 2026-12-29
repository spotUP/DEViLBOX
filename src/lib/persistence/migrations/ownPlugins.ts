/**
 * Songs name plugins that DEViLBOX loaded from another server until 29 December 2026. Their parts are built in now;
 * this table says which one plays each old name, and what its settings are called there.
 *
 * Applied where a stored effect chain or instrument enters the app (withUniqueEffectIds, migrateStoredInstrument), not
 * by schema number: song files, presets, clipboards and playlists can all still hold the old names. The slot keeps its
 * id, so its place, its mix and the lanes on its mix stay. The file on disk changes only when the user saves.
 */
import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';
import { hostedAmpUrl, type HostedAmpType } from '@/constants/hostedAmps';
import { SynthRegistry } from '@/engine/registry/SynthRegistry';
import { SH101 } from '@/engine/lemus/sh101';
import { reportOwnPlugin } from './ownPluginNotice';

type Values = Record<string, number>;
interface OwnEffect {
  /** The name the user knew it by. */
  name: string;
  /** null: gone, the signal passes. */
  type: EffectConfig['type'] | null;
  /** Old settings (only the ones the song stored) to ours; what it leaves out stands at the old plugin's default. */
  settings?: (old: Values, wet: number) => { parameters: Values; wet?: number };
  /** The plugin's own switch stood on "off". */
  off?: (old: Values) => boolean;
  /** Heard differently than before. */
  differs?: true;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

// ---- Graphic Equalizer ---------------------------------------------------------------------------------------------

const EQ_PEAKS = [
  { key: 'peak1', min: 100, max: 2000 }, { key: 'peak2', min: 200, max: 5000 },
  { key: 'peak3', min: 500, max: 10000 }, { key: 'peak4', min: 1000, max: 18000 },
];

/** Its seven bands on the 8-band EQ. Each of the three peaks goes to a band that reaches its frequency. */
function graphicEq(old: Values): Values {
  const peaks = [[2, 230], [3, 2500], [4, 5000]].map(([n, freq]) => ({
    freq: old[`peaking_${n}_frequency`] ?? freq, gain: old[`peaking_${n}_gain`] ?? 0, q: old[`peaking_${n}_Q`] ?? 1,
  })).sort((a, b) => a.freq - b.freq);
  // Both lists rise, so the best places are found by leaving out one band.
  const miss = (left: number): number => peaks.reduce((sum, p, i) => {
    const band = EQ_PEAKS[i < left ? i : i + 1];
    return sum + Math.abs(Math.log2(p.freq / clamp(p.freq, band.min, band.max)));
  }, 0);
  const left = [3, 2, 1, 0].reduce((best, i) => (miss(i) < miss(best) ? i : best), 3);
  const out: Values = {
    hpFreq: clamp(old.highpass_0_frequency ?? 40, 20, 1000), lpFreq: clamp(old.lowpass_6_frequency ?? 18000, 1000, 20000),
    lowShelfFreq: clamp(old.lowshelf_1_frequency ?? 80, 20, 500), lowShelfGain: clamp(old.lowshelf_1_gain ?? 0, -36, 36),
    highShelfFreq: clamp(old.highshelf_5_frequency ?? 10000, 2000, 20000), highShelfGain: clamp(old.highshelf_5_gain ?? 0, -36, 36),
    peak1Gain: 0, peak2Gain: 0, peak3Gain: 0, peak4Gain: 0, mix: 1,
  };
  peaks.forEach((p, i) => {
    const band = EQ_PEAKS[i < left ? i : i + 1];
    out[`${band.key}Freq`] = clamp(p.freq, band.min, band.max);
    out[`${band.key}Gain`] = clamp(p.gain, -36, 36);
    out[`${band.key}Q`] = clamp(p.q, 0.1, 10);
  });
  return out;
}

// ---- the two ping pong delays --------------------------------------------------------------------------------------

/**
 * Both plugins run the signal through the feedback gain once and then around both delays, so a round (left, right)
 * loses `feedback`; ours loses it at every echo. The square root gives the same loss per round, so the tail is as long.
 * They also mix dry and echo inside, where a mix of 0.5 is both at full: ours has one mix, set to the same ratio.
 */
function pingPong(old: Values, wet: number, levels: { old: number; own: number }): { parameters: Values; wet: number } {
  const time = clamp(old.time ?? 0.5, 0, 1);
  const loss = clamp(old.feedback ?? 0.5, 0, 0.9);
  const mix = clamp(old.mix ?? 0.5, 0, 1);
  const perEcho = Math.sqrt(loss);
  const w = clamp(wet, 0, 100) / 100;
  const dry = 1 - w + w * levels.old * Math.min(1, 2 * (1 - mix));
  // Energy of a click's echoes: theirs loss^2 * 2 / (1 - loss^2), ours 1 + (1 + perEcho)^2 / (1 - loss).
  const echo = w * levels.old * Math.min(1, 2 * mix) * loss * Math.sqrt(2 / (1 - loss * loss));
  const ownEcho = levels.own * Math.sqrt(1 + (1 + perEcho) ** 2 / (1 - loss));
  const share = echo / ownEcho;
  return { parameters: { time, feedback: Math.min(0.95, perEcho) }, wet: share + dry > 0 ? Math.round((share / (share + dry)) * 1000) / 10 : 0 };
}

const gain = (db: number): number => 10 ** (db / 20);
/** The level corrections those two and ours had when songs were made with them (effectGainCompensation.ts). */
const OWN_ECHO = gain(-2.5);

/** Faust plugins name their parameters /Plugin/knob: the last part is enough to tell them apart. */
const short = (old: Values): Values => Object.fromEntries(Object.entries(old).map(([key, v]) => [key.slice(key.lastIndexOf('/') + 1), v]));

const bypassed = (old: Values): boolean => { const own = short(old); return (own.bypass ?? own.Bypass) === 1; };

const EFFECTS: Record<string, OwnEffect> = {
  WAMGraphicEQ: { name: 'Graphic Equalizer', type: 'EQ8Band', settings: (old) => ({ parameters: graphicEq(old) }), off: (old) => old.enabled === 0 },
  WAMPingPongDelay: {
    name: 'Ping Pong Delay', type: 'PingPongDelay', differs: true, off: (old) => old.enabled === 0,
    settings: (old, wet) => pingPong(old, wet, { old: gain(-1.8), own: OWN_ECHO }),
  },
  WAMFaustDelay: {
    name: 'Faust Delay', type: 'PingPongDelay', differs: true, off: bypassed,
    settings: (old, wet) => pingPong({ ...short(old), time: Math.max(0.1, short(old).time ?? 0.5) }, wet, { old: gain(-5.4), own: OWN_ECHO }),
  },
  WAMBigMuff: {
    name: 'Big Muff', type: 'BigMuff', off: bypassed,
    settings: (stored) => { const old = short(stored); return { parameters: { input: old.Input ?? 0, drive: old.Drive ?? 1, tone: (old.Tone ?? 0.5) * 100, output: old.Output ?? 100 } }; },
  },
  WAMTS9: {
    name: 'TS-9 Overdrive', type: 'TS9Overdrive', off: bypassed,
    settings: (stored) => { const old = short(stored); return { parameters: { drive: (old.drive ?? 0.5) * 100, tone: old.tone ?? 400, level: old.level ?? -16 } }; },
  },
  WAMStonePhaser: {
    name: 'Stone Phaser', type: 'StonePhaser', off: bypassed,
    settings: (stored) => {
      const old = short(stored);
      return { parameters: { color: old.Color ?? 0, rate: old.LFO ?? 0.2, feedback: old.Feedback ?? 75, lowCut: old['Lo-cut'] ?? 500, blend: old.Mix ?? 50, stereoPhase: old.Stereo_phase ?? 0 } };
    },
  },
  WAMQuadraFuzz: {
    name: 'QuadraFuzz', type: 'QuadraFuzz', off: (old) => old.enabled === 0,
    settings: (old) => ({ parameters: { low: (old.lowGain ?? 0.6) * 100, lowMid: (old.midLowGain ?? 0.8) * 100, highMid: (old.midHighGain ?? 0.5) * 100, high: (old.highGain ?? 0.5) * 100 } }),
  },
  // Up is up in both and pitch takes the formants along in both. The plugin moved the formants unevenly, about what its
  // knob said; ours moves them by exactly that. The plugin lost 2.5 dB, which its level correction gave back.
  WAMPitchShifter: {
    name: 'Csound Pitch Shifter', type: 'PitchFormant', differs: true,
    settings: (old) => ({ parameters: { pitch: clamp(old.pitch_shift ?? 0, -12, 12), formant: clamp(old.formant_shift ?? 0, -12, 12), formantBase: 100, keepFormants: 0 } }),
  },
  // Its content was never saved with a song, so an old song's board is empty and passes the sound through.
  WAMPedalboard: { name: 'Pedalboard', type: null },
};

const CATEGORY: Partial<Record<string, EffectConfig['category']>> = { PingPongDelay: 'tonejs' };
/** Not the plugin's: DEViLBOX's own tempo sync, which the new effect has too. */
const KEPT = ['bpmSync', 'syncDivision'];

/** An effect as it is played now; the same object when nothing changes, null when it is gone. */
export function ownEffect(effect: EffectConfig): EffectConfig | null {
  const own = Object.hasOwn(EFFECTS, effect?.type) ? EFFECTS[effect.type] : undefined;
  if (!own) return effect;
  reportOwnPlugin(own.name, own.type === null ? 'gone' : own.differs ? 'differs' : 'same');
  if (own.type === null) return null;
  const old: Values = {};
  for (const [key, value] of Object.entries(effect.parameters ?? {})) if (Number.isFinite(Number(value)) && value !== null) old[key] = Number(value);
  const wet = Number.isFinite(effect.wet) ? effect.wet : 100;
  const now = own.settings?.(old, wet) ?? { parameters: {} };
  const kept = Object.fromEntries(Object.entries(effect.parameters ?? {}).filter(([key]) => KEPT.includes(key)));
  return {
    ...effect, type: own.type, category: CATEGORY[own.type] ?? 'wasm',
    enabled: effect.enabled && !own.off?.(old), wet: now.wet ?? wet, parameters: { ...now.parameters, ...kept },
  };
}

/** A stored chain as it is played now. */
export const ownEffects = (chain: readonly EffectConfig[]): EffectConfig[] => chain.map(ownEffect).filter((fx): fx is EffectConfig => fx !== null);

// ---- instruments ---------------------------------------------------------------------------------------------------

/**
 * The OB-Xd plugin's start sound on OB-Xf, its successor: two saws an octave down, a little apart, half-open filter.
 * The panel's changes were never saved, so this is what every song has. Matched to the plugin's own engine on A2, A3 and
 * A4: the first ten partials lie within 1 to 2.5 dB once the level is taken out (OB-Xf's voices drift, so runs differ).
 */
const OBXD_START: Values = {
  Polyphony: 1, Osc1Pitch: 0, Osc2Pitch: 0, Osc2Detune: 0.4, Osc1Mix: 1, Osc2Mix: 1, FilterCutoff: 0.55,
  AmpEnvSustain: 1, FilterEnvSustain: 0, PortamentoSlop: 0.3, FilterSlop: 0.3, EnvelopeSlop: 0.3, LevelSlop: 0.3,
};
/** OB-Xf comes out 14.6 dB louder at the same volume: 20 dB of its registry entry, less 5.4 dB measured. */
const OBXD_LEVEL_DB = 14.6;

/**
 * The Synth-101 plugin's start sound on the Lemus SH-101: one saw an octave down, a filter that hardly moves, a fade of
 * 0.4 s. Its panel was never saved either. The partials lie about 1 dB around the plugin's (synth101StartSound.test.ts).
 */
const SYNTH101_START: Values = {
  range: 0, saw_level: 10, sub_level: 0, pulse_level: 0, cutoff: 6.5, resonance: 3.2, vcf_env: 0.5, vcf_kybd: 1,
  attack: 0, decay: 4, sustain: 0.4, release: 0, volume: 10,
};
/** What brings the SH-101 to the loudness of the plugin at the same volume: its registry entry of -1 dB taken back, and 0.7 dB measured */
const SYNTH101_LEVEL_DB = 1.7;
/** The plugins had no level entry in the registry; where the engine is the same, taking the package's own back gives the old loudness. */
const levelBack = (id: string): number => -(SynthRegistry.packageOf(id)?.volumeOffsetDb ?? 0);

/** The flute's knobs, which the plugin's songs hold under their Faust paths (/flute/midi/bend), if at all */
const FLUTE_KNOBS: Record<string, string> = {
  mouth_position: 'mouthPosition', attack: 'envAttack', vibrato_frequency: 'vibratoFreq', vibrato_gain: 'vibratoGain',
  bend: 'bend', sustain: 'sustain', output_gain: 'outGain',
};
function fluteKnobs(stored: Readonly<Record<string, unknown>> = {}): number[] {
  return SynthRegistry.packageOf('FaustFlute')!.params.map(({ key, min, max, def }) => {
    if (key === 'in_tune') return 0;
    const value = Object.entries(stored).find(([path]) => path.endsWith(`/${FLUTE_KNOBS[key]}`))?.[1];
    return typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : def;
  });
}

const louder = (inst: InstrumentConfig, db: number): number => Math.max(-60, (inst.volume ?? -12) + db);

const SYNTHS: Record<string, { name: string; differs?: true; convert: (inst: InstrumentConfig) => InstrumentConfig }> = {
  WAMOBXd: {
    name: 'OB-Xd', differs: true,
    convert: ({ wam: _wam, ...inst }) => ({
      ...inst, synthType: 'OBXf', parameters: { ...OBXD_START }, volume: louder(inst, -OBXD_LEVEL_DB),
    }),
  },
  WAMSynth101: {
    name: 'Synth-101', differs: true,
    convert: ({ wam: _wam, ...inst }) => ({
      ...inst, synthType: 'LemusSH101', volume: louder(inst, SYNTH101_LEVEL_DB),
      lemus: { params: SH101.params.map((p) => SYNTH101_START[p.key] ?? p.def) },
    }),
  },
  // The same engine and the same start: Acoustic Grand Piano, the only program the plugin ever played
  WAMTinySynth: {
    name: 'TinySynth',
    convert: ({ wam: _wam, ...inst }) => ({
      ...inst, synthType: 'TinySynth', volume: louder(inst, levelBack('TinySynth')), tinySynth: { params: [] },
    }),
  },
  // The same model, out of tune as it was: the correction of our own port is for new instruments
  WAMFaustFlute: {
    name: 'Faust Flute',
    convert: ({ wam, ...inst }) => ({
      ...inst, synthType: 'FaustFlute', volume: louder(inst, levelBack('FaustFlute')),
      faustFlute: { params: fluteKnobs(wam?.parameterValues) },
    }),
  },
};

const OLD_HOST = 'mainline.i3s.unice.fr';
/** Folder on the old server to the named synth, for the generic plugin instrument that holds the address itself. */
const SYNTH_FOLDERS: Record<string, string> = { obxd: 'WAMOBXd', synth101: 'WAMSynth101', tinySynth: 'WAMTinySynth', faustFlute: 'WAMFaustFlute' };
/** The amps we host ourselves, for a generic plugin instrument that plays one with the built-in tone. */
const AMP_FOLDERS: Record<string, { type: HostedAmpType; name: string }> = {
  GuitarAmpSim60s: { type: 'WAMVoxAmp', name: 'Vox Amp 30' }, disto_machine: { type: 'WAMDistoMachine', name: 'Disto Machine' },
};

function folderOf(address: unknown): string | null {
  if (typeof address !== 'string') return null;
  try {
    const url = new URL(address);
    if (url.hostname.replace(/\.+$/, '') !== OLD_HOST) return null;
    return /^\/wam2\/packages\/([^/]+)\//.exec(url.pathname)?.[1] ?? null;
  } catch { return null; }
}

/** An instrument as it is played now; the same object when nothing changes. */
export function ownInstrument<I extends object>(stored: I): I {
  const inst = stored as unknown as InstrumentConfig;
  const folder = inst.synthType === 'WAM' ? folderOf(inst.wam?.moduleUrl) ?? '' : '';
  const type = inst.synthType === 'WAM' ? SYNTH_FOLDERS[folder] : inst.synthType as string;
  const amp = Object.hasOwn(AMP_FOLDERS, folder) ? AMP_FOLDERS[folder] : undefined;
  const own = type && Object.hasOwn(SYNTHS, type) ? SYNTHS[type] : undefined;
  let out = inst;
  if (own) {
    reportOwnPlugin(own.name, own.differs ? 'differs' : 'same');
    out = own.convert(inst);
  } else if (amp) {
    reportOwnPlugin(amp.name, 'same');
    out = { ...inst, wam: { ...inst.wam!, moduleUrl: hostedAmpUrl(amp.type) } };
  }
  if (Array.isArray(inst.effects) && inst.effects.some((fx) => ownEffect(fx) !== fx)) out = { ...out, effects: ownEffects(inst.effects) };
  return out as unknown as I;
}
