/**
 * Factory that wraps IO808Synth in a Tone.js-compatible instrument interface
 * for use by ToneEngine and InstrumentFactory.
 */
import * as Tone from 'tone';
import { IO808Synth, type IO808DrumType, type IO808Params } from './IO808Synth';
import type { InstrumentConfig } from '../../types/instrument';
import { getNormalizedVolume } from '../factories/volumeNormalization';
import type { DrumType } from '../../types/instrument/drums';
import { resolveIO808Note } from '../drumNoteMap';
import {
  IO808_ALTERNATE, IO808_DEFAULT_LEVEL, IO808_DEFAULT_MASTER, IO808_DEFAULT_SELECTOR, io808Column,
} from './io808Columns';

/** The drum a note plays and the panel column that owns it. */
export function io808Hit(note: string | number, noteMode: 'kit' | 'pitch', fallback: IO808DrumType) {
  const { drumType, pitchMultiplier } = resolveIO808Note(note, noteMode, fallback);
  let column = io808Column(drumType);
  // The kit has one tom note per octave: lower octaves are the LOW column, higher ones the HI column.
  if (noteMode === 'kit' && column === 'mid_tom' && pitchMultiplier !== 1) {
    column = pitchMultiplier < 1 ? 'low_tom' : 'hi_tom';
  }
  return { drumType, pitchMultiplier, column };
}

/** Extra gain of an accented hit with ACCENT level at 100 (same boost as ToneEngine.ACCENT_BOOST). */
const ACCENT_RANGE = 0.35;

/**
 * Map DrumType + optional io808Type override → IO808DrumType
 */
export function resolveIO808Type(config: InstrumentConfig): IO808DrumType {
  // Explicit io808Type in parameters takes priority
  const explicit = config.parameters?.io808Type as IO808DrumType | undefined;
  if (explicit) return explicit;

  // Fall back to drumMachine.drumType
  const drumType: DrumType = config.drumMachine?.drumType || 'kick';
  switch (drumType) {
    case 'kick':    return 'kick';
    case 'snare':   return 'snare';
    case 'clap':    return 'clap';
    case 'hihat':   return 'closedHat';
    case 'rimshot': return 'rimshot';
    case 'clave':   return 'clave';
    case 'cowbell': return 'cowbell';
    case 'cymbal':  return 'cymbal';
    case 'maracas': return 'maracas';
    case 'tom':     return 'tomMid';
    case 'conga':   return 'congaMid';
    default:        return 'kick';
  }
}

/**
 * Extract IO808Params from the per-drum-type config in drumMachine.
 * Maps our DrumMachineConfig fields → io-808 param names (level comes from velocity at trigger time).
 */
function extractIO808Params(config: InstrumentConfig): Partial<IO808Params> {
  const result: Partial<IO808Params> = {};

  // First: check flat keys in config.parameters (used by pad editor and hardware UI)
  const p = config.parameters as Record<string, unknown> | undefined;
  if (p) {
    if (typeof p.tone === 'number') result.tone = p.tone;
    if (typeof p.decay === 'number') result.decay = p.decay;
    if (typeof p.snappy === 'number') result.snappy = p.snappy;
    if (typeof p.tuning === 'number') result.tuning = p.tuning;
    if (typeof p.level === 'number') result.level = p.level;
  }

  // Second: check nested drumMachine sub-objects (legacy/import path)
  const dm = config.drumMachine;
  if (dm) {
    switch (dm.drumType) {
      case 'kick':
        if (dm.kick) {
          if (result.tone === undefined && dm.kick.tone !== undefined) result.tone = dm.kick.tone;
          if (result.decay === undefined && dm.kick.decay !== undefined) result.decay = Math.min(100, dm.kick.decay / 5);
        }
        break;
      case 'snare':
        if (dm.snare) {
          if (result.tone === undefined && dm.snare.tone !== undefined) result.tone = dm.snare.tone;
          if (result.snappy === undefined && dm.snare.snappy !== undefined) result.snappy = dm.snare.snappy;
        }
        break;
      case 'hihat':
        if (dm.hihat) {
          if (result.decay === undefined && dm.hihat.decay !== undefined) result.decay = Math.min(100, dm.hihat.decay / 10);
        }
        break;
      case 'cymbal':
        if (dm.cymbal) {
          if (result.tone === undefined && dm.cymbal.tone !== undefined) result.tone = dm.cymbal.tone;
          if (result.decay === undefined && dm.cymbal.decay !== undefined) result.decay = Math.min(100, dm.cymbal.decay / 70);
        }
        break;
      case 'tom':
      case 'conga':
        if (dm.conga && result.tuning === undefined) result.tuning = dm.conga.tuning;
        else if (dm.tom && result.tone === undefined) result.tone = dm.tom.tone;
        break;
    }
  }

  return result;
}

