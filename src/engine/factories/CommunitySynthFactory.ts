/**
 * CommunitySynthFactory - Creates community/custom synth instances.
 * Includes TB303, WASM synths, MAME hardware synths, and other specialized engines.
 * Extracted from InstrumentFactory.ts
 */

import * as Tone from 'tone';
import type { FormantSynthConfig, InstrumentConfig } from '@typedefs/instrument';
import type { DevilboxSynth } from '@typedefs/synth';
import { resolveChipParameters } from '@/constants/chipParameters';
import { WOBBLE_SYNC_CYCLES } from '@/lib/automation/laneSteps';
import {
  DEFAULT_SYNARE,
  DEFAULT_SAM,
  DEFAULT_PINK_TROMBONE,
  DEFAULT_DECTALK,
  VOWEL_FORMANTS,
  DEFAULT_FORMANT_SYNTH,
  DEFAULT_WOBBLE_BASS,
  DEFAULT_DRUMKIT,
  DEFAULT_WAVETABLE,
  DEFAULT_SPACE_LASER,
  DEFAULT_DUB_SIREN,
  DEFAULT_TB303,
  type WobbleBassConfig,
} from '@/types/instrument';
import { registerVoiceSource } from '../tone/toneVoiceProbe';
import { registerCutTargets } from '../tone/toneNoteCut';
import { createSleepingGraph } from '../tone/sleepingGraph';
import { createWobbleFilterDrive, createWobbleDistortion, wobbleFilterDriveMakeup, wobbleDistortionMakeup } from './wobbleBassSaturation';
import { WavetableSynth } from '../WavetableSynth';
import { DrumKitSynth } from '../DrumKitSynth';
import { DubSirenSynth } from '../dub/DubSirenSynth';
import { SpaceLaserSynth } from '../SpaceLaserSynth';
import { SynareSynth } from '../SynareSynth';
import { SAMSynth } from '../sam/SAMSynth';
import { PinkTromboneSynth } from '../pinktrombone/PinkTromboneSynth';
import { DECtalkSynth } from '../dectalk/DECtalkSynth';
import { V2Synth } from '../v2/V2Synth';
import { createV2SpeechSynth } from '../v2/V2RonanSynth';
import { DB303Synth } from '../db303/DB303Synth';
import { BuzzmachineGenerator } from '../buzzmachines/BuzzmachineGenerator';
import { BuzzmachineType } from '../buzzmachines/BuzzmachineEngine';
import { MdaEPianoSynth } from '../mda-epiano/MdaEPianoSynth';
import { MdaJX10Synth } from '../mda-jx10/MdaJX10Synth';
import { MdaDX10Synth } from '../mda-dx10/MdaDX10Synth';
import { BraidsSynth } from '../braids/BraidsSynth';
import { PlaitsSynth } from '../plaits/PlaitsSynth';
import { ElementsSynth } from '../elements/ElementsSynth';
import { RingsSynth } from '../rings/RingsSynth';
import { LaceSynth } from '../lace/LaceSynth';
import { VibeHostSynth } from '../vibe/VibeHostSynth';
import { TulleSynth } from '../tulle/TulleSynth';
import { Bass303Synth } from '../bass303/Bass303Synth';
import { DfdAcidSynth } from '../dfd-acid/DfdAcidSynth';
import { MiniTone303Synth } from '../minitone303/MiniTone303Synth';
import { Atek303Synth } from '../atek303/Atek303Synth';
import { UpRoughTingSynth } from '../upRoughTing/UpRoughTingSynth';
import { ChordismSynth } from '../chordism/ChordismSynth';
import { LemusMachineSynth } from '../lemus/LemusMachineSynth';
import { LEMUS_CONFIG_KEY, type LemusConfig, type LemusSynthType } from '../lemus/lemusMachines';
import { MonkSynth } from '../monk/MonkSynth';
import { Fm1DubSynth } from '../fm1dub/Fm1DubSynth';
import { DubplateSynth } from '../dubplate/DubplateSynth';
import { KWasubSynth } from '../kwasub/KWasubSynth';
import { LoafBreakerSynth } from '../loafbreaker/LoafBreakerSynth';
import { Fm1AmbSynth } from '../fm1amb/Fm1AmbSynth';
import { AMSynthSynth } from '../amsynth/AMSynthSynth';
import { RaffoSynthEngine } from '../raffo/RaffoSynth';
import { CalfMonoSynthImpl } from '../calf-mono/CalfMonoSynth';
import { SetBfreeSynthImpl } from '../setbfree/SetBfreeSynth';
import { SynthV1SynthImpl } from '../synthv1/SynthV1Synth';
import { TalNoizeMakerSynthImpl } from '../tal-noizemaker/TalNoizeMakerSynth';
import { AeolusSynthImpl } from '../aeolus/AeolusSynth';
import { MoniqueSynthEngine } from '../monique/MoniqueSynth';
import { VL1SynthEngine } from '../vl1/VL1Synth';
import { FluidSynthSynthImpl } from '../fluidsynth/FluidSynthSynth';
import { SfizzSynthImpl as SfizzEngine } from '../sfizz/SfizzSynth';
import { ZynAddSubFXSynthImpl } from '../zynaddsubfx/ZynAddSubFXSynth';
import { CZ101Synth } from '../cz101/CZ101Synth';
import { CEM3394Synth } from '../cem3394/CEM3394Synth';
import { SCSPSynth } from '../scsp/SCSPSynth';
import { VFXSynth } from '../vfx/VFXSynth';
import { D50Synth } from '../d50/D50Synth';
import { RdPianoSynth } from '../rdpiano/RdPianoSynth';
import { MU2000Synth } from '../mu2000/MU2000Synth';
import { WAMSynth } from '../wam/WAMSynth';
import { WAM_SYNTH_URLS } from '@/constants/wamPlugins';
// MAME Hardware Synths
import { ASCSynth } from '../asc/ASCSynth';
import { AstrocadeSynth } from '../astrocade/AstrocadeSynth';
import { C352Synth } from '../c352/C352Synth';
import { ES5503Synth } from '../es5503/ES5503Synth';
import { ICS2115Synth } from '../ics2115/ICS2115Synth';
import { K054539Synth } from '../k054539/K054539Synth';
import { MEA8000Synth } from '../mea8000/MEA8000Synth';
import { RF5C400Synth } from '../rf5c400/RF5C400Synth';
import { SN76477Synth } from '../sn76477/SN76477Synth';
import { SNKWaveSynth } from '../snkwave/SNKWaveSynth';
import { SP0250Synth } from '../sp0250/SP0250Synth';
import { TMS36XXSynth } from '../tms36xx/TMS36XXSynth';
import { TMS5220Synth } from '../tms5220/TMS5220Synth';
import { TR707Synth } from '../tr707/TR707Synth';
import { UPD931Synth } from '../upd931/UPD931Synth';
import { UPD933Synth } from '../upd933/UPD933Synth';
import { VotraxSynth } from '../votrax/VotraxSynth';
import { YMF271Synth } from '../ymf271/YMF271Synth';
import { YMOPQSynth } from '../ymopq/YMOPQSynth';
import { VASynthSynth } from '../vasynth/VASynthSynth';
import { CMISynth } from '../cmi/CMISynth';
import { FZSynth } from '../fz/FZSynth';
import { PS1SPUSynth } from '../ps1spu/PS1SPUSynth';
import { ZSG2Synth } from '../zsg2/ZSG2Synth';
import { KS0164Synth } from '../ks0164/KS0164Synth';
import { SWP00Synth } from '../swp00/SWP00Synth';
import { SWP20Synth } from '../swp20/SWP20Synth';
import { RolandGPSynth } from '../rolandgp/RolandGPSynth';
import { S14001ASynth } from '../s14001a/S14001ASynth';
import { VLM5030Synth } from '../vlm5030/VLM5030Synth';
import { HC55516Synth } from '../hc55516/HC55516Synth';
import { ModularSynth } from '../modular/ModularSynth';
import { DEFAULT_MODULAR_PATCH } from '@/types/modular';
import { getNormalizedVolume } from './volumeNormalization';

export function createTB303(config: InstrumentConfig): DB303Synth {
  const tb303Config = config.tb303 || { ...DEFAULT_TB303 };
  // Apply normalized volume boost for TB303
  const normalizedVolume = getNormalizedVolume('TB303', config.volume);

  console.log('[InstrumentFactory] Creating DB303 synth with config:', JSON.stringify({
    filter: tb303Config.filter,
    filterEnvelope: tb303Config.filterEnvelope,
    oscillator: tb303Config.oscillator,
    accent: tb303Config.accent,
    volume: normalizedVolume,
  }, null, 2));
  return createDB303(tb303Config, normalizedVolume);
}

export function createWAM(config: InstrumentConfig): WAMSynth {
  const wamConfig = config.wam || { moduleUrl: '', pluginState: null };
  const synth = new WAMSynth(wamConfig);

  // WAMs usually have their own internal gain — set the native GainNode level
  synth.output.gain.value = Tone.dbToGain(config.volume ?? -12);

  return synth;
}

export function createNamedWAM(config: InstrumentConfig): WAMSynth {
  const url = WAM_SYNTH_URLS[config.synthType];
  if (!url) {
    console.warn(`[InstrumentFactory] No URL found for WAM synth type: ${config.synthType}`);
    return createWAM(config);
  }
  const wamConfig = { ...config.wam, moduleUrl: url, pluginState: config.wam?.pluginState ?? null };
  const synth = new WAMSynth(wamConfig);
  synth.output.gain.value = Tone.dbToGain(config.volume ?? -12);
  return synth;
}

export function createDB303(tb: NonNullable<InstrumentConfig['tb303']>, volume?: number): DB303Synth {
  const synth = new DB303Synth();

  // Apply all parameters via the synth's canonical applyConfig method.
  // All config values are 0-1 normalized.
  synth.applyConfig(tb);

  // Apply instrument-level dB normalization via the output GainNode
  if (volume !== undefined) {
    synth.output.gain.value = Tone.dbToGain(volume);
  }

  return synth;
}

export function createBuzzGenerator(
  machineType: BuzzmachineType,
  synthType: string,
  config: InstrumentConfig
): BuzzmachineGenerator {
  const synth = new BuzzmachineGenerator(machineType);
  const normalizedVolume = getNormalizedVolume(synthType, config.volume);
  synth.output.gain.value = Tone.dbToGain(normalizedVolume);
  synth.applyConfig(config.buzzmachine);
  return synth;
}

export function createBuzz3o3(config: InstrumentConfig): BuzzmachineGenerator {
  // Use Devil Fish WASM for full Devil Fish feature support
  const synth = new BuzzmachineGenerator(BuzzmachineType.OOMEK_AGGRESSOR_DF);

  // Apply TB303 config if present
  if (config.tb303) synth.applyTB303Config(config.tb303);

  // Apply normalized volume (always, even without tb303 config)
  const normalizedVolume = getNormalizedVolume('Buzz3o3', config.volume);
  synth.output.gain.value = Tone.dbToGain(normalizedVolume);

  return synth;
}

export function createWavetable(config: InstrumentConfig): WavetableSynth {
  // Deep-merge with DEFAULT_WAVETABLE so old saves missing nested fields
  // (e.g. `unison`) don't crash the WavetableVoice constructor.
  const raw = config.wavetable;
  const wavetableConfig = raw ? {
    ...DEFAULT_WAVETABLE,
    ...raw,
    unison: { ...DEFAULT_WAVETABLE.unison, ...(raw.unison ?? {}) },
    envelope: { ...DEFAULT_WAVETABLE.envelope, ...(raw.envelope ?? {}) },
    filter: { ...DEFAULT_WAVETABLE.filter, ...(raw.filter ?? {}) },
    filterEnvelope: { ...DEFAULT_WAVETABLE.filterEnvelope, ...(raw.filterEnvelope ?? {}) },
  } : DEFAULT_WAVETABLE;
  const synth = new WavetableSynth(wavetableConfig);
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Wavetable', config.volume));
  return synth;
}

/** Mix gain at 100 Hz bandwidth: the default sound has the level it had when every formant was a fixed Q of 3. */
const FORMANT_MIX = 4.86;
/** Brightness 70, the default, leaves the vowel as it is; a step is 0.3 dB of everything above 2 kHz. */
const formantShelfDb = (brightness: number): number => (brightness - 70) * 0.3;

/** What the vowel, formant, morph and brightness controls ask of the filters. */
function formantShape(sound: Partial<FormantSynthConfig>) {
  const bandwidth = Math.max(10, sound.formants?.bandwidth ?? DEFAULT_FORMANT_SYNTH.formants.bandwidth);
  const morph = { ...DEFAULT_FORMANT_SYNTH.vowelMorph, ...sound.vowelMorph };
  const from = baseFormants(sound);
  const to = VOWEL_FORMANTS[morph.target] ?? from;
  const target = formantsBetween(from, to, morph.amount);
  const rest = morph.mode === 'manual' ? target : [from.f1, from.f2, from.f3];
  return {
    filters: rest.map((frequency, i) => ({ frequency, Q: frequency / bandwidth, sweep: 1200 * Math.log2(target[i] / frequency) })),
    mix: FORMANT_MIX * Math.sqrt(100 / bandwidth),
    shelf: formantShelfDb(sound.brightness ?? DEFAULT_FORMANT_SYNTH.brightness),
    mode: morph.mode,
    rate: morph.rate,
  };
}

/** The source wave. A square with a pulse width is Tone's pulse: 50 percent is the square, towards 1 or 99 a thin buzz. */
function formantOscillator(sound: Partial<FormantSynthConfig>): Record<string, unknown> {
  const type = sound.oscillator?.type || 'sawtooth';
  const width = sound.oscillator?.pulseWidth;
  if (type !== 'square' || typeof width !== 'number') return { type };
  return { type: 'pulse', width: (Math.max(1, Math.min(99, width)) - 50) / 50 };
}