/**
 * Create a ToneEngine-compatible instrument backed by the IO808 synth engine.
 */
export function createIO808Instrument(config: InstrumentConfig): Tone.ToneAudioNode {
  const audioCtx = Tone.getContext().rawContext as AudioContext;
  // Tone.Gain as bridge — its .input IS a native GainNode that IO808 can connect to
  const bridgeGain = new Tone.Gain(1);
  // Accented hits get their own output, so ACCENT level acts on them only
  const accentGain = new Tone.Gain(1);
  // Tone.Volume for dB-based volume control expected by ToneEngine
  const volumeNode = new Tone.Volume(getNormalizedVolume('TR808', config.volume));
  accentGain.connect(bridgeGain);
  bridgeGain.connect(volumeNode);

  const io808 = new IO808Synth(audioCtx, bridgeGain.input);
  const io808Accent = new IO808Synth(audioCtx, accentGain.input);

  // The voices are fire-and-forget: a knob is heard on the next hit, so every hit reads these.
  let panel: Record<string, unknown>;
  let defaultDrumType: IO808DrumType;
  let noteMode: 'kit' | 'pitch';
  let baseParams: Partial<IO808Params>;

  const knob = (key: string): number | undefined => {
    const value = panel[key];
    return typeof value === 'number' ? value : undefined;
  };

  const applyParameters = (parameters: InstrumentConfig['parameters']) => {
    const next = { ...config, parameters };
    panel = (parameters ?? {}) as Record<string, unknown>;
    defaultDrumType = resolveIO808Type(next);
    noteMode = parameters?.io808Type ? 'pitch' : (config.drumMachine?.noteMode ?? 'kit');
    baseParams = extractIO808Params(next);
    bridgeGain.gain.value = (knob('master_volume') ?? IO808_DEFAULT_MASTER) / IO808_DEFAULT_MASTER;
    accentGain.gain.value = 1 + (ACCENT_RANGE * (knob('accent_level') ?? 100)) / 100;
  };
  applyParameters(config.parameters);

  const triggerDrum = (note: string, time: number, velocity: number, accent = false) => {
    const resolved = io808Hit(note, noteMode, defaultDrumType);
    const { pitchMultiplier, column } = resolved;
    let { drumType } = resolved;

    if (column && (knob(`${column}_selector`) ?? IO808_DEFAULT_SELECTOR) === 0) {
      drumType = IO808_ALTERNATE[drumType] ?? drumType;
    }

    const params: IO808Params = { level: velocity * IO808_DEFAULT_LEVEL, ...baseParams };
    const level = knob(`${column}_level`);
    if (level !== undefined) params.level = velocity * level;
    for (const name of ['tone', 'decay', 'snappy', 'tuning'] as const) {
      const value = knob(`${column}_${name}`);
      if (value !== undefined) params[name] = value;
    }
    if (pitchMultiplier !== 1) {
      params.pitchMultiplier = pitchMultiplier;
    }
    (accent ? io808Accent : io808).trigger(drumType, time, params);
  };

  return {
    triggerAttackRelease: (note: string, _duration: number, time?: number, velocity?: number, accent?: boolean) => {
      triggerDrum(note, time ?? Tone.now(), velocity ?? 1, accent);
    },
    triggerAttack: (note: string, time?: number, velocity?: number, accent?: boolean) => {
      triggerDrum(note, time ?? Tone.now(), velocity ?? 1, accent);
    },
    triggerRelease: () => { /* drums are fire-and-forget */ },
    releaseAll: () => { /* nothing to release */ },
    connect: (dest: Tone.InputNode) => volumeNode.connect(dest),
    disconnect: (dest?: Tone.InputNode) => volumeNode.disconnect(dest),
    dispose: () => {
      volumeNode.dispose();
      bridgeGain.dispose();
      accentGain.dispose();
    },
    /** Live panel update: takes the whole new `config.parameters`. */
    applyConfig: applyParameters,
    /** One panel key in panel units (0-100), for MIDI knobs and the drum pad joystick. */
    set: (key: string, value: number) => applyParameters({ ...panel, [key]: value }),
    get: (key: string) => knob(key) ?? (key.endsWith('_level') ? 100 : 50),
    volume: volumeNode.volume,
  } as unknown as Tone.ToneAudioNode;
}