export function createFormantSynth(config: InstrumentConfig): Tone.ToneAudioNode {
  const fmtConfig = config.formantSynth || DEFAULT_FORMANT_SYNTH;
  let shape = formantShape(fmtConfig);
  let oscillator = formantOscillator(fmtConfig);

  let envelope = {
    attack: (fmtConfig.envelope?.attack || 10) / 1000,
    decay: (fmtConfig.envelope?.decay || 200) / 1000,
    sustain: (fmtConfig.envelope?.sustain ?? 70) / 100,
    release: (fmtConfig.envelope?.release || 300) / 1000,
  };
  const output = new Tone.Volume(getNormalizedVolume('FormantSynth', config.volume));
  const heldNotes = new Set<string>();

  const build = () => {
    const synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: oscillator as Partial<Tone.OmniOscillatorOptions>,
      envelope,
    });
    synth.maxPolyphony = 32;

    // 3 parallel bandpass filters for the formants, mixed together with boost; the shelf is the brightness.
    const shelf = new Tone.Filter({ type: 'highshelf', frequency: 2000, gain: shape.shelf }).connect(output);
    const mix = new Tone.Gain(shape.mix).connect(shelf);
    // The morph moves between the two vowels with the LFO or with the envelope of the notes; one of the two is open.
    const lfo = new Tone.LFO({ frequency: shape.rate, min: 0, max: 1, phase: 270 }).start(Tone.immediate());
    const contour = new Tone.Envelope(envelope);
    const byLfo = new Tone.Gain(shape.mode === 'lfo' ? 1 : 0);
    const byContour = new Tone.Gain(shape.mode === 'envelope' ? 1 : 0);
    lfo.connect(byLfo);
    contour.connect(byContour);
    const sweeps = shape.filters.map(({ sweep }) => new Tone.Gain(sweep));
    const filters = shape.filters.map(({ frequency, Q }, i) => {
      const filter = new Tone.Filter({ type: 'bandpass', frequency, Q }).connect(mix);
      byLfo.connect(sweeps[i]);
      byContour.connect(sweeps[i]);
      sweeps[i].connect(filter.detune);
      synth.connect(filter);
      return filter;
    });
    return {
      synth, filters, sweeps, mix, shelf, lfo, byLfo, byContour, contour,
      dispose: () => [synth, ...filters, ...sweeps, byLfo, byContour, lfo, contour, mix, shelf].forEach((node) => node.dispose()),
    };
  };
  const graph = createSleepingGraph({
    context: output.context,
    build,
    tail: () => envelope.release + 0.25,
    held: () => heldNotes.size > 0,
  });

  // The voice probe and the note cut keep one source for the instrument's life, so they get this stand-in for the
  // PolySynth of the moment.
  const source = {
    context: output.context,
    now: () => output.now(),
    get _activeVoices() { return (graph.current?.synth as unknown as { _activeVoices: unknown[] } | undefined)?._activeVoices ?? []; },
    triggerAttack: (note: string, time?: number, velocity?: number) => {
      heldNotes.add(note);
      const { synth, contour } = graph.wake();
      try { synth.triggerRelease(note, time); } catch { /* ignore */ }
      synth.triggerAttack(note, time, velocity);
      contour.triggerAttack(time);
    },
    triggerRelease: (note: string, time?: number) => {
      heldNotes.delete(note);
      if (!graph.current) return;
      graph.current.synth.triggerRelease(note, time);
      if (heldNotes.size === 0) graph.current.contour.triggerRelease(time);
      graph.sleepAfter(time ?? output.now());
    },
  };

  return registerVoiceSource({
    triggerAttackRelease: (note: string, duration: number, time?: number, velocity?: number) => {
      const t = time ?? output.now();
      source.triggerAttack(note, t, velocity);
      source.triggerRelease(note, t + Tone.Time(duration).toSeconds());
    },
    triggerAttack: (note: string, time?: number, velocity?: number) => source.triggerAttack(note, time, velocity),
    triggerRelease: (note: string, time?: number) => source.triggerRelease(note, time),
    releaseAll: () => {
      heldNotes.clear();
      if (!graph.current) return;
      graph.current.synth.releaseAll();
      graph.current.contour.triggerRelease();
      graph.sleepAfter(output.now());
    },
    connect: (dest: Tone.InputNode) => output.connect(dest),
    disconnect: (dest?: Tone.InputNode) => output.disconnect(dest),
    dispose: () => {
      graph.dispose();
      output.dispose();
    },
    applyConfig: (newConfig: Record<string, unknown>) => {
      const fc = newConfig || DEFAULT_FORMANT_SYNTH;
      const env = fc.envelope as Record<string, number>;
      shape = formantShape(fc as Partial<FormantSynthConfig>);
      oscillator = formantOscillator(fc as Partial<FormantSynthConfig>);
      envelope = {
        attack: env.attack / 1000,
        decay: env.decay / 1000,
        sustain: env.sustain / 100,
        release: env.release / 1000,
      };

      if (!graph.current) return; // the next build takes the stored settings
      const { synth, filters, sweeps, mix, shelf, lfo, byLfo, byContour, contour } = graph.current;
      synth.set({ envelope, oscillator: oscillator as Partial<Tone.OmniOscillatorOptions> });
      contour.set(envelope);
      shape.filters.forEach(({ frequency, Q, sweep }, i) => {
        filters[i].frequency.rampTo(frequency, 0.1);
        filters[i].Q.rampTo(Q, 0.1);
        sweeps[i].gain.rampTo(sweep, 0.1);
      });
      mix.gain.rampTo(shape.mix, 0.1);
      shelf.gain.linearRampTo(shape.shelf, 0.1);
      lfo.frequency.value = shape.rate;
      byLfo.gain.rampTo(shape.mode === 'lfo' ? 1 : 0, 0.1);
      byContour.gain.rampTo(shape.mode === 'envelope' ? 1 : 0, 0.1);
    },
    volume: output.volume,
  } as unknown as Tone.ToneAudioNode, source);
}

/** Samples of one LFO cycle, and how many different steps sample and hold plays before it repeats. */
const WOBBLE_LFO_CYCLE = 1024;
const WOBBLE_SAMPLE_HOLD_STEPS = 32;

/** Seconds in which a swapped drive stage or a moved LFO takes over from the old one. */
const WOBBLE_SWAP_FADE = 0.01;

/** One loop of the wobble LFO, -1 to 1. Sample and hold is one level per cycle, the same series every time. */
export function wobbleLfoLoop(shape: WobbleBassConfig['wobbleLFO']['shape']): Float32Array {
  const cycles = shape === 'sample_hold' ? WOBBLE_SAMPLE_HOLD_STEPS : 1;
  return Float32Array.from({ length: cycles * WOBBLE_LFO_CYCLE }, (_, i) => {
    const x = (i % WOBBLE_LFO_CYCLE) / WOBBLE_LFO_CYCLE;
    switch (shape) {
      case 'triangle': return 1 - 4 * Math.abs(((x + 0.25) % 1) - 0.5);
      case 'saw': return 1 - 2 * x;
      case 'square': return x < 0.5 ? 1 : -1;
      case 'sample_hold': {
        const noise = Math.sin((Math.floor(i / WOBBLE_LFO_CYCLE) + 1) * 12.9898) * 43758.5453;
        return 2 * (noise - Math.floor(noise)) - 1;
      }
      default: return Math.sin(2 * Math.PI * x);
    }
  });
}

/**
 * How far each source moves the filter, in cents from the cutoff. Octave offsets keep the sweep the same size at every
 * cutoff; offsets in Hz (before 2026-12-21) opened the filter for good from about 1 kHz.
 */
export function wobbleFilterModulation(config: WobbleBassConfig, bpm: number) {
  const { sync, rate, amount, enabled } = config.wobbleLFO;
  return {
    lfoRate: sync === 'free' ? rate : (bpm / 60) * ((WOBBLE_SYNC_CYCLES[sync] || 4) / 4),
    lfoCents: enabled ? (amount / 100) * 3000 : 0,
    envelopeCents: (config.filterEnvelope.amount / 100) * 4800,
    /** Cents per semitone above C3. */
    keyTrackingCents: config.filter.keyTracking,
  };
}

/** The unison voices beside oscillator 1: detune and pan positions (-1 to 1) in left and right pairs. */
export function wobbleUnisonPositions(voices: number): number[] {
  const extra = Math.max(1, Math.min(16, Math.round(voices))) - 1;
  const pairs = Math.ceil(extra / 2);
  return Array.from({ length: extra }, (_, i) => ((Math.floor(i / 2) + 1) / pairs) * (i % 2 ? -1 : 1));
}

/** Keeps the default patch near the level it had in saved songs (measured, -3 dB). */
const WOBBLE_OUTPUT_GAIN = 0.7;
/** What a band pass takes away from a bass, given back before the distortion (measured, +9 dB). */
const WOBBLE_BANDPASS_GAIN = 2.8;

const WOBBLE_VOWELS = Object.keys(VOWEL_FORMANTS) as Array<keyof typeof VOWEL_FORMANTS>;

/** Formant frequencies of a vowel, moved by `morph` percent toward the next vowel (A E I O U, round to A). */
export function wobbleFormants({ vowel, morph }: WobbleBassConfig['formant']): number[] {
  const from = VOWEL_FORMANTS[vowel];
  const to = VOWEL_FORMANTS[WOBBLE_VOWELS[(WOBBLE_VOWELS.indexOf(vowel) + 1) % WOBBLE_VOWELS.length]];
  return formantsBetween(from, to, morph);
}

type Formants = Record<'f1' | 'f2' | 'f3', number>;

const formantsBetween = (from: Formants, to: Formants, percent: number): number[] =>
  (['f1', 'f2', 'f3'] as const).map((f) => from[f] * (to[f] / from[f]) ** (percent / 100));

/**
 * The formants a FormantSynth starts from. The formant knobs count once they differ from every vowel; until then the
 * chosen vowel does, because a lane or an old song can change the vowel without the three frequencies.
 */
function baseFormants({ vowel, formants }: Partial<FormantSynthConfig>): Formants {
  const own = { ...DEFAULT_FORMANT_SYNTH.formants, ...formants };
  const isVowel = Object.values(VOWEL_FORMANTS).some((v) => v.f1 === own.f1 && v.f2 === own.f2 && v.f3 === own.f3);
  return isVowel ? VOWEL_FORMANTS[vowel ?? 'A'] ?? VOWEL_FORMANTS.A : own;
}

/** `edit` over `base`, section by section, so an old or partial config keeps the values it does not name. */
function mergeWobbleConfig(base: WobbleBassConfig, edit: Partial<WobbleBassConfig>): WobbleBassConfig {
  const merged = { ...base, ...edit } as unknown as Record<string, unknown>;
  for (const [key, section] of Object.entries(base)) {
    if (typeof section === 'object') merged[key] = { ...section, ...(edit as Record<string, object | undefined>)[key] };
  }
  return merged as unknown as WobbleBassConfig;
}

/**
 * WobbleBass - Dedicated bass synth for dubstep, DnB, jungle
 * Features: dual oscillators, FM, Reese detuning, wobble LFO, distortion, formant growl
 *
 * Every section is built together on the first note (and disposed when the last note has rung out), and `update` is
 * the only place that turns the config into sound: a build and live edits both run it, so no control can work in one
 * and not in the other.
 */
export function createWobbleBass(config: InstrumentConfig): Tone.ToneAudioNode {
  let live = mergeWobbleConfig(DEFAULT_WOBBLE_BASS, config.wobbleBass ?? {});
  const currentBpm = () => Tone.getTransport().bpm.value || 120;

  // Built on the first note and disposed after the last note's release: an idle instance runs no nodes (owner
  // 2026-12-21, 41 idle instances rendered 4 s in 7.1 s and the audio dropped out). State that outlives a build:
  const output = new Tone.Volume(getNormalizedVolume('WobbleBass', config.volume));
  const cutTargets: object[] = [];
  const heldNotes = new Map<string, number>(); // note to velocity
  const trackingCents = (note: string) =>
    (Tone.Frequency(note).toMidi() - 48) * wobbleFilterModulation(live, currentBpm()).keyTrackingCents;
  let lfoRate = 1;
  let lfoAnchor = { time: 0, cycles: 0 }; // where the LFO was at a known time; the wobble phase runs on while idle
  const lfoCyclesAt = (t: number) => lfoAnchor.cycles + (t - lfoAnchor.time) * lfoRate;

  const build = () => {
    // === WOBBLE LFO DEPTHS (the LFO itself is started per note, see startLfo) ===
    const lfoToFilter = new Tone.Gain(0);
    const lfoToPitch = new Tone.Gain(0);
    const lfoToFm = new Tone.Gain(0);
    const lfoToFormant = new Tone.Gain(0);
    const lfoDepths = [lfoToFilter, lfoToPitch, lfoToFm, lfoToFormant];

    // === VOICES ===
    // PolySynth builds its voices when they are needed, so each voice takes the pitch and FM wobble as it is built.
    class WobbleVoice extends Tone.Synth {
      constructor(options?: ConstructorParameters<typeof Tone.Synth>[0]) {
        super(options);
        lfoToPitch.connect(this.detune);
      }
    }
    class WobbleFmVoice extends Tone.FMSynth {
      constructor(options?: ConstructorParameters<typeof Tone.FMSynth>[0]) {
        super(options);
        lfoToPitch.connect(this.detune);
        lfoToFm.connect(this.modulationIndex.factor);
      }
    }
    const oscMixer = new Tone.Gain(1);
    const waveform = (type: WobbleBassConfig['osc1']['type']) => ({ oscillator: { type } as Partial<Tone.OmniOscillatorOptions> });
    const makeOscillator = (type: WobbleBassConfig['osc1']['type'], out: Tone.ToneAudioNode = oscMixer) => {
      const synth = new Tone.PolySynth(WobbleVoice, waveform(type));
      synth.maxPolyphony = 32;
      synth.connect(out);
      return synth;
    };
    const osc1 = makeOscillator(live.osc1.type);
    const osc2 = makeOscillator(live.osc2.type);
    const subOsc = makeOscillator('sine');
    const fmSynth = new Tone.PolySynth(WobbleFmVoice);
    fmSynth.maxPolyphony = 32;
    fmSynth.connect(oscMixer);

    interface Layer { synth: Tone.PolySynth<WobbleVoice> | Tone.PolySynth<WobbleFmVoice>; on: () => boolean; playing: boolean }
    const layers: Layer[] = [
      { synth: osc1, on: () => true, playing: true },
      { synth: osc2, on: () => true, playing: true },
      { synth: subOsc, on: () => live.sub.enabled, playing: live.sub.enabled },
      { synth: fmSynth, on: () => live.fm.enabled, playing: live.fm.enabled },
    ];
    const unison: Array<{ synth: Tone.PolySynth<WobbleVoice>; panner: Tone.Panner }> = [];

    // === FILTER ===
    const filter = new Tone.Filter({ type: live.filter.type, frequency: live.filter.cutoff, rolloff: live.filter.rolloff });
    const filterEnv = new Tone.Envelope();
    const envToFilter = new Tone.Gain(0);
    // The filter's detune takes the sum: key tracking is its own value, the wobble and the envelope are added to it.
    filterEnv.connect(envToFilter);
    envToFilter.connect(filter.detune);
    lfoToFilter.connect(filter.detune);

    // === SATURATION: a stage is swapped whole, because a WaveShaper curve may be set only once ===
    // The old and the new stage crossfade: a hard swap clicks, and a lane on a drive knob swaps on every tick.
    const saturationSlot = (input: Tone.ToneAudioNode, output: Tone.Gain) => {
      type Branch = { stage: Tone.ToneAudioNode | null; level: Tone.Gain };
      const branches = new Set<Branch>();
      let current: Branch | null = null;
      const drop = (branch: Branch) => {
        if (!branches.delete(branch)) return;
        input.disconnect(branch.stage ?? branch.level);
        branch.stage?.dispose();
        branch.level.dispose();
      };
      return {
        set: (stage: Tone.ToneAudioNode | null, makeup: number) => {
          const old = current;
          current = { stage, level: new Tone.Gain(old ? 0 : makeup) };
          branches.add(current);
          if (stage) input.chain(stage, current.level, output);
          else input.chain(current.level, output);
          if (!old) return;
          current.level.gain.rampTo(makeup, WOBBLE_SWAP_FADE);
          old.level.gain.rampTo(0, WOBBLE_SWAP_FADE);
          const { context } = output;
          context.setTimeout(() => drop(old), context.lookAhead + WOBBLE_SWAP_FADE + 0.05);
        },
        dispose: () => [...branches].forEach(drop),
      };
    };
    const driven = new Tone.Gain(1);
    const distorted = new Tone.Gain(1);
    const driveSlot = saturationSlot(oscMixer, driven);
    const distortionSlot = saturationSlot(filter, distorted);
    driven.connect(filter);

    // === TONE, FORMANTS (parallel), OUTPUT ===
    const toneFilter = new Tone.Filter({ type: 'lowpass', Q: 0.5 });
    const dry = new Tone.Gain(1);
    const formantMixer = new Tone.Gain(0);
    // Built when Formant is first switched on: behind a closed mixer the three filters cost as much and add no sound.
    let formantFilters: Tone.Filter[] = [];
    const buildFormants = () => wobbleFormants(live.formant).map((frequency) => {
      const f = new Tone.Filter({ type: 'bandpass', frequency, Q: 5 });
      lfoToFormant.connect(f.detune);
      toneFilter.chain(f, formantMixer);
      return f;
    });
    distorted.connect(toneFilter);
    toneFilter.chain(dry, output);
    formantMixer.connect(output);

    // === WOBBLE LFO ===
    let lfo: Tone.ToneBufferSource | null = null;
    const lfoPlaybackRate = () => (lfoRate * WOBBLE_LFO_CYCLE) / filter.context.sampleRate;
    const updateLfoRate = (t: number) => {
      const next = wobbleFilterModulation(live, currentBpm()).lfoRate;
      if (next === lfoRate) return;
      lfoAnchor = { time: t, cycles: lfoCyclesAt(t) };
      lfoRate = next;
      lfo?.playbackRate.setValueAtTime(lfoPlaybackRate(), t);
    };
    const startLfo = (t: number, cycles: number, fade = 0) => {
      if (lfo) lfo.fadeOut = fade;
      lfo?.stop(t);
      const loop = wobbleLfoLoop(live.wobbleLFO.shape);
      const loopCycles = loop.length / WOBBLE_LFO_CYCLE;
      lfoAnchor = { time: t, cycles };
      const source = new Tone.ToneBufferSource({
        url: Tone.ToneAudioBuffer.fromArray(loop), loop: true, playbackRate: lfoPlaybackRate(), fadeIn: fade,
        onended: () => {}, // Tone disposes a finished source only when it has a callback
      });
      lfoDepths.forEach((depth) => source.connect(depth));
      const position = (((cycles + live.wobbleLFO.phase / 360) % loopCycles) + loopCycles) % loopCycles;
      source.start(t, (position * WOBBLE_LFO_CYCLE) / filter.context.sampleRate);
      lfo = source;
    };

    // A raw note cuts every voice and the shared filter envelope (hard retrigger, toneNoteCut).
    cutTargets.push(osc1, osc2, subOsc, fmSynth, filterEnv);

    // === CONFIG TO SOUND ===
    /** `before` is null at creation: everything is set at once, with no glide. */
    const update = (before: WobbleBassConfig | null) => {
      const { osc1: o1, osc2: o2, sub, fm, unison: uni, filter: flt, filterEnvelope: fEnv, wobbleLFO: wob, distortion: dist } = live;
      const now = Tone.now();
      const glide = (param: { value: unknown; rampTo: (v: number, t: number) => unknown }, value: number) => {
        if (before) param.rampTo(value, 0.05);
        else param.value = value;
      };
      const changed = <K extends keyof WobbleBassConfig>(section: K, ...keys: Array<keyof WobbleBassConfig[K]>) =>
        !before || keys.some((key) => before[section][key] !== live[section][key]);
      const levelDb = (percent: number) => Math.max(-100, 20 * Math.log10(percent / 100) - 6);

      // Oscillators and unison. The extra voices share half the power of oscillator 1, and the sum stays level.
      const positions = wobbleUnisonPositions(uni.voices);
      while (unison.length < positions.length) {
        const index = unison.length;
        const panner = new Tone.Panner(0);
        panner.connect(oscMixer);
        const synth = makeOscillator(o1.type, panner);
        unison.push({ synth, panner });
        layers.push({ synth, on: () => index < wobbleUnisonPositions(live.unison.voices).length, playing: false });
        cutTargets.push(synth);
      }
      const osc1Db = levelDb(o1.level) - (positions.length ? 10 * Math.log10(1.5) : 0);
      glide(osc1.volume, osc1Db);
      osc1.set({ detune: o1.octave * 1200 + o1.detune });
      positions.forEach((position, i) => {
        const { synth, panner } = unison[i];
        glide(synth.volume, osc1Db - 10 * Math.log10(2 * positions.length));
        synth.set({ detune: o1.octave * 1200 + o1.detune + position * uni.detune });
        glide(panner.pan, (position * uni.stereoSpread) / 100);
      });
      glide(osc2.volume, levelDb(o2.level));
      osc2.set({ detune: o2.octave * 1200 + o2.detune });
      glide(subOsc.volume, levelDb(sub.level));
      subOsc.set({ detune: sub.octave * 1200 });
      // Setting a waveform restarts the oscillator, so only on a change.
      if (changed('osc1', 'type')) [osc1, ...unison.map((u) => u.synth)].forEach((v) => v.set(waveform(o1.type)));
      if (changed('osc2', 'type')) osc2.set(waveform(o2.type));

      const envelope = {
        attack: live.envelope.attack / 1000,
        decay: live.envelope.decay / 1000,
        sustain: live.envelope.sustain / 100,
        release: live.envelope.release / 1000,
      };
      [osc1, osc2, subOsc, ...unison.map((u) => u.synth)].forEach((v) => v.set({ envelope }));
      fmSynth.set({
        detune: o1.octave * 1200,
        modulationIndex: fm.amount / 10,
        harmonicity: fm.ratio,
        envelope,
        // Envelope: how far the FM falls after the attack, over the decay of the filter envelope.
        modulationEnvelope: { attack: 0.001, decay: Math.max(0.001, fEnv.decay / 1000), sustain: 1 - fm.envelope / 100, release: envelope.release },
      });

      // Filter
      const mod = wobbleFilterModulation(live, currentBpm());
      if (changed('filter', 'type')) filter.type = flt.type;
      if (changed('filter', 'rolloff')) filter.rolloff = flt.rolloff;
      glide(filter.frequency, flt.cutoff);
      // A band pass takes Q as a ratio, the low pass as dB: the same number would leave one harmonic of the note.
      const bandpass = flt.type === 'bandpass';
      glide(filter.Q, bandpass ? 0.5 + flt.resonance / 50 : flt.resonance / 10);
      if (changed('filter', 'drive', 'type')) {
        driveSlot.set(createWobbleFilterDrive(flt.drive), wobbleFilterDriveMakeup(flt.drive) * (bandpass ? WOBBLE_BANDPASS_GAIN : 1));
      }
      if (heldNotes.size) glide(filter.detune, trackingCents([...heldNotes.keys()].pop()!));
      filterEnv.set({ attack: fEnv.attack / 1000, decay: fEnv.decay / 1000, sustain: fEnv.sustain / 100, release: fEnv.release / 1000 });
      glide(envToFilter.gain, mod.envelopeCents);

      // Wobble
      glide(lfoToFilter.gain, mod.lfoCents);
      glide(lfoToPitch.gain, wob.enabled ? wob.pitchAmount : 0);
      glide(lfoToFm.gain, wob.enabled ? (fm.amount / 10) * (wob.fmAmount / 100) : 0);
      glide(lfoToFormant.gain, wob.enabled ? live.formant.lfoAmount * 12 : 0);
      updateLfoRate(now);
      if (changed('wobbleLFO', 'shape', 'phase')) startLfo(now, lfoCyclesAt(now), before ? WOBBLE_SWAP_FADE : 0);

      // Distortion, tone, vowel
      if (changed('distortion', 'enabled', 'type', 'drive')) distortionSlot.set(createWobbleDistortion(dist), wobbleDistortionMakeup(dist));
      glide(toneFilter.frequency, 500 + (dist.tone / 100) * 15000);
      if (live.formant.enabled && !formantFilters.length) formantFilters = buildFormants();
      const formants = wobbleFormants(live.formant);
      formantFilters.forEach((f, i) => glide(f.frequency, formants[i]));
      glide(dry.gain, WOBBLE_OUTPUT_GAIN * (live.formant.enabled ? 0.35 : 1));
      glide(formantMixer.gain, WOBBLE_OUTPUT_GAIN * (live.formant.enabled ? 2 : 0));

      // A layer that was switched on joins the held notes, one that was switched off leaves them.
      layers.forEach((layer) => {
        const on = layer.on();
        if (on && !layer.playing) heldNotes.forEach((velocity, note) => layer.synth.triggerAttack(note, now, velocity));
        if (!on && layer.playing) layer.synth.releaseAll(now);
        layer.playing = on;
      });
    };

    // === NOTES ===

    const attack = (note: string, t: number, v: number) => {
      // Release any existing voice for this note first to prevent voice leak
      layers.forEach(({ synth }) => { try { synth.triggerRelease(note, t); } catch { /* ignore */ } });
      updateLfoRate(t); // the song tempo may have moved since the last note
      if (live.wobbleLFO.retrigger) startLfo(t, 0);
      filter.detune.setValueAtTime(trackingCents(note), t);
      filterEnv.triggerAttack(t);
      layers.forEach(({ synth, playing }) => { if (playing) synth.triggerAttack(note, t, v); });
    };
    const release = (note: string, t: number) => layers.forEach(({ synth }) => synth.triggerRelease(note, t));

    update(null);
    return {
      update,
      attack,
      release,
      releaseAll: () => {
        layers.forEach(({ synth }) => synth.releaseAll());
        filterEnv.triggerRelease();
      },
      releaseFilterEnv: (t: number) => filterEnv.triggerRelease(t),
      dispose: () => {
        layers.forEach(({ synth }) => synth.dispose());
        unison.forEach(({ panner }) => panner.dispose());
        driveSlot.dispose();
        distortionSlot.dispose();
        lfo?.dispose();
        [...lfoDepths, oscMixer, driven, filter, filterEnv, envToFilter, distorted, toneFilter, dry, ...formantFilters, formantMixer]
          .forEach((node) => node.dispose());
        cutTargets.length = 0;
      },
    };
  };

  const graph = createSleepingGraph({
    context: output.context,
    build,
    // Longest tail after a release: the amplitude or the filter envelope, plus room for the filters to ring out.
    tail: () => Math.max(live.envelope.release, live.filterEnvelope.release) / 1000 + 0.25,
    held: () => heldNotes.size > 0,
  });

  const wrapper = {
    triggerAttackRelease: (note: string, duration: number, time?: number, velocity?: number) => {
      const t = time ?? Tone.now();
      const end = t + Tone.Time(duration).toSeconds();
      const g = graph.wake();
      g.attack(note, t, velocity ?? 0.8);
      g.release(note, end);
      g.releaseFilterEnv(end);
      graph.sleepAfter(end);
    },
    triggerAttack: (note: string, time?: number, velocity?: number) => {
      const v = velocity ?? 0.8;
      heldNotes.delete(note); // the newest note is the last key
      heldNotes.set(note, v);
      graph.wake().attack(note, time ?? Tone.now(), v);
    },
    triggerRelease: (note: string, time?: number) => {
      const t = time ?? Tone.now();
      heldNotes.delete(note);
      if (!graph.current) return;
      if (heldNotes.size === 0) graph.current.releaseFilterEnv(t);
      graph.current.release(note, t);
      graph.sleepAfter(t);
    },
    releaseAll: () => {
      heldNotes.clear();
      if (!graph.current) return;
      graph.current.releaseAll();
      graph.sleepAfter(Tone.now());
    },
    connect: (dest: Tone.InputNode) => output.connect(dest),
    disconnect: (dest?: Tone.InputNode) => output.disconnect(dest),
    dispose: () => {
      graph.dispose();
      output.dispose();
    },
    applyConfig: (newConfig: Record<string, unknown>) => {
      const before = live;
      live = mergeWobbleConfig(live, (newConfig ?? DEFAULT_WOBBLE_BASS) as Partial<WobbleBassConfig>);
      graph.current?.update(before); // an idle instance takes the edit when it is built (update(null) applies all of `live`)
    },
    volume: output.volume,
  };
  return registerCutTargets(wrapper, cutTargets) as unknown as Tone.ToneAudioNode;
}

/**
 * Reverse an AudioBuffer by copying samples in reverse order
 */
// @ts-ignore unused but kept for potential future use
export function _reverseAudioBuffer(buffer: AudioBuffer): AudioBuffer {
  const audioContext = Tone.getContext().rawContext;
  const reversed = audioContext.createBuffer(
    buffer.numberOfChannels,
    buffer.length,
    buffer.sampleRate
  );

  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = reversed.getChannelData(ch);
    for (let i = 0; i < src.length; i++) {
      dst[i] = src[src.length - 1 - i];
    }
  }
  return reversed;
}

export function createDrumKit(config: InstrumentConfig): DrumKitSynth {
  const dkConfig = config.drumKit || DEFAULT_DRUMKIT;
  return new DrumKitSynth(dkConfig);
}

export function createDubSiren(config: InstrumentConfig): Tone.ToneAudioNode {
  const dubSirenConfig = config.dubSiren || DEFAULT_DUB_SIREN;
  const synth = new DubSirenSynth(dubSirenConfig);
  
  // Apply initial volume
  synth.volume.value = getNormalizedVolume('DubSiren', config.volume);

  return synth as unknown as Tone.ToneAudioNode;
}

export function createSpaceLaser(config: InstrumentConfig): Tone.ToneAudioNode {
  const spaceLaserConfig = config.spaceLaser || DEFAULT_SPACE_LASER;
  const synth = new SpaceLaserSynth(spaceLaserConfig);

  synth.volume.value = getNormalizedVolume('SpaceLaser', config.volume);
  
  return synth as unknown as Tone.ToneAudioNode;
}

export function createV2(config: InstrumentConfig): Tone.ToneAudioNode {
  // Check if V2 Speech mode is enabled - a speech synth for singing/talking
  if (config.v2Speech || config.synthType === 'V2Speech') {
    const synth = createV2SpeechSynth(config.v2Speech || undefined);

    synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('V2', config.volume));

    return synth as unknown as Tone.ToneAudioNode;
  }

  // Regular V2 synth mode - pass V2 config for initial patch parameters
  const synth = new V2Synth(config.v2 || undefined);

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('V2', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

export function createSam(config: InstrumentConfig): Tone.ToneAudioNode {
  const samConfig = config.sam || DEFAULT_SAM;
  const synth = new SAMSynth(samConfig);

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Sam', config.volume));
  
  return synth as unknown as Tone.ToneAudioNode;
}

export function createPinkTrombone(config: InstrumentConfig): Tone.ToneAudioNode {
  const ptConfig = config.pinkTrombone || DEFAULT_PINK_TROMBONE;
  const synth = new PinkTromboneSynth(ptConfig);

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('PinkTrombone', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

export function createDECtalk(config: InstrumentConfig): Tone.ToneAudioNode {
  const dtConfig = config.dectalk || DEFAULT_DECTALK;
  const synth = new DECtalkSynth(dtConfig);

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('DECtalk', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

export function createSynare(config: InstrumentConfig): Tone.ToneAudioNode {
  const synareConfig = config.synare || DEFAULT_SYNARE;
  const synth = new SynareSynth(synareConfig);

  synth.volume.value = getNormalizedVolume('Synare', config.volume);

  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create MDA ePiano (Fender Rhodes)
 * 32-voice sample-based Rhodes piano with tremolo, autopan, overdrive
 */
export function createMdaEPiano(config: InstrumentConfig): Tone.ToneAudioNode {
  const epianoConfig = config.mdaEPiano || {};
  const synth = new MdaEPianoSynth(epianoConfig);

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MdaEPiano', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create MDA JX-10 Polysynth (Roland JX-8P inspired)
 * 8-voice dual-oscillator subtractive synth with state-variable filter
 */
export function createMdaJX10(config: InstrumentConfig): Tone.ToneAudioNode {
  const jx10Config = config.mdaJX10 || {};
  const synth = new MdaJX10Synth(jx10Config);

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MdaJX10', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create MDA DX10 FM Synth (2-operator FM)
 * 8-voice polyphonic FM synth with carrier/modulator envelopes
 */
export function createMdaDX10(config: InstrumentConfig): Tone.ToneAudioNode {
  const dx10Config = config.mdaDX10 || {};
  const synth = new MdaDX10Synth(dx10Config);

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MdaDX10', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Braids macro-oscillator (physical models + voices, 5-voice WASM)
 */
export function createBraids(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new BraidsSynth(config.braids || {});

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Braids', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Plaits macro-oscillator (upstream Mutable Instruments Plaits, 24 engines, 4-voice WASM)
 */
export function createPlaits(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new PlaitsSynth(config.plaits || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Plaits', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Lace modal resonator (12-mode bank, 5-voice WASM)
 */
export function createLace(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new LaceSynth(config.lace || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Lace', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create a VIBE FM SDK firmware host (firmware wasm in an AudioWorklet)
 */
export function createVibeHost(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new VibeHostSynth(config.vibeHost || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('VibeHost', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Tulle grain synth (17-sample factory bank, 5-voice WASM)
 */
export function createTulle(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new TulleSynth(config.tulle || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Tulle', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Bass303 acid voice (Open303 TB-303 model, mono WASM)
 */
export function createBass303(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new Bass303Synth(config.bass303 || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Bass303', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}
export function createDfdAcid(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new DfdAcidSynth(config.dfdAcid || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('DfdAcid', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}
export function createMiniTone303(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new MiniTone303Synth(config.miniTone303 || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MiniTone303', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}
export function createAtek303(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new Atek303Synth(config.atek303 || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Atek303', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Up Rough Ting (48 pads over the Amiga Hybrid's 68k core, WASM; one kit per instrument, shared by the channels)
 */
export function createUpRoughTing(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new UpRoughTingSynth(config.upRoughTing || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('UpRoughTing', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create a lemus synth that is not a package yet (WASM; one module per instrument). The machine follows from the synth type.
 */
export function createLemus(config: InstrumentConfig & { synthType: LemusSynthType }): Tone.ToneAudioNode {
  const synth = new LemusMachineSynth(config[LEMUS_CONFIG_KEY] as LemusConfig | undefined, config.synthType);
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume(config.synthType, config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Chordism chord synth (four-voice chords, WASM; one module per instrument)
 */
export function createChordism(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new ChordismSynth(config.chordism || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Chordism', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create the Monk Vocal Synth (FOF formant singer, WASM; one module per instrument)
 */
export function createMonk(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new MonkSynth(config.monk || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Monk', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/** Create a DUB-1 Dub Techno Machine voice (fm1-dub engine in WASM; its echo, plate and cloud are its own) */
export function createFm1Dub(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new Fm1DubSynth(config.fm1dub || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Fm1Dub', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/** Create a K-WASUB Bass (guizmoh/k-wasub_firmware_for_fm1 engine in WASM; its effects are its own) */
export function createKWasub(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new KWasubSynth(config.kwasub || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('KWasub', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/** Create a DUBPLATE voice (KyleWerle/DUBPLATE engine in WASM; its echo and reverb are its own) */
export function createDubplate(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new DubplateSynth(config.dubplate || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Dubplate', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/** Create a LOAF BREAKER break chopper (FLEXOR-R/loaf-breaker engine in WASM; its echo and reverb are its own) */
export function createLoafBreaker(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new LoafBreakerSynth(config.loafbreaker || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('LoafBreaker', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/** Create an AMB-1 Ambient Machine (fm1-amb engine in WASM; a note starts its piece in the note's key) */
export function createFm1Amb(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new Fm1AmbSynth(config.fm1amb || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Fm1Amb', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Amsynth (Analog Modelling Synthesizer, real WASM engine)
 * Dual-oscillator subtractive with multi-mode filter, reverb, distortion
 */
export function createAmsynth(config: InstrumentConfig): Tone.ToneAudioNode {
  const amsynthConfig = config.amsynth || {};
  const synth = new AMSynthSynth(amsynthConfig);

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Amsynth', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Raffo Synth (Minimoog clone)
 * Monophonic 4-oscillator subtractive with glide
 */
export function createRaffoSynth(config: InstrumentConfig): Tone.ToneAudioNode {
  const raffoConfig = config.raffo || {};
  const synth = new RaffoSynthEngine(raffoConfig);

  const nativePatch = (config as unknown as Record<string, unknown>).raffoNativePatch;
  if (typeof nativePatch === 'string') {
    synth.loadNativePreset(nativePatch);
  }

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('RaffoSynth', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

export function createCalfMono(config: InstrumentConfig): Tone.ToneAudioNode {
  const calfConfig = config.calfMono || {};
  const synth = new CalfMonoSynthImpl();
  void synth.init();
  // The native patch is the base; instrument.calfMono (preset values plus later knob edits) goes on top and wins.
  const nativePatch = (config as unknown as Record<string, unknown>).calfMonoNativePatch;
  if (typeof nativePatch === 'string') {
    synth.loadNativePreset(nativePatch);
  }
  synth.applyConfig(calfConfig);
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('CalfMono', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

export function createSetBfree(config: InstrumentConfig): Tone.ToneAudioNode {
  const bfreeConfig = config.setbfree || {};
  const synth = new SetBfreeSynthImpl();
  void synth.init();

  // The native patch is the base (instruments saved before the store derived setbfree from it carry only the patch);
  // instrument.setbfree holds the preset values plus every later knob edit, so it is applied on top and wins.
  const nativePresetName = (config as unknown as Record<string, unknown>).setbfreeNativePatch;
  if (typeof nativePresetName === 'string') {
    synth.loadNativePreset(nativePresetName);
  }
  synth.applyConfig(bfreeConfig);

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('SetBfree', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

export function createSynthV1(config: InstrumentConfig): Tone.ToneAudioNode {
  const sv1Config = config.synthv1 || {};
  const synth = new SynthV1SynthImpl();
  void synth.init();
  const nativePatch = (config as unknown as Record<string, unknown>).synthv1NativePatch;
  if (typeof nativePatch === 'string') {
    synth.loadNativePreset(nativePatch);
  }
  synth.applyConfig(sv1Config);
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('SynthV1', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

export function createTalNoizeMaker(config: InstrumentConfig): Tone.ToneAudioNode {
  const talConfig = config.talNoizeMaker || {};
  const synth = new TalNoizeMakerSynthImpl();
  void synth.init();

  // Check for native patch preset (complete engine state from upstream ProgramChunk.h)
  const nativePresetName = (config as unknown as Record<string, unknown>).talNativePatch;
  if (typeof nativePresetName === 'string') {
    synth.loadNativePreset(nativePresetName);
  } else {
    // Load first native preset as default — WASM init state is silent without a patch
    synth.loadNativePreset('! Startup Juno Osc TAL');
  }
  // The patch is the base; instrument.talNoizeMaker (preset values plus later knob edits) goes on top and wins.
  synth.applyConfig(talConfig);

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('TalNoizeMaker', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

export function createAeolus(config: InstrumentConfig): Tone.ToneAudioNode {
  const aeolusConfig = config.aeolus || {};
  const synth = new AeolusSynthImpl();
  void synth.init();
  synth.applyConfig(aeolusConfig);
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Aeolus', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMonique(config: InstrumentConfig): Tone.ToneAudioNode {
  const moniqueConfig = config.monique || {};
  const synth = new MoniqueSynthEngine(moniqueConfig);
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Monique', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

export function createVL1(config: InstrumentConfig): Tone.ToneAudioNode {
  const vl1Config = config.vl1 || {};
  const synth = new VL1SynthEngine(vl1Config);
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('VL1', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

export function createFluidSynth(config: InstrumentConfig): Tone.ToneAudioNode {
  // The constructor takes the config so a drum-bank instrument gets a drum slot.
  const synth = new FluidSynthSynthImpl(config.fluidsynth || {});
  void synth.init();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('FluidSynth', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

export function createSfizz(config: InstrumentConfig): Tone.ToneAudioNode {
  const sfizzConfig = config.sfizz || {};
  const synth = new SfizzEngine();
  void synth.init();
  synth.applyConfig(sfizzConfig);
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Sfizz', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

export function createZynAddSubFX(config: InstrumentConfig): Tone.ToneAudioNode {
  const zasfxConfig = config.zynaddsubfx || {};
  const synth = new ZynAddSubFXSynthImpl();
  void synth.init();
  // Check for native XML preset (loaded by ZynAddSubFX's own XML parser)
  const xmlPresetName = (config as unknown as Record<string, unknown>).zynaddsubfxXmlPreset;
  if (config.zynaddsubfxXml) {
    // The stored knobs go on top of the document: edits made after an import survive the reload.
    void synth.loadXmlText(config.zynaddsubfxXml, zasfxConfig);
  } else if (typeof xmlPresetName === 'string') {
    synth.setPreset(xmlPresetName);
  } else {
    synth.applyConfig(zasfxConfig);
  }
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('ZynAddSubFX', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create CZ-101 Phase Distortion Synthesizer
 * 8-voice Phase Distortion synthesis with DCO/DCW/DCA envelopes
 */

export function createCZ101(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new CZ101Synth();
  void synth.init();

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('CZ101', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create CEM3394 Analog Synthesizer Voice
 * 8-voice analog synthesis with VCO, VCF, VCA (Prophet VS, Matrix-6, ESQ-1)
 */

export function createCEM3394(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new CEM3394Synth();

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('CEM3394', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Sega Saturn SCSP (YMF292-F) Sound Processor
 * 32-voice synthesis with ADSR, LFO, and FM capabilities
 */

export function createSCSP(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new SCSPSynth();

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('SCSP', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Ensoniq VFX (ES5506) Wavetable Synthesizer
 * 32-voice wavetable synthesis with resonant filters
 */

export function createVFX(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new VFXSynth();
  synth.applyParameters(config.parameters);
  synth.init().then(() => {
    if (synth.getStatus().romLoaded) {
      import('../../stores/useInstrumentStore').then(({ useInstrumentStore }) => {
        const store = useInstrumentStore.getState();
        const inst = store.instruments.find((i) => i.id === config.id);
        if (inst) {
          store.updateInstrument(config.id, {
            mame: { ...(inst.mame ?? {}), romsLoaded: true },
          });
        }
      }).catch(() => {});
    }
  }).catch(() => {});

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEVFX', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Roland D-50 Linear Arithmetic Synthesizer
 * 16-voice LA synthesis (PCM attacks + digital sustain)
 */

export function createD50(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new D50Synth();
  synth.applyParameters(config.parameters);

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('D50', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Roland SA-synthesis Digital Piano (RdPiano WASM)
 * Cycle-accurate MKS-20 / MK-80 emulation with SpaceD chorus
 */

export function createRdPiano(config: InstrumentConfig): Tone.ToneAudioNode {
  const rdpianoConfig = config.rdpiano || {};
  const synth = new RdPianoSynth(rdpianoConfig);
  applyChipParameters(synth, { ...config, parameters: resolveChipParameters('MAMERSA', config.parameters) });

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMERSA', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Yamaha MU-2000 (SWP30) Wavetable Synthesizer
 * 64-voice GM2/XG compatible wavetable synthesis
 */

export function createMU2000(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new MU2000Synth();
  void synth.init();
  applyChipParameters(synth, { ...config, parameters: resolveChipParameters('MAMESWP30', config.parameters) });

  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMESWP30', config.volume));

  return synth as unknown as Tone.ToneAudioNode;
}

// ─── Buzz3o3DF (Devil Fish variant) ───────────────────────────────


export function createBuzz3o3DF(config: InstrumentConfig): BuzzmachineGenerator {
  const synth = new BuzzmachineGenerator(BuzzmachineType.OOMEK_AGGRESSOR_DF);

  if (config.tb303) synth.applyTB303Config(config.tb303);

  // Apply normalized volume (always, even without tb303 config)
  const normalizedVolume = getNormalizedVolume('Buzz3o3DF', config.volume);
  synth.output.gain.value = Tone.dbToGain(normalizedVolume);

  return synth;
}

// ─── MAME Hardware-Accurate Synths ────────────────────────────────

/** Apply config.parameters to a MAME chip synth via setParam/loadPreset */

export function applyChipParameters(synth: { setParam: (key: string, value: number) => void; loadPreset?: (index: number) => void; applyStoredParameters?: (params: Record<string, unknown> | undefined) => void }, config: InstrumentConfig): void {
  const params = config.parameters;
  if (!params) return;
  // If _program is set, load built-in WASM preset first (not all chips support it)
  if (typeof params._program === 'number' && typeof synth.loadPreset === 'function') {
    synth.loadPreset(params._program);
  }
  synth.applyStoredParameters?.(params);
  // Apply individual parameter overrides
  for (const [key, value] of Object.entries(params)) {
    if (key === '_program' || typeof value !== 'number') continue;
    synth.setParam(key, value);
  }
}


export function createMAMEASC(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new ASCSynth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEASC', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEAstrocade(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new AstrocadeSynth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEAstrocade', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEC352(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new C352Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEC352', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEES5503(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new ES5503Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEES5503', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEICS2115(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new ICS2115Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEICS2115', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEK054539(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new K054539Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEK054539', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEMEA8000(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new MEA8000Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEMEA8000', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMERF5C400(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new RF5C400Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMERF5C400', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMESN76477(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new SN76477Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMESN76477', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMESNKWave(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new SNKWaveSynth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMESNKWave', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMESP0250(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new SP0250Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMESP0250', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMETMS36XX(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new TMS36XXSynth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMETMS36XX', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMETMS5220(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new TMS5220Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMETMS5220', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMETR707(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new TR707Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMETR707', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEUPD931(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new UPD931Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEUPD931', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEUPD933(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new UPD933Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEUPD933', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEVotrax(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new VotraxSynth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEVotrax', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEYMF271(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new YMF271Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEYMF271', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEYMOPQ(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new YMOPQSynth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEYMOPQ', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEVASynth(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new VASynthSynth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEVASynth', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMECMI(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new CMISynth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMECMI', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEFZPCM(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new FZSynth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEFZPCM', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEPS1SPU(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new PS1SPUSynth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEPS1SPU', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEZSG2(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new ZSG2Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEZSG2', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEKS0164(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new KS0164Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEKS0164', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMESWP00(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new SWP00Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMESWP00', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMESWP20(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new SWP20Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMESWP20', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMERolandGP(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new RolandGPSynth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMERolandGP', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMES14001A(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new S14001ASynth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMES14001A', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEVLM5030(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new VLM5030Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEVLM5030', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createMAMEHC55516(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new HC55516Synth();
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('MAMEHC55516', config.volume));
  applyChipParameters(synth, config);
  return synth as unknown as Tone.ToneAudioNode;
}

export function createModularSynth(config: InstrumentConfig): DevilboxSynth {
  const patchConfig = config.modularSynth || DEFAULT_MODULAR_PATCH;
  const synth = new ModularSynth(patchConfig);
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('ModularSynth', config.volume));
  return synth;
}


/**
 * Create Elements modal synthesis voice (upstream Mutable Instruments Elements, mono WASM)
 */
export function createElements(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new ElementsSynth(config.elements || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Elements', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}

/**
 * Create Rings resonator (upstream Mutable Instruments Rings, notes strum the internal exciter)
 */
export function createRings(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = new RingsSynth(config.rings || {});
  synth.output.gain.value = Tone.dbToGain(getNormalizedVolume('Rings', config.volume));
  return synth as unknown as Tone.ToneAudioNode;
}
