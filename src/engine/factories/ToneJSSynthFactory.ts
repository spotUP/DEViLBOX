/**
 * ToneJSSynthFactory - Creates Tone.js built-in synth instances.
 * Extracted from InstrumentFactory.ts
 */

import * as Tone from 'tone';
import type { ChipSynthConfig, InstrumentConfig, OrganConfig, PitchEnvelopeConfig, PWMSynthConfig, StringMachineConfig, SuperSawConfig } from '@typedefs/instrument';
import {
  DEFAULT_SUPERSAW,
  DEFAULT_POLYSYNTH,
  DEFAULT_ORGAN,
  DEFAULT_DRUM_MACHINE,
  DEFAULT_CHIP_SYNTH,
  DEFAULT_PWM_SYNTH,
  DEFAULT_STRING_MACHINE,
} from '@/types/instrument';
import { deepMerge } from '@/lib/migration';
import { ArpeggioEngine } from '../ArpeggioEngine';
import { getNormalizedVolume } from './volumeNormalization';
import { registerVoiceSource } from '../tone/toneVoiceProbe';
import { createSleepingGraph } from '../tone/sleepingGraph';
import { HeldParam, SleepingSynth, inContext, type HeldNode } from '../tone/sleepingSynth';
import { layeredVoiceClass, type VoiceLayer } from '../tone/layeredVoice';
import { createSampleHold, loadSampleHold } from '../tone/sampleHold';
import { createMetalSynthNode, createToneSynthNode, toneVoiceOptions, toneVoiceTypeOf } from '../tone/toneSynthKnobs';


/**
 * Dispatch to the appropriate Tone.js synth creator.
 * Returns null if synthType is not a Tone.js type.
 */
export function createToneJSSynth(config: InstrumentConfig): Tone.ToneAudioNode | null {
  switch (config.synthType) {
    case 'Synth': return createSynth(config);
    case 'MonoSynth': return createMonoSynth(config);
    case 'DuoSynth': return createDuoSynth(config);
    case 'FMSynth': return createFMSynth(config);
    case 'ToneAM': return createAMSynth(config);
    case 'PluckSynth': return createPluckSynth(config);
    case 'MetalSynth': return createMetalSynth(config);
    case 'MembraneSynth': return createMembraneSynth(config);
    case 'NoiseSynth': return createNoiseSynth(config);
    case 'Sampler': {
      const hasMODMetadata = config.metadata?.modPlayback?.usePeriodPlayback;
      if (hasMODMetadata) {
        return createPlayer(config);
      }
      return createSampler(config);
    }
    case 'Player': return createPlayer(config);
    case 'GranularSynth': return createGranularSynth(config);
    case 'SuperSaw': return createSuperSaw(config);
    case 'PolySynth': return createPolySynth(config);
    case 'Organ': return createOrgan(config);
    case 'DrumMachine': return createDrumMachine(config);
    case 'ChipSynth': return createChipSynth(config);
    case 'PWMSynth': return createPWMSynth(config);
    case 'StringMachine': return createStringMachine(config);
    case 'ChiptuneModule': return createSynth(config);
    default: return null;
  }
}


/** A wrapper that releases a voice before re-attacking it (voice-leak guard); the Tone node is registered for the voice probe. */
function polyWrapper(synth: Tone.PolySynth): Tone.ToneAudioNode {
  return registerVoiceSource({
    triggerAttackRelease: (note: string, duration: number, time?: number, velocity?: number) => {
      // Release any existing voice for this note first to prevent voice leak
      try { synth.triggerRelease(note, time); } catch { /* ignore */ }
      synth.triggerAttackRelease(note, duration, time, velocity);
    },
    triggerAttack: (note: string, time?: number, velocity?: number) => {
      try { synth.triggerRelease(note, time); } catch { /* ignore */ }
      synth.triggerAttack(note, time, velocity);
    },
    triggerRelease: (note: string, time?: number) => synth.triggerRelease(note, time),
    releaseAll: () => synth.releaseAll?.(),
    connect: (dest: Tone.InputNode) => synth.connect(dest),
    disconnect: (dest?: Tone.InputNode) => synth.disconnect(dest),
    dispose: () => synth.dispose(),
    volume: synth.volume,
  } as unknown as Tone.ToneAudioNode, synth);
}

// The pitch envelope, detune, octave and LFO of these five run inside the voice (tone/toneSynthKnobs ToneRig).
export function createSynth(config: InstrumentConfig): Tone.ToneAudioNode {
  return polyWrapper(createToneSynthNode('Synth', config) as Tone.PolySynth);
}

export function createMonoSynth(config: InstrumentConfig): Tone.MonoSynth {
  return createToneSynthNode('MonoSynth', config) as Tone.MonoSynth;
}

export function createDuoSynth(config: InstrumentConfig): Tone.ToneAudioNode {
  const synth = createToneSynthNode('DuoSynth', config) as Tone.DuoSynth;
  // DuoSynth is monophonic (2 oscillators per single voice) but can still get stuck
  // if triggered rapidly before release completes. Wrap to force release before attack.
  return registerVoiceSource({
    triggerAttackRelease: (note: string, duration: number, time?: number, velocity?: number) => {
      try { synth.triggerRelease(time); } catch { /* ignore */ }
      synth.triggerAttackRelease(note, duration, time, velocity);
    },
    triggerAttack: (note: string, time?: number, velocity?: number) => {
      try { synth.triggerRelease(time); } catch { /* ignore */ }
      synth.triggerAttack(note, time, velocity);
    },
    kind: 'mono', // releaseToneNote: takes (time), no note
    triggerRelease: (time?: number) => synth.triggerRelease(time),
    releaseAll: () => { try { synth.triggerRelease(); } catch { /* ignore */ } },
    connect: (dest: Tone.InputNode) => synth.connect(dest),
    disconnect: (dest?: Tone.InputNode) => synth.disconnect(dest),
    dispose: () => synth.dispose(),
    volume: synth.volume,
  } as unknown as Tone.ToneAudioNode, synth);
}

export function createFMSynth(config: InstrumentConfig): Tone.ToneAudioNode {
  return polyWrapper(createToneSynthNode('FMSynth', config) as Tone.PolySynth);
}

export function createAMSynth(config: InstrumentConfig): Tone.ToneAudioNode {
  return polyWrapper(createToneSynthNode('ToneAM', config) as Tone.PolySynth);
}

export function createPluckSynth(config: InstrumentConfig): Tone.ToneAudioNode {
  // PluckSynth (Karplus-Strong) — use directly, NOT wrapped in PolySynth.
  // PolySynth(PluckSynth) fails because PluckSynth doesn't expose the standard
  // frequency/envelope interface that PolySynth expects from its voice type.
  const synth = new Tone.PluckSynth(toneVoiceOptions('PluckSynth', config));
  synth.volume.value = getNormalizedVolume('PluckSynth', config.volume);

  return registerVoiceSource({
    triggerAttack: (note: string | number, time?: number) =>
      synth.triggerAttack(note as string, time),
    triggerRelease: (_note?: string | number, time?: number) =>
      synth.triggerRelease(time),
    triggerAttackRelease: (note: string | number, _duration: number, time?: number) =>
      synth.triggerAttack(note as string, time),
    releaseAll: () => {},
    connect: (dest: Tone.InputNode) => synth.connect(dest),
    disconnect: (dest?: Tone.InputNode) => synth.disconnect(dest),
    dispose: () => synth.dispose(),
    volume: synth.volume,
  } as unknown as Tone.ToneAudioNode, synth);
}

export function createMetalSynth(config: InstrumentConfig): Tone.ToneAudioNode {
  return createMetalSynthNode(config) as unknown as Tone.ToneAudioNode;
}

export function createMembraneSynth(config: InstrumentConfig): Tone.MembraneSynth {
  return new Tone.MembraneSynth({
    ...toneVoiceOptions('MembraneSynth', config),
    volume: getNormalizedVolume('MembraneSynth', config.volume),
  } as Partial<Tone.MembraneSynthOptions>);
}

export function createNoiseSynth(config: InstrumentConfig): Tone.NoiseSynth {
  return new Tone.NoiseSynth({
    ...toneVoiceOptions('NoiseSynth', config),
    volume: getNormalizedVolume('NoiseSynth', config.volume),
  } as Partial<Tone.NoiseSynthOptions>);
}

export function createSampler(config: InstrumentConfig): Tone.Sampler {
  // Priority 1: Check for multi-sample map (Pro Bake)
  if (config.sample?.multiMap && Object.keys(config.sample.multiMap).length > 0) {
    console.log(`[InstrumentFactory] Creating Multi-Sampler for ${config.name} with ${Object.keys(config.sample.multiMap).length} samples`);
    return new Tone.Sampler({
      urls: config.sample.multiMap,
      volume: getNormalizedVolume('Sampler', config.volume),
    });
  }

  // Priority 2: Check for sample URL from parameters (Legacy/Upload)
  const params = config.parameters as Record<string, string | number> | undefined;
  const sampleUrl = params?.sampleUrl as string | undefined || config.sample?.url;
  const baseNote = config.sample?.baseNote || 'C4';

  // CRITICAL: Check if this is a MOD/XM instrument loaded from localStorage
  if (!sampleUrl && config.metadata?.importedFrom) {
    console.error(
      `[InstrumentFactory] CRITICAL: MOD/XM instrument "${config.name}" has no audio data!`,
      'This happens when instruments are loaded from localStorage.',
      'AudioBuffers and blob URLs cannot be serialized to JSON.',
      'Solution: Re-import the MOD/XM file to restore audio.'
    );
  }

  if (sampleUrl) {
    console.log(`[InstrumentFactory] Creating Sampler with sample URL:`, {
      instrumentId: config.id,
      baseNote,
      hasUrl: !!sampleUrl,
      urlPreview: String(sampleUrl).substring(0, 50) + '...',
    });

    // Map sample to its actual base note
    const urls: { [note: string]: string } = {};
    urls[baseNote] = sampleUrl as string;

    return new Tone.Sampler({
      urls,
      volume: getNormalizedVolume('Sampler', config.volume),
    });
  }

  // No sample loaded - create empty sampler
  console.warn(`[InstrumentFactory] Creating empty Sampler (no sample URL provided)`);
  return new Tone.Sampler({
    volume: getNormalizedVolume('Sampler', config.volume),
  });
}

export function createPlayer(config: InstrumentConfig): Tone.Player {
  // Get sample URL from parameters (base64 data URL from user upload)
  const pp = config.parameters as Record<string, string | number> | undefined;
  const sampleUrl = pp?.sampleUrl as string | undefined;
  const reverseMode = pp?.reverseMode || 'forward';

  if (sampleUrl) {
    const player = new Tone.Player({
      url: sampleUrl as string,
      volume: getNormalizedVolume('Player', config.volume),
      reverse: reverseMode === 'reverse',
    });
    return player;
  }

  // No sample loaded - create empty player
  return new Tone.Player({
    volume: getNormalizedVolume('Player', config.volume),
  });
}

export function createGranularSynth(config: InstrumentConfig): Tone.GrainPlayer {
  // Get sample URL and granular config
  const sampleUrl = config.granular?.sampleUrl || (config.parameters as Record<string, string> | undefined)?.sampleUrl;
  const granularConfig = config.granular;

  if (sampleUrl) {
    const grainPlayer = new Tone.GrainPlayer({
      url: sampleUrl as string,
      grainSize: (granularConfig?.grainSize || 100) / 1000, // ms to seconds
      overlap: (granularConfig?.grainOverlap || 50) / 100, // percentage to ratio
      playbackRate: granularConfig?.playbackRate || 1,
      detune: granularConfig?.detune || 0,
      reverse: granularConfig?.reverse || false,
      loop: true,
      loopStart: 0,
      loopEnd: 0, // 0 = end of buffer
      volume: getNormalizedVolume('GranularSynth', config.volume),
    });
    return grainPlayer;
  }

  // No sample loaded - create with placeholder
  return new Tone.GrainPlayer({
    grainSize: 0.1,
    overlap: 0.5,
    playbackRate: 1,
    loop: true,
    volume: getNormalizedVolume('GranularSynth', config.volume),
  });
}

/** A Tone.Synth PolySynth that sounds through `chain` and is asleep while it sounds nothing. With `layers` its voices have more oscillators. */
function sleepingPoly(config: InstrumentConfig, options: Record<string, unknown>, chain: () => Record<string, Tone.ToneAudioNode>): SleepingSynth {
  return new SleepingSynth({
    kind: 'poly',
    options,
    // The level sits on `volume`, where a volume edit writes it: in the voices as well, an edit counted it twice.
    volume: getNormalizedVolume(config.synthType, config.volume),
    build: (voice) => {
      const synth = new Tone.PolySynth('layers' in options ? layeredVoiceClass() : Tone.Synth, voice.options as never);
      synth.volume.setValueAtTime(voice.volume.value, 0);
      return { synth, chain: chain() };
    },
  });
}

/** A running chorus; started at the immediate time, because a note played live can sound before `now()`. */
const runningChorus = (options: Record<string, unknown>): Tone.Chorus => new Tone.Chorus(options as Partial<Tone.ChorusOptions>).start(Tone.immediate());

/** Tone lowers every oscillator of a fat oscillator by 6 dB and 1.1 dB per voice; the sum keeps the level of one saw. */
const unisonOscillator = (sound: SuperSawConfig) => ({
  count: sound.voices,
  spread: sound.detune,
  volume: 6 + 1.1 * sound.voices - 10 * Math.log10(sound.voices),
});

const superSawEnvelope = (env: SuperSawConfig['envelope']) => ({
  attack: env.attack / 1000, decay: env.decay / 1000, sustain: env.sustain / 100, release: env.release / 1000,
});

/** The filter envelope of a SuperSaw or PWMSynth. */
interface FilterContour { filter: { envelopeAmount: number }; filterEnvelope: SuperSawConfig['filterEnvelope'] }

/** Full filter envelope amount moves the cutoff four octaves, up or down. */
const superSawFilterOctaves = (sound: FilterContour): number => sound.filter.envelopeAmount / 25;

/** `mix` blends the ensemble chorus over the unison saws, `stereoSpread` sets how far apart its two sides are. */
const superSawChorus = (sound: SuperSawConfig) => ({
  depth: Math.min(1, sound.detune / 50), wet: sound.mix / 100, spread: sound.stereoSpread * 1.8,
});

/** A filter whose cutoff follows its own envelope, on top of the cutoff knob. */
class EnvelopedFilter extends Tone.Filter {
  private readonly contour = new Tone.Envelope({ context: this.context });
  private readonly depth = new Tone.Gain({ context: this.context, gain: 0 });

  shape(sound: FilterContour): this {
    this.contour.set(superSawEnvelope(sound.filterEnvelope));
    this.depth.gain.value = superSawFilterOctaves(sound) * 1200;
    return this;
  }

  follow(): this {
    this.contour.chain(this.depth, this.detune);
    return this;
  }

  /** Move the cutoff by `cents` from `time` on, under the envelope. */
  shift(cents: number, time: number): void { this.detune.setValueAtTime(cents, time); }

  attack(time: Tone.Unit.Time): void { this.contour.triggerAttack(time); }
  release(time: Tone.Unit.Time): void { this.contour.triggerRelease(time); }

  override dispose(): this {
    super.dispose();
    this.contour.dispose();
    this.depth.dispose();
    return this;
  }
}

const superSawSound = (sound?: Partial<SuperSawConfig>): SuperSawConfig => ({
  ...DEFAULT_SUPERSAW, ...sound,
  envelope: { ...DEFAULT_SUPERSAW.envelope, ...sound?.envelope },
  filter: { ...DEFAULT_SUPERSAW.filter, ...sound?.filter },
  filterEnvelope: { ...DEFAULT_SUPERSAW.filterEnvelope, ...sound?.filterEnvelope },
});

/** The SuperSaw of a tracker channel: one voice, so that slides and vibrato reach its pitch. */
export function createSuperSawMono(config: InstrumentConfig): Tone.ToneAudioNode {
  const options = (sound: SuperSawConfig) => ({
    oscillator: unisonOscillator(sound),
    envelope: superSawEnvelope(sound.envelope),
    filter: { type: sound.filter.type, Q: sound.filter.resonance / 10 },
    filterEnvelope: { ...superSawEnvelope(sound.filterEnvelope), baseFrequency: sound.filter.cutoff, octaves: superSawFilterOctaves(sound) },
  });
  const sound = superSawSound(config.superSaw);
  const start = options(sound);
  const synth: SleepingSynth = new SleepingSynth({
    kind: 'mono', monoFilter: true,
    options: { ...start, oscillator: { type: 'fatsawtooth', ...start.oscillator }, filter: { ...start.filter, rolloff: -24 } },
    volume: getNormalizedVolume(config.synthType, config.volume),
    build: (voice) => ({
      synth: new Tone.MonoSynth({ ...voice.options, volume: voice.volume.value }),
      chain: { chorus: runningChorus(chorus.options) },
    }),
  });
  const chorus: HeldNode = synth.holdNode('chorus', { frequency: 4, delayTime: 2.5, ...superSawChorus(sound) });
  return Object.assign(synth, {
    applyConfig: (next: Partial<SuperSawConfig>) => {
      const edited = superSawSound(next);
      synth.set(options(edited));
      chorus.set(superSawChorus(edited));
    },
  }) as unknown as Tone.ToneAudioNode;
}

export function createSuperSaw(config: InstrumentConfig): Tone.ToneAudioNode {
  let sound = superSawSound(config.superSaw);
  let liveFilter: EnvelopedFilter | null = null;
  const heldNotes = new Set<string>();

  const synth = sleepingPoly(config, {
    oscillator: { type: 'fatsawtooth', ...unisonOscillator(sound) },
    envelope: superSawEnvelope(sound.envelope),
  }, () => {
    liveFilter = new EnvelopedFilter(filter.options).shape(sound).follow();
    return { filter: liveFilter, chorus: runningChorus(chorus.options) };
  });

  const filterOptions = () => ({ type: sound.filter.type, frequency: sound.filter.cutoff, Q: sound.filter.resonance / 10 });
  const filter = synth.holdFilter('filter', { ...filterOptions(), rolloff: -24 });
  const chorus = synth.holdNode('chorus', { frequency: 4, delayTime: 2.5, ...superSawChorus(sound) });

  // Setup pitch envelope if enabled
  const pitchEnv = config.pitchEnvelope;
  const hasPitchEnv = pitchEnv?.enabled && pitchEnv.amount !== 0;

  // Return a wrapper object
  return registerVoiceSource({
    triggerAttackRelease: (note: string, duration: number, time?: number, velocity?: number) => {
      const t = time ?? Tone.now();
      // Release any existing voice for this note first to prevent voice leak
      try { synth.triggerRelease(note, t); } catch { /* ignore */ }
      if (hasPitchEnv) {
        applyPitchEnvelope(synth, pitchEnv!, t, duration);
      }
      synth.triggerAttackRelease(note, duration, t, velocity);
      liveFilter?.attack(t);
      if (heldNotes.size === 0) liveFilter?.release(t + Tone.Time(duration).toSeconds());
    },
    triggerAttack: (note: string, time?: number, velocity?: number) => {
      const t = time ?? Tone.now();
      // Release any existing voice for this note first to prevent voice leak
      try { synth.triggerRelease(note, t); } catch { /* ignore */ }
      if (hasPitchEnv) {
        triggerPitchEnvelopeAttack(synth, pitchEnv!, t);
      }
      synth.triggerAttack(note, t, velocity);
      heldNotes.add(note);
      liveFilter?.attack(t);
    },
    triggerRelease: (note: string, time?: number) => {
      const t = time ?? Tone.now();
      if (hasPitchEnv) {
        triggerPitchEnvelopeRelease(synth, pitchEnv!, t);
      }
      synth.triggerRelease(note, t);
      if (heldNotes.delete(note) && heldNotes.size === 0 && synth.awakeVoice) liveFilter?.release(t);
    },
    releaseAll: () => {
      synth.set({ detune: 0 }); // Reset pitch on release all
      synth.releaseAll?.();
      heldNotes.clear();
      if (synth.awakeVoice) liveFilter?.release(Tone.now());
    },
    connect: (dest: Tone.InputNode) => synth.connect(dest),
    disconnect: (dest?: Tone.InputNode) => synth.disconnect(dest),
    dispose: () => synth.dispose(),
    applyConfig: (newConfig: Partial<SuperSawConfig>) => {
      sound = superSawSound(newConfig);
      synth.set({ oscillator: unisonOscillator(sound), envelope: superSawEnvelope(sound.envelope) });
      filter.set(filterOptions());
      chorus.set(superSawChorus(sound));
      if (synth.awakeVoice) liveFilter?.shape(sound);
    },
    volume: synth.volume,
  } as unknown as Tone.ToneAudioNode, synth, { filter });
}

/**
 * PolySynth plays what the editor shows: the top-level oscillator, envelope, filter, octave and modulation of `config`
 * (`polySynth` only chooses the voice type, voice count, portamento and steal mode), through the one rigged voice
 * builder every Tone core synth uses.
 */
export function createPolySynth(config: InstrumentConfig): Tone.ToneAudioNode {
  const psConfig = config.polySynth || DEFAULT_POLYSYNTH;
  return polyWrapper(createToneSynthNode(toneVoiceTypeOf(config), config, { polyphony: psConfig.voiceCount }) as Tone.PolySynth);
}

/**
 * Harmonic number of each drawbar (16', 5 1/3', 8', 4', 2 2/3', 2', 1 3/5', 1 1/3', 1') counted from the 16'
 * sub-octave, the lowest pitch an organ voice sounds. The 8' drawbar (index 2) is the pitch of the key: harmonic 2.
 */
const DRAWBAR_HARMONICS = [1, 3, 2, 4, 6, 8, 10, 12, 16] as const;

/**
 * Tone custom-oscillator partials for a drawbar setting, as harmonics of the 16' sub-octave (play the voice an
 * octave below the key, see organVoiceNote). Normalised so they never sum above 1.0: unnormalised, Rock Organ
 * [8,8,8,0,0,0,0,0,0] peaks at 3.0 (+9.5 dB) and clips.
 */
export function organPartials(drawbars: readonly number[]): number[] {
  const partials = new Array<number>(DRAWBAR_HARMONICS[DRAWBAR_HARMONICS.length - 1]).fill(0);
  DRAWBAR_HARMONICS.forEach((harmonic, i) => { partials[harmonic - 1] = (drawbars[i] || 0) / 8; });
  const sum = partials.reduce((a, b) => a + b, 0);
  const scale = sum > 1 ? 1.0 / sum : 1.0;
  return partials.map((p) => p * scale);
}

/** The frequency the organ voice plays for a key: the 16' sub-octave, one octave below the key's pitch. */
function organVoiceNote(note: Tone.Unit.Frequency): number {
  return Tone.Frequency(note).toFrequency() / 2;
}

const organSound = (sound?: Partial<OrganConfig>): OrganConfig => ({
  ...DEFAULT_ORGAN, ...sound,
  percussion: { ...DEFAULT_ORGAN.percussion, ...sound?.percussion },
  vibrato: { ...DEFAULT_ORGAN.vibrato, ...sound?.vibrato },
  rotary: { ...DEFAULT_ORGAN.rotary, ...sound?.rotary },
});

/** V settings are the vibrato alone, C settings (chorus) blend it with the dry organ; the number is the scanner's depth. */
function organVibrato({ vibrato }: OrganConfig): { depth: number; wet: number } {
  const depth = (vibrato.depth / 100) * (Number(vibrato.type.slice(1)) / 3 || 1);
  return { depth, wet: depth === 0 ? 0 : vibrato.type.startsWith('C') ? 0.5 : 1 };
}

const organRotary = ({ rotary }: OrganConfig) => ({ frequency: rotary.speed === 'fast' ? 6 : 1, wet: rotary.enabled ? 0.5 : 0 });

/** What a key adds at its attack, beside the drawbar tone that runs through this node: percussion and key click. */
class OrganAttack extends Tone.Gain {
  private readonly percussion = new Tone.PolySynth({ context: this.context, voice: Tone.Synth, options: { oscillator: { type: 'sine' } } as never }).connect(this);
  private readonly click = new Tone.PolySynth({
    context: this.context, voice: Tone.Synth,
    options: { oscillator: { type: 'square' }, envelope: { attack: 0.001, decay: 0.004, sustain: 0, release: 0.004 } } as never,
  }).connect(this);

  /** `level` is the drawbar tone's volume in dB: it is applied before this node, so the attack takes it by hand. */
  strike(hz: number, sound: OrganConfig, level: number, time: Tone.Unit.Time | undefined, velocity: number | undefined): void {
    const { percussion, keyClick } = sound;
    if (percussion.enabled && percussion.volume > 0) {
      this.percussion.set({ envelope: { attack: 0.002, decay: percussion.decay === 'slow' ? 0.8 : 0.25, sustain: 0, release: 0.05 } });
      this.percussion.volume.value = level + Tone.gainToDb(percussion.volume / 100);
      this.percussion.triggerAttack(this.pitch(hz, sound), time, velocity);
    }
    if (keyClick > 0) {
      this.click.volume.value = level + Tone.gainToDb((keyClick / 100) * 1.5);
      this.click.triggerAttackRelease(Math.min(8000, hz * 8), 0.006, time, velocity);
    }
  }

  lift(hz: number, sound: OrganConfig, time: Tone.Unit.Time | undefined): void { this.percussion.triggerRelease(this.pitch(hz, sound), time); }
  liftAll(): void { this.percussion.releaseAll(); }

  private pitch(hz: number, { percussion }: OrganConfig): number { return hz * (percussion.harmonic === 'second' ? 2 : 3); }

  override dispose(): this {
    super.dispose();
    this.percussion.dispose();
    this.click.dispose();
    return this;
  }
}

export function createOrgan(config: InstrumentConfig): Tone.ToneAudioNode {
  let sound = organSound(config.organ);
  let attack: OrganAttack | null = null;

  // Create polyphonic sine synth for organ tone
  const synth = sleepingPoly(config, {
    oscillator: { type: 'custom', partials: organPartials(sound.drawbars) },
    envelope: {
      attack: 0.005, // Fast attack for organ click
      decay: 0.1,
      sustain: 1.0,  // Organ sustains fully
      release: 0.3,  // Longer release so note-off is audible
    },
  }, () => {
    attack = new OrganAttack(1);
    return {
      attack,
      vibrato: new Tone.Vibrato(vibrato.options as Partial<Tone.VibratoOptions>),
      rotary: new Tone.Tremolo(rotary.options).start(Tone.immediate()),
    };
  });
  // 1 ms of scanner delay at full depth bends the pitch about 37 cents each way.
  const vibrato = synth.holdNode('vibrato', { frequency: 6.9, maxDelay: 0.001, ...organVibrato(sound) });
  // Leslie/rotary effect
  const rotary = synth.holdNode('rotary', { depth: 0.3, ...organRotary(sound) });

  const keyHz = (note: Tone.Unit.Frequency): number => Tone.Frequency(note).toFrequency();
  const awakeAttack = (): OrganAttack | null => (synth.awakeVoice ? attack : null);

  return registerVoiceSource({
    triggerAttackRelease: (note: string, duration: number, time?: number, velocity?: number) => {
      const voiceNote = organVoiceNote(note);
      const t = time ?? Tone.now();
      // Release any existing voice for this note first to prevent voice leak
      try { synth.triggerRelease(voiceNote, t); } catch { /* ignore */ }
      synth.triggerAttackRelease(voiceNote, duration, t, velocity);
      awakeAttack()?.strike(keyHz(note), sound, synth.volume.value, t, velocity);
      awakeAttack()?.lift(keyHz(note), sound, t + Tone.Time(duration).toSeconds());
    },
    triggerAttack: (note: string, time?: number, velocity?: number) => {
      const voiceNote = organVoiceNote(note);
      // Release any existing voice for this note first to prevent voice leak
      try { synth.triggerRelease(voiceNote, time); } catch { /* ignore */ }
      awakeAttack()?.lift(keyHz(note), sound, time);
      synth.triggerAttack(voiceNote, time, velocity);
      awakeAttack()?.strike(keyHz(note), sound, synth.volume.value, time, velocity);
    },
    triggerRelease: (note: string, time?: number) => {
      synth.triggerRelease(organVoiceNote(note), time);
      awakeAttack()?.lift(keyHz(note), sound, time);
    },
    releaseAll: () => {
      synth.releaseAll?.();
      awakeAttack()?.liftAll();
    },
    connect: (dest: Tone.InputNode) => synth.connect(dest),
    disconnect: (dest?: Tone.InputNode) => synth.disconnect(dest),
    dispose: () => synth.dispose(),
    applyConfig: (newConfig: Partial<OrganConfig>) => {
      const next = organSound(newConfig);
      // A new percussion harmonic changes the pitch its held notes are released by.
      if (next.percussion.harmonic !== sound.percussion.harmonic) awakeAttack()?.liftAll();
      sound = next;
      synth.set({ oscillator: { partials: organPartials(sound.drawbars) } });
      vibrato.set(organVibrato(sound));
      rotary.set(organRotary(sound));
    },
    volume: synth.volume,
  } as unknown as Tone.ToneAudioNode, synth);
}

/** A drum's awake graph. `glide` is the time a live edit takes; a rebuild applies the stored edits with 0. */
interface DrumGraph {
  triggerAttack(...args: unknown[]): unknown;
  triggerAttackRelease(...args: unknown[]): unknown;
  triggerRelease(...args: unknown[]): unknown;
  releaseAll?(...args: unknown[]): unknown;
  connect(destination: Tone.InputNode): unknown;
  applyConfig(config: Record<string, unknown>, glide?: number): void;
  dispose(): unknown;
  volume: Tone.Param;
}

function glideTo(param: { rampTo(v: number, t: number): unknown; setValueAtTime(v: number, t: number): unknown }, value: number, glide: number): void {
  if (glide > 0) param.rampTo(value, glide);
  else param.setValueAtTime(value, 0);
}

/** Drums whose output level is a linear gain; the others expose decibels. */
const LINEAR_LEVEL_DRUMS: ReadonlySet<string> = new Set(['cowbell', 'clave', 'cymbal']);

export function createDrumMachine(config: InstrumentConfig): Tone.ToneAudioNode {
  const dmConfig = config.drumMachine || DEFAULT_DRUM_MACHINE;
  const { drumType } = dmConfig;
  const levelDb = getNormalizedVolume('DrumMachine', config.volume);
  if (drumType === 'hihat') return createHihat(config, dmConfig);
  if (!DRUM_GRAPHS.has(drumType)) {
    return new SleepingSynth({
      kind: 'mono', volume: levelDb,
      options: { pitchDecay: 0.05, octaves: 3, envelope: { attack: 0.001, decay: 0.3, sustain: 0, release: 0.1 } },
      build: (voice) => ({ synth: new Tone.MembraneSynth({ ...voice.options, volume: voice.volume.value } as Partial<Tone.MembraneSynthOptions>) }),
    }) as unknown as Tone.ToneAudioNode;
  }

  const output = new Tone.Gain(1);
  const { context } = output;
  let edits: Record<string, unknown> | null = null;
  let level = LINEAR_LEVEL_DRUMS.has(drumType) ? Math.pow(10, levelDb / 20) : levelDb;
  let levelEdited = false;
  let disposed = false;

  /** Seconds a strike can sound: the strikes keep the decays of the creation config, `applyConfig` changes some of them. */
  const ringSeconds = (): number => {
    const decays = [dmConfig, edits].flatMap((c) => {
      const drum = (c as Record<string, Record<string, unknown> | undefined> | null)?.[drumType];
      return [Number(drum?.decay) || 0, Number(drum?.toneDecay) || 0];
    });
    return 1 + Math.max(drumType === 'cymbal' ? 2000 : 400, ...decays) / 1000;
  };

  const graph = createSleepingGraph<DrumGraph>({
    context,
    build: () => inContext(context, () => {
      const drum = buildDrum(config, edits) as unknown as DrumGraph;
      if (edits) drum.applyConfig(edits, 0);
      if (levelEdited) drum.volume.setValueAtTime(level, 0);
      drum.connect(output);
      return drum;
    }),
    tail: ringSeconds,
    held: () => false,
  });

  const strike = (time: unknown, play: (drum: DrumGraph) => void): void => {
    if (disposed) return;
    play(graph.wake());
    graph.sleepAfter(Math.max(typeof time === 'number' ? time : output.now(), context.currentTime));
  };

  return {
    triggerAttackRelease: (...args: unknown[]) => strike(args[2], (drum) => drum.triggerAttackRelease(...args)),
    triggerAttack: (...args: unknown[]) => strike(args[1], (drum) => drum.triggerAttack(...args)),
    triggerRelease: (...args: unknown[]) => { graph.current?.triggerRelease(...args); },
    releaseAll: (...args: unknown[]) => { graph.current?.releaseAll?.(...args); },
    connect: (dest: Tone.InputNode) => output.connect(dest),
    disconnect: (dest?: Tone.InputNode) => output.disconnect(dest),
    dispose: () => {
      disposed = true;
      graph.dispose();
      output.dispose();
    },
    applyConfig: (newConfig: Record<string, unknown>) => {
      edits = { ...edits, ...newConfig };
      graph.current?.applyConfig(newConfig);
    },
    volume: new HeldParam(() => graph.current?.volume, () => level, (v) => { level = v; levelEdited = true; }),
  } as unknown as Tone.ToneAudioNode;
}

/** The drum types `buildDrum` makes; the hi-hat is one MetalSynth and any other type one MembraneSynth. */
const DRUM_GRAPHS: ReadonlySet<string> = new Set(['kick', 'snare', 'clap', 'tom', 'rimshot', 'conga', 'cowbell', 'clave', 'maracas', 'cymbal']);

function createHihat(config: InstrumentConfig, dmConfig: NonNullable<InstrumentConfig['drumMachine']>): Tone.ToneAudioNode {
  const is808 = dmConfig.machineType === '808';
  // 808 vs 909 hihat defaults - 808 uses 6-square metallic, 909 samples
  const hhDefaults808 = { tone: 40, decay: 80, metallic: 70 };   // 808: warmer, more metallic
  const hhDefaults909 = { tone: 50, decay: 100, metallic: 50 }; // 909: crisper
  const hhConfig = { ...(is808 ? hhDefaults808 : hhDefaults909), ...dmConfig.hihat };
  const sound = ({ tone, decay, metallic }: typeof hhConfig) => ({
    envelope: { attack: 0.001, decay: decay / 1000, release: is808 ? 0.02 : 0.01 },
    modulationIndex: 32 + metallic / 3,
    resonance: 4000 + tone * 40,
  });
  const frequencyOf = ({ tone }: typeof hhConfig): number => (is808 ? 180 + tone * 1.5 : 200 + tone * 2);
  let live = hhConfig;
  // Hi-hat: metal synth approximation
  const hihat = new SleepingSynth({
    kind: 'mono',
    options: { ...sound(hhConfig), harmonicity: 5.1, octaves: 1.5 },
    volume: getNormalizedVolume('DrumMachine', config.volume),
    build: (voice) => {
      const synth = new Tone.MetalSynth({ ...voice.options, volume: voice.volume.value } as Partial<Tone.MetalSynthOptions>);
      synth.frequency.setValueAtTime(frequencyOf(live), 0);
      return { synth };
    },
  });
  return Object.assign(hihat, {
    applyConfig: (newConfig: Record<string, unknown>) => {
      live = { ...hhConfig, ...(newConfig.hihat as Partial<typeof hhConfig> | undefined) };
      hihat.set({ ...sound(live), frequency: frequencyOf(live) });
    },
  }) as unknown as Tone.ToneAudioNode;
}

/** Browsers may refuse a second waveshaper curve (Web Audio throws InvalidStateError), so an unchanged amount sets none. */
function setDistortion(node: Tone.Distortion, amount: number): void {
  if (node.distortion !== amount) node.distortion = amount;
}

/** `edits` holds what `applyConfig` received while the drum slept; it sets the waveshaper curve, which is set only once. */
function buildDrum(config: InstrumentConfig, edits: Record<string, unknown> | null): Tone.ToneAudioNode {
  const dmConfig = config.drumMachine || DEFAULT_DRUM_MACHINE;
  const is808 = dmConfig.machineType === '808';

  switch (dmConfig.drumType) {
    case 'kick': {
      // 808 vs 909 kick defaults - significantly different character
      const kickDefaults808 = {
        pitch: 48,          // 808: lower base frequency
        pitchDecay: 50,
        tone: 40,
        toneDecay: 30,
        decay: 200,         // 808: slightly shorter default
        drive: 60,          // 808: more saturation
        envAmount: 2.0,     // 808: less pitch sweep
        envDuration: 110,   // 808: longer pitch envelope
        filterFreq: 250,    // 808: much lower filter (warm/boomy)
      };
      const kickDefaults909 = {
        pitch: 80,          // 909: higher, punchier
        pitchDecay: 50,
        tone: 50,
        toneDecay: 20,
        decay: 300,
        drive: 50,
        envAmount: 2.5,     // 909: more aggressive pitch sweep
        envDuration: 50,    // 909: shorter, snappier
        filterFreq: 3000,   // 909: bright/punchy
      };
      const kickConfig = {
        ...(is808 ? kickDefaults808 : kickDefaults909),
        ...dmConfig.kick
      };

      // TR-909 kick: sine oscillator with pitch envelope and saturation
      // Using MembraneSynth as base for pitch envelope capability
      const synth = new Tone.MembraneSynth({
        // pitchDecay controls how fast pitch drops - use envDuration
        pitchDecay: kickConfig.envDuration / 1000,
        // octaves controls pitch envelope depth - derive from envAmount
        // envAmount 2.5 means start at freq*2.5, so ~1.3 octaves above base
        octaves: Math.log2(kickConfig.envAmount) * 2,
        oscillator: { type: 'sine' },
        envelope: {
          attack: 0.001,
          decay: kickConfig.decay / 1000,
          sustain: 0,
          release: 0.1,
        },
        volume: getNormalizedVolume('DrumMachine', config.volume),
      });

      // Saturation via waveshaper; at drive 0 the kick passes by it, so the drive knob can open it later
      const saturationFor = (drive: number) => new Tone.Distortion({
        distortion: (drive / 100) * 0.5, // Scale to reasonable range
        oversample: '2x',
        wet: drive > 0 ? 1 : 0,
      });
      let saturation = saturationFor((edits?.kick as { drive?: number } | undefined)?.drive ?? kickConfig.drive);

      // Add lowpass filter (909: 3000Hz)
      const filter = new Tone.Filter({
        type: 'lowpass',
        frequency: kickConfig.filterFreq,
        Q: 1,
        rolloff: -24,
      });

      // Connect chain: synth -> saturation -> filter
      synth.connect(saturation);
      saturation.connect(filter);
      const output: Tone.ToneAudioNode = filter;

      // Use fixed 909 frequency (80Hz) regardless of note
      let baseNote = Tone.Frequency(kickConfig.pitch, 'hz').toNote();

      return {
        triggerAttackRelease: (_note: string, duration: number, time?: number, velocity?: number) => {
          synth.triggerAttackRelease(baseNote, duration, time, velocity);
        },
        triggerAttack: (_note: string, time?: number, velocity?: number) => {
          synth.triggerAttack(baseNote, time, velocity);
        },
        triggerRelease: (_note: string, time?: number) => {
          synth.triggerRelease(time);
        },
        releaseAll: () => { try { synth.triggerRelease(); } catch { /* ignore */ } },
        connect: (dest: Tone.InputNode) => output.connect(dest),
        disconnect: (dest?: Tone.InputNode) => output.disconnect(dest),
        dispose: () => {
          synth.dispose();
          saturation.dispose();
          filter.dispose();
        },
        applyConfig: (newConfig: Record<string, unknown>, glide = 0.1) => {
          const dmc = newConfig || DEFAULT_DRUM_MACHINE;
          if (!dmc.kick) return;
          const kc = { ...kickConfig, ...(dmc.kick as Partial<typeof kickConfig>) };
          baseNote = Tone.Frequency(kc.pitch, 'hz').toNote();

          synth.set({
            pitchDecay: kc.envDuration / 1000,
            octaves: Math.log2(kc.envAmount) * 2,
            envelope: {
              decay: kc.decay / 1000,
            }
          });
          try {
            setDistortion(saturation, (kc.drive / 100) * 0.5);
            saturation.wet.value = kc.drive > 0 ? 1 : 0;
          } catch {
            // This browser takes one curve per waveshaper: put a new one in its place
            const spent = saturation;
            saturation = saturationFor(kc.drive);
            synth.connect(saturation);
            saturation.connect(filter);
            synth.disconnect(spent);
            spent.dispose();
          }
          glideTo(filter.frequency, kc.filterFreq, glide);
        },
        volume: synth.volume,
      } as unknown as Tone.ToneAudioNode;
    }

    case 'snare': {
      // 808 vs 909 snare defaults
      const snareDefaults808 = {
        pitch: 238,           // 808: lower frequency body
        tone: 35,             // 808: more body-focused
        toneDecay: 200,       // 808: longer noise decay
        snappy: 55,           // 808: less harsh noise
        decay: 150,           // 808: slightly longer body
        envAmount: 2.5,       // 808: less aggressive pitch sweep
        envDuration: 25,      // 808: medium pitch envelope
        filterType: 'lowpass' as const, // 808: lowpass for warmth
        filterFreq: 2500,     // 808: warmer filter
      };
      const snareDefaults909 = {
        pitch: 220,           // 909: slightly higher
        tone: 25,
        toneDecay: 250,       // 909: longer
        snappy: 70,           // 909: sharper noise
        decay: 100,           // 909: snappier body
        envAmount: 4.0,       // 909: aggressive pitch sweep
        envDuration: 10,      // 909: very fast pitch drop
        filterType: 'notch' as const, // 909: characteristic notch
        filterFreq: 1000,
      };
      const snareConfig = {
        ...(is808 ? snareDefaults808 : snareDefaults909),
        ...dmConfig.snare
      };

      // Snare: pitched body with pitch envelope + filtered noise
      const body = new Tone.MembraneSynth({
        pitchDecay: snareConfig.envDuration / 1000, // 909: 10ms fast pitch drop
        octaves: Math.log2(snareConfig.envAmount) * 2, // 909: 4x = ~2 octaves
        oscillator: { type: 'sine' },
        envelope: {
          attack: 0.001,
          decay: snareConfig.decay / 1000,
          sustain: 0,
          release: 0.1,
        },
        volume: getNormalizedVolume('DrumMachine', config.volume),
      });

      // Noise component for snare "snap"
      const noise = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: {
          attack: 0.001,
          decay: snareConfig.toneDecay / 1000, // 909: 250ms
          sustain: 0,
          release: 0.05,
        },
        volume: (getNormalizedVolume('DrumMachine', config.volume)) + (snareConfig.snappy / 15 - 3),
      });

      // 909 uses notch filter at 1000Hz on snare
      const filter = new Tone.Filter({
        type: snareConfig.filterType,
        frequency: snareConfig.filterFreq,
        Q: 2,
      });

      const output = new Tone.Gain(1);
      body.connect(output);
      noise.connect(filter);
      filter.connect(output);

      // Use fixed 909 frequency
      let baseNote = Tone.Frequency(snareConfig.pitch, 'hz').toNote();

      return {
        triggerAttackRelease: (_note: string, duration: number, time?: number, velocity?: number) => {
          body.triggerAttackRelease(baseNote, duration, time, velocity);
          noise.triggerAttackRelease(duration, time, velocity);
        },
        triggerAttack: (_note: string, time?: number, velocity?: number) => {
          body.triggerAttack(baseNote, time, velocity);
          noise.triggerAttack(time, velocity);
        },
        triggerRelease: (_note: string, time?: number) => {
          body.triggerRelease(time);
          noise.triggerRelease(time);
        },
        releaseAll: () => {
          try { body.triggerRelease(); } catch { /* ignore */ }
          try { noise.triggerRelease(); } catch { /* ignore */ }
        },
        connect: (dest: Tone.InputNode) => output.connect(dest),
        disconnect: (dest?: Tone.InputNode) => output.disconnect(dest),
        dispose: () => {
          body.dispose();
          noise.dispose();
          filter.dispose();
          output.dispose();
        },
        applyConfig: (newConfig: Record<string, unknown>) => {
          const dmc = newConfig || DEFAULT_DRUM_MACHINE;
          if (!dmc.snare) return;
          const sc = { ...snareConfig, ...(dmc.snare as Partial<typeof snareConfig>) };
          baseNote = Tone.Frequency(sc.pitch, 'hz').toNote();

          body.set({
            pitchDecay: sc.envDuration / 1000,
            octaves: Math.log2(sc.envAmount) * 2,
            envelope: {
              decay: sc.decay / 1000,
            }
          });
          noise.set({
            envelope: {
              decay: sc.toneDecay / 1000,
            },
            volume: (getNormalizedVolume('DrumMachine', config.volume)) + (sc.snappy / 15 - 3),
          });
          filter.set({
            type: sc.filterType,
            frequency: sc.filterFreq,
          });
        },
        volume: body.volume,
      } as unknown as Tone.ToneAudioNode;
    }

    case 'clap': {
      // 808 vs 909 clap defaults
      const clapDefaults808 = {
        tone: 45,              // 808: slightly darker
        decay: 120,            // 808: longer reverby tail
        toneDecay: 350,        // 808: longer noise envelope
        spread: 15,            // 808: wider spread for room effect
        filterFreqs: [700, 1000] as [number, number], // 808: lower filter freqs
        modulatorFreq: 30,
      };
      const clapDefaults909 = {
        tone: 55,              // 909: brighter
        decay: 80,             // 909: snappier
        toneDecay: 250,
        spread: 10,            // 909: tighter spread
        filterFreqs: [900, 1200] as [number, number],
        modulatorFreq: 40,
      };
      const clapConfig = {
        ...(is808 ? clapDefaults808 : clapDefaults909),
        ...dmConfig.clap
      };

      // Clap: Multiple delayed noise bursts with filtering
      // Creates the "clap" effect by triggering noise at slightly
      // offset times creating a richer, more realistic clap
      const output = new Tone.Gain(1);

      // Create noise source for the sustained clap tail
      const noise = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: {
          attack: 0.001,
          decay: clapConfig.decay / 1000,
          sustain: 0,
          release: 0.05,
        },
        volume: getNormalizedVolume('DrumMachine', config.volume),
      });

      // Serial bandpass filters (909: highpass 900Hz -> bandpass 1200Hz)
      const filter1 = new Tone.Filter({
        type: 'highpass',
        frequency: clapConfig.filterFreqs[0],
        Q: 1.2,
      });
      const filter2 = new Tone.Filter({
        type: 'bandpass',
        frequency: clapConfig.filterFreqs[1],
        Q: 0.7,
      });

      // Tone filter for the initial burst character (909: 2200Hz bandpass)
      const toneFilter = new Tone.Filter({
        type: 'bandpass',
        frequency: 1000 + clapConfig.tone * 24, // Scale 0-100 to ~1000-3400Hz
        Q: 2,
      });

      noise.connect(toneFilter);
      toneFilter.connect(filter1);
      filter1.connect(filter2);
      filter2.connect(output);

      // Create additional noise bursts for the "spread" effect
      // In hardware this is done with delay lines; we simulate with timed triggers
      const burstNoises: Tone.NoiseSynth[] = [];
      const numBursts = 4;
      let { spread } = clapConfig;
      for (let i = 0; i < numBursts; i++) {
        const burstNoise = new Tone.NoiseSynth({
          noise: { type: 'white' },
          envelope: {
            attack: 0.001,
            decay: (clapConfig.toneDecay / 1000) / (i + 1), // Each burst shorter
            sustain: 0,
            release: 0.02,
          },
          volume: getNormalizedVolume('DrumMachine', config.volume) - (i * 3), // Each burst quieter
        });
        burstNoise.connect(toneFilter);
        burstNoises.push(burstNoise);
      }

      return {
        triggerAttackRelease: (_note: string, duration: number, time?: number, velocity?: number) => {
          const t = time ?? Tone.now();
          const spreadMs = spread / 1000;
          // Trigger the delayed bursts
          burstNoises.forEach((burst, i) => {
            const burstTime = t + (i * spreadMs);
            const burstVel = (velocity ?? 1) * (1 - i * 0.15);
            burst.triggerAttackRelease(duration / (i + 1), burstTime, burstVel);
          });
          // Main sustain comes last
          noise.triggerAttackRelease(duration, t + (numBursts * spreadMs), velocity);
        },
        triggerAttack: (_note: string, time?: number, velocity?: number) => {
          const t = time ?? Tone.now();
          const spreadMs = spread / 1000;
          burstNoises.forEach((burst, i) => {
            burst.triggerAttack(t + (i * spreadMs), (velocity ?? 1) * (1 - i * 0.15));
          });
          noise.triggerAttack(t + (numBursts * spreadMs), velocity);
        },
        triggerRelease: (_note: string, time?: number) => {
          noise.triggerRelease(time);
          burstNoises.forEach(burst => burst.triggerRelease(time));
        },
        releaseAll: () => {
          try { noise.triggerRelease(); } catch { /* ignore */ }
          burstNoises.forEach(burst => {
            try { burst.triggerRelease(); } catch { /* ignore */ }
          });
        },
        connect: (dest: Tone.InputNode) => output.connect(dest),
        disconnect: (dest?: Tone.InputNode) => output.disconnect(dest),
        dispose: () => {
          noise.dispose();
          burstNoises.forEach(burst => burst.dispose());
          filter1.dispose();
          filter2.dispose();
          toneFilter.dispose();
          output.dispose();
        },
        applyConfig: (newConfig: Record<string, unknown>, glide = 0.1) => {
          const dmc = newConfig || DEFAULT_DRUM_MACHINE;
          if (!dmc.clap) return;
          const cc = { ...clapConfig, ...(dmc.clap as Partial<typeof clapConfig>) };
          spread = cc.spread;

          noise.set({
            envelope: {
              decay: cc.decay / 1000,
            }
          });
          glideTo(filter1.frequency, cc.filterFreqs[0], glide);
          glideTo(filter2.frequency, cc.filterFreqs[1], glide);
          glideTo(toneFilter.frequency, 1000 + cc.tone * 24, glide);

          burstNoises.forEach((burst, i) => {
            burst.set({
              envelope: {
                decay: (cc.toneDecay / 1000) / (i + 1),
              }
            });
          });
        },
        volume: noise.volume,
      } as unknown as Tone.ToneAudioNode;
    }

    case 'tom': {
      // 808 vs 909 tom defaults
      const tomDefaults808 = {
        pitch: 160,            // 808: slightly lower
        decay: 300,            // 808: longer decay
        tone: 2,               // 808: pure sine, minimal noise
        toneDecay: 50,
        envAmount: 1.5,        // 808: gentler pitch sweep
        envDuration: 150,      // 808: longer envelope
      };
      const tomDefaults909 = {
        pitch: 200,            // 909: punchier
        decay: 200,
        tone: 5,               // 909: slight noise
        toneDecay: 100,
        envAmount: 2.0,        // 909: more aggressive
        envDuration: 100,
      };
      const tomConfig = {
        ...(is808 ? tomDefaults808 : tomDefaults909),
        ...dmConfig.tom
      };

      // Tom: pitched sine with pitch envelope
      const synth = new Tone.MembraneSynth({
        pitchDecay: tomConfig.envDuration / 1000,
        octaves: Math.log2(tomConfig.envAmount) * 2,
        oscillator: { type: 'sine' },
        envelope: {
          attack: 0.001,
          decay: tomConfig.decay / 1000,
          sustain: 0,
          release: 0.1,
        },
        volume: getNormalizedVolume('DrumMachine', config.volume),
      });

      // Small amount of noise for attack character
      const noise = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: {
          attack: 0.001,
          decay: tomConfig.toneDecay / 1000,
          sustain: 0,
          release: 0.02,
        },
        volume: (getNormalizedVolume('DrumMachine', config.volume)) - 20 + (tomConfig.tone / 5), // Very subtle noise
      });

      const output = new Tone.Gain(1);
      synth.connect(output);
      noise.connect(output);

      const baseNote = Tone.Frequency(tomConfig.pitch, 'hz').toNote();

      return {
        triggerAttackRelease: (_note: string, duration: number, time?: number, velocity?: number) => {
          synth.triggerAttackRelease(baseNote, duration, time, velocity);
          noise.triggerAttackRelease(duration * 0.3, time, velocity);
        },
        triggerAttack: (_note: string, time?: number, velocity?: number) => {
          synth.triggerAttack(baseNote, time, velocity);
          noise.triggerAttack(time, velocity);
        },
        triggerRelease: (_note: string, time?: number) => {
          synth.triggerRelease(time);
          noise.triggerRelease(time);
        },
        releaseAll: () => {
          try { synth.triggerRelease(); } catch { /* ignore */ }
          try { noise.triggerRelease(); } catch { /* ignore */ }
        },
        connect: (dest: Tone.InputNode) => output.connect(dest),
        disconnect: (dest?: Tone.InputNode) => output.disconnect(dest),
        dispose: () => {
          synth.dispose();
          noise.dispose();
          output.dispose();
        },
        applyConfig: (newConfig: Record<string, unknown>) => {
          const dmc = newConfig || DEFAULT_DRUM_MACHINE;
          const tc = dmc.tom as Record<string, number> | undefined;
          if (!tc) return;

          synth.set({
            pitchDecay: tc.envDuration / 1000,
            octaves: Math.log2(tc.envAmount) * 2,
            envelope: {
              decay: tc.decay / 1000,
            }
          });
          noise.set({
            envelope: {
              decay: tc.toneDecay / 1000,
            },
            volume: (getNormalizedVolume('DrumMachine', config.volume)) - 20 + (tc.tone / 5),
          });
        },
        volume: synth.volume,
      } as unknown as Tone.ToneAudioNode;
    }

    case 'rimshot': {
      // 808 vs 909 rimshot defaults
      const rimDefaults808 = {
        decay: 45,             // 808: slightly longer decay
        filterFreqs: [280, 450, 850] as [number, number, number], // 808: lower freqs
        filterQ: 8.0,          // 808: slightly less resonant
        saturation: 2.0,       // 808: less aggressive
      };
      const rimDefaults909 = {
        decay: 30,             // 909: snappier
        filterFreqs: [220, 500, 950] as [number, number, number],
        filterQ: 10.5,         // 909: very resonant "ping"
        saturation: 3.0,       // 909: more aggressive
      };
      const rimConfig = {
        ...(is808 ? rimDefaults808 : rimDefaults909),
        ...dmConfig.rimshot
      };

      // Rimshot: Parallel resonant bandpass filters with saturation
      // The high Q creates the characteristic "ping"
      // Uses a short noise impulse to excite the resonant filters

      // Create noise burst as impulse source
      const noise = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: {
          attack: 0.001,
          decay: rimConfig.decay / 1000,
          sustain: 0,
          release: 0.01,
        },
        volume: getNormalizedVolume('DrumMachine', config.volume),
      });

      // Three parallel resonant bandpass filters (909 characteristic)
      const filter1 = new Tone.Filter({
        type: 'bandpass',
        frequency: rimConfig.filterFreqs[0],
        Q: rimConfig.filterQ,
      });
      const filter2 = new Tone.Filter({
        type: 'bandpass',
        frequency: rimConfig.filterFreqs[1],
        Q: rimConfig.filterQ,
      });
      const filter3 = new Tone.Filter({
        type: 'bandpass',
        frequency: rimConfig.filterFreqs[2],
        Q: rimConfig.filterQ,
      });

      // Mix the parallel filters
      const filterMix = new Tone.Gain(1);
      noise.connect(filter1);
      noise.connect(filter2);
      noise.connect(filter3);
      filter1.connect(filterMix);
      filter2.connect(filterMix);
      filter3.connect(filterMix);

      // Saturation for the punchy 909 rimshot character
      const saturation = new Tone.Distortion({
        distortion: (((edits?.rimshot as { saturation?: number } | undefined)?.saturation ?? rimConfig.saturation) / 5) * 0.8, // Scale saturation
        oversample: '2x',
        wet: 1,
      });

      // Highpass to remove mud
      const highpass = new Tone.Filter({
        type: 'highpass',
        frequency: 100,
        Q: 0.5,
      });

      filterMix.connect(saturation);
      saturation.connect(highpass);

      return {
        triggerAttackRelease: (_note: string, duration: number, time?: number, velocity?: number) => {
          noise.triggerAttackRelease(duration, time, velocity);
        },
        triggerAttack: (_note: string, time?: number, velocity?: number) => {
          noise.triggerAttack(time, velocity);
        },
        triggerRelease: (_note: string, time?: number) => {
          noise.triggerRelease(time);
        },
        releaseAll: () => {
          try { noise.triggerRelease(); } catch { /* ignore */ }
        },
        connect: (dest: Tone.InputNode) => highpass.connect(dest),
        disconnect: (dest?: Tone.InputNode) => highpass.disconnect(dest),
        dispose: () => {
          noise.dispose();
          filter1.dispose();
          filter2.dispose();
          filter3.dispose();
          filterMix.dispose();
          saturation.dispose();
          highpass.dispose();
        },
        applyConfig: (newConfig: Record<string, unknown>, glide = 0.1) => {
          const dmc = newConfig || DEFAULT_DRUM_MACHINE;
          const rc = dmc.rimshot as Record<string, any> | undefined;
          if (!rc) return;

          noise.set({
            envelope: {
              decay: rc.decay / 1000,
            }
          });
          glideTo(filter1.frequency, rc.filterFreqs[0], glide);
          glideTo(filter2.frequency, rc.filterFreqs[1], glide);
          glideTo(filter3.frequency, rc.filterFreqs[2], glide);
          filter1.Q.value = rc.filterQ;
          filter2.Q.value = rc.filterQ;
          filter3.Q.value = rc.filterQ;
          setDistortion(saturation, (rc.saturation / 5) * 0.8);
        },
        volume: noise.volume,
      } as unknown as Tone.ToneAudioNode;
    }

    // =========================================================================
    // TR-808 SPECIFIC DRUM TYPES
    // Based on io-808 web emulator - 100% synthesized (no samples)
    // =========================================================================

    case 'conga': {
      // TR-808 Conga: Pure sine oscillator (higher pitched than tom, no noise)
      const congaConfig = {
        pitch: 310,           // Mid conga default
        decay: 180,           // 808: 180ms
        tuning: 50,           // 0-100% pitch interpolation
        ...dmConfig.conga
      };

      // 808 congas are pure sine - no noise component like toms
      const synth = new Tone.Synth({
        oscillator: { type: 'sine' },
        envelope: {
          attack: 0.001,
          decay: congaConfig.decay / 1000,
          sustain: 0,
          release: 0.1,
        },
        volume: getNormalizedVolume('DrumMachine', config.volume),
      });

      // Lowpass filter for warmth
      const filter = new Tone.Filter({
        type: 'lowpass',
        frequency: 10000,
        Q: 1,
      });

      synth.connect(filter);
      const baseNote = Tone.Frequency(congaConfig.pitch, 'hz').toNote();

      return {
        triggerAttackRelease: (_note: string, duration: number, time?: number, velocity?: number) => {
          synth.triggerAttackRelease(baseNote, duration, time, velocity);
        },
        triggerAttack: (_note: string, time?: number, velocity?: number) => {
          synth.triggerAttack(baseNote, time, velocity);
        },
        triggerRelease: (_note: string, time?: number) => {
          synth.triggerRelease(time);
        },
        releaseAll: () => {
          try { synth.triggerRelease(); } catch { /* ignore */ }
        },
        connect: (dest: Tone.InputNode) => filter.connect(dest),
        disconnect: (dest?: Tone.InputNode) => filter.disconnect(dest),
        dispose: () => {
          synth.dispose();
          filter.dispose();
        },
        applyConfig: (newConfig: Record<string, unknown>) => {
          const dmc = newConfig || DEFAULT_DRUM_MACHINE;
          const cc = dmc.conga as Record<string, number> | undefined;
          if (!cc) return;

          synth.set({
            envelope: {
              decay: cc.decay / 1000,
            }
          });
        },
        volume: synth.volume,
      } as unknown as Tone.ToneAudioNode;
    }

    case 'cowbell': {
      // TR-808 Cowbell: Dual square oscillators at 540Hz and 800Hz through bandpass
      // Dual envelope: short attack + longer exponential tail
      const cowbellConfig = {
        decay: 400,           // 808: 15ms short + 400ms tail
        filterFreq: 2640,     // 808: 2640Hz bandpass center
        ...dmConfig.cowbell
      };

      // Two square oscillators at fixed 808 frequencies
      const osc1 = new Tone.Oscillator({
        type: 'square',
        frequency: 540,
        volume: -6,
      });
      const osc2 = new Tone.Oscillator({
        type: 'square',
        frequency: 800,
        volume: -6,
      });

      // Short envelope for attack transient
      const shortVCA = new Tone.Gain(0);
      // Long envelope for sustaining tail
      const longVCA = new Tone.Gain(0);

      // Bandpass filter for cowbell character
      const filter = new Tone.Filter({
        type: 'bandpass',
        frequency: cowbellConfig.filterFreq,
        Q: 1,
      });

      // Mix oscillators
      const oscMix = new Tone.Gain(0.3);
      osc1.connect(oscMix);
      osc2.connect(oscMix);

      // Split to short and long VCAs
      oscMix.connect(shortVCA);
      oscMix.connect(longVCA);

      // Output mix — apply volume normalization (dB → linear)
      const normDb = getNormalizedVolume('DrumMachine', config.volume);
      const output = new Tone.Gain(Math.pow(10, normDb / 20));
      shortVCA.connect(filter);
      longVCA.connect(filter);
      filter.connect(output);

      // Start oscillators
      osc1.start(Tone.immediate());
      osc2.start(Tone.immediate());

      return {
        triggerAttackRelease: (_note: string, _duration: number, time?: number, velocity?: number) => {
          const t = time ?? Tone.now();
          const vel = velocity ?? 1;
          // Short attack envelope: 0 -> 0.375 over 2ms, then decay to 0 over 15ms
          shortVCA.gain.cancelScheduledValues(t);
          shortVCA.gain.setValueAtTime(0, t);
          shortVCA.gain.linearRampToValueAtTime(0.375 * vel, t + 0.002);
          shortVCA.gain.linearRampToValueAtTime(0, t + 0.017);
          // Long tail envelope: 0 -> 0.125 over 2ms, exponential decay over cowbell decay
          longVCA.gain.cancelScheduledValues(t);
          longVCA.gain.setValueAtTime(0.001, t + 0.015);
          longVCA.gain.exponentialRampToValueAtTime(0.125 * vel, t + 0.017);
          longVCA.gain.exponentialRampToValueAtTime(0.001, t + 0.017 + cowbellConfig.decay / 1000);
        },
        triggerAttack: (_note: string, time?: number, velocity?: number) => {
          const t = time ?? Tone.now();
          const vel = velocity ?? 1;
          shortVCA.gain.cancelScheduledValues(t);
          shortVCA.gain.setValueAtTime(0, t);
          shortVCA.gain.linearRampToValueAtTime(0.375 * vel, t + 0.002);
          shortVCA.gain.linearRampToValueAtTime(0, t + 0.017);
          longVCA.gain.cancelScheduledValues(t);
          longVCA.gain.setValueAtTime(0.001, t + 0.015);
          longVCA.gain.exponentialRampToValueAtTime(0.125 * vel, t + 0.017);
          longVCA.gain.exponentialRampToValueAtTime(0.001, t + 0.017 + cowbellConfig.decay / 1000);
        },
        triggerRelease: () => {
          // Cowbell doesn't respond to release - it's a one-shot
        },
        releaseAll: () => {
          // One-shot, nothing to release
        },
        connect: (dest: Tone.InputNode) => output.connect(dest),
        disconnect: (dest?: Tone.InputNode) => output.disconnect(dest),
        dispose: () => {
          osc1.stop();
          osc2.stop();
          osc1.dispose();
          osc2.dispose();
          shortVCA.dispose();
          longVCA.dispose();
          oscMix.dispose();
          filter.dispose();
          output.dispose();
        },
        applyConfig: (newConfig: Record<string, unknown>, glide = 0.1) => {
          const dmc = newConfig || DEFAULT_DRUM_MACHINE;
          const cc = dmc.cowbell as Record<string, number> | undefined;
          if (!cc) return;

          glideTo(filter.frequency, cc.filterFreq, glide);
        },
        volume: output.gain,
      } as unknown as Tone.ToneAudioNode;
    }

    case 'clave': {
      // TR-808 Clave: Triangle (2450Hz) + Sine (1750Hz) through bandpass + distortion
      // Creates woody "click" character
      const claveConfig = {
        decay: 40,            // 808: 40ms
        pitch: 2450,          // 808: 2450Hz triangle
        pitchSecondary: 1750, // 808: 1750Hz sine
        filterFreq: 2450,     // 808: 2450Hz bandpass
        ...dmConfig.clave
      };

      // Primary triangle oscillator
      const osc1 = new Tone.Oscillator({
        type: 'triangle',
        frequency: claveConfig.pitch,
        volume: -6,
      });
      // Secondary sine oscillator
      const osc2 = new Tone.Oscillator({
        type: 'sine',
        frequency: claveConfig.pitchSecondary,
        volume: -8,
      });

      // VCAs for envelope
      const vca1 = new Tone.Gain(0);
      const vca2 = new Tone.Gain(0);

      // Bandpass filter
      const filter = new Tone.Filter({
        type: 'bandpass',
        frequency: claveConfig.filterFreq,
        Q: 5,
      });

      // Distortion for punch (808 "swing VCA" - half-wave rectifier + soft clip)
      const distortion = new Tone.Distortion({
        distortion: 0.5,
        oversample: '2x',
        wet: 1,
      });

      // Output — apply volume normalization (dB → linear)
      const normDb = getNormalizedVolume('DrumMachine', config.volume);
      const output = new Tone.Gain(Math.pow(10, normDb / 20));

      osc1.connect(vca1);
      osc2.connect(vca2);
      vca1.connect(filter);
      vca2.connect(filter);
      filter.connect(distortion);
      distortion.connect(output);

      osc1.start(Tone.immediate());
      osc2.start(Tone.immediate());

      return {
        triggerAttackRelease: (_note: string, _duration: number, time?: number, velocity?: number) => {
          const t = time ?? Tone.now();
          const vel = velocity ?? 1;
          // Fast exponential decay
          vca1.gain.cancelScheduledValues(t);
          vca1.gain.setValueAtTime(0.7 * vel, t);
          vca1.gain.exponentialRampToValueAtTime(0.001, t + claveConfig.decay / 1000);
          vca2.gain.cancelScheduledValues(t);
          vca2.gain.setValueAtTime(0.5 * vel, t);
          vca2.gain.exponentialRampToValueAtTime(0.001, t + claveConfig.decay / 1000);
        },
        triggerAttack: (_note: string, time?: number, velocity?: number) => {
          const t = time ?? Tone.now();
          const vel = velocity ?? 1;
          vca1.gain.cancelScheduledValues(t);
          vca1.gain.setValueAtTime(0.7 * vel, t);
          vca1.gain.exponentialRampToValueAtTime(0.001, t + claveConfig.decay / 1000);
          vca2.gain.cancelScheduledValues(t);
          vca2.gain.setValueAtTime(0.5 * vel, t);
          vca2.gain.exponentialRampToValueAtTime(0.001, t + claveConfig.decay / 1000);
        },
        triggerRelease: () => { /* one-shot */ },
        releaseAll: () => { /* one-shot */ },
        connect: (dest: Tone.InputNode) => output.connect(dest),
        disconnect: (dest?: Tone.InputNode) => output.disconnect(dest),
        dispose: () => {
          osc1.stop();
          osc2.stop();
          osc1.dispose();
          osc2.dispose();
          vca1.dispose();
          vca2.dispose();
          filter.dispose();
          distortion.dispose();
          output.dispose();
        },
        applyConfig: (newConfig: Record<string, unknown>, glide = 0.1) => {
          const dmc = newConfig || DEFAULT_DRUM_MACHINE;
          const cc = dmc.clave as Record<string, number> | undefined;
          if (!cc) return;

          glideTo(filter.frequency, cc.filterFreq, glide);
        },
        volume: output.gain,
      } as unknown as Tone.ToneAudioNode;
    }

    case 'maracas': {
      // TR-808 Maracas: White noise through highpass filter (5kHz)
      // Very short decay for "shake" character
      const maracasConfig = {
        decay: 30,            // 808: 30ms (quick shake)
        filterFreq: 5000,     // 808: 5000Hz highpass
        ...dmConfig.maracas
      };

      const noise = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: {
          attack: 0.001,
          decay: maracasConfig.decay / 1000,
          sustain: 0,
          release: 0.01,
        },
        volume: getNormalizedVolume('DrumMachine', config.volume),
      });

      // Highpass filter removes low frequencies, keeps bright rattle
      const filter = new Tone.Filter({
        type: 'highpass',
        frequency: maracasConfig.filterFreq,
        Q: 1,
      });

      noise.connect(filter);

      return {
        triggerAttackRelease: (_note: string, duration: number, time?: number, velocity?: number) => {
          noise.triggerAttackRelease(duration, time, velocity);
        },
        triggerAttack: (_note: string, time?: number, velocity?: number) => {
          noise.triggerAttack(time, velocity);
        },
        triggerRelease: (_note: string, time?: number) => {
          noise.triggerRelease(time);
        },
        releaseAll: () => {
          try { noise.triggerRelease(); } catch { /* ignore */ }
        },
        connect: (dest: Tone.InputNode) => filter.connect(dest),
        disconnect: (dest?: Tone.InputNode) => filter.disconnect(dest),
        dispose: () => {
          noise.dispose();
          filter.dispose();
        },
        applyConfig: (newConfig: Record<string, unknown>, glide = 0.1) => {
          const dmc = newConfig || DEFAULT_DRUM_MACHINE;
          const mc = dmc.maracas as Record<string, number> | undefined;
          if (!mc) return;

          noise.set({
            envelope: {
              decay: mc.decay / 1000,
            }
          });
          glideTo(filter.frequency, mc.filterFreq, glide);
        },
        volume: noise.volume,
      } as unknown as Tone.ToneAudioNode;
    }

    case 'cymbal': {
      // TR-808 Cymbal: Same 6-oscillator bank as hi-hat but with 3-band processing
      // Complex multi-band filtering with separate envelopes per band
      const cymbalConfig = {
        tone: 50,             // Low/high band balance
        decay: 2000,          // 808: variable from 700-6800ms for low band
        ...dmConfig.cymbal
      };

      // 808 metallic oscillator bank - 6 square waves at inharmonic frequencies
      const oscFreqs = [263, 400, 421, 474, 587, 845];
      const oscillators: Tone.Oscillator[] = [];
      const oscMix = new Tone.Gain(0.3);

      for (const freq of oscFreqs) {
        const osc = new Tone.Oscillator({
          type: 'square',
          frequency: freq,
          volume: -10,
        });
        osc.connect(oscMix);
        osc.start(Tone.immediate());
        oscillators.push(osc);
      }

      // 3-band filtering with separate VCAs
      // Low band: 5kHz bandpass, long decay
      const lowFilter = new Tone.Filter({ type: 'bandpass', frequency: 5000, Q: 1 });
      const lowVCA = new Tone.Gain(0);
      // Mid band: 10kHz bandpass, medium decay
      const midFilter = new Tone.Filter({ type: 'bandpass', frequency: 10000, Q: 1 });
      const midVCA = new Tone.Gain(0);
      // High band: 8kHz highpass, short decay
      const highFilter = new Tone.Filter({ type: 'highpass', frequency: 8000, Q: 1 });
      const highVCA = new Tone.Gain(0);

      oscMix.connect(lowFilter);
      oscMix.connect(midFilter);
      oscMix.connect(highFilter);

      lowFilter.connect(lowVCA);
      midFilter.connect(midVCA);
      highFilter.connect(highVCA);

      // Output — apply volume normalization (dB → linear)
      const normDb = getNormalizedVolume('DrumMachine', config.volume);
      const output = new Tone.Gain(Math.pow(10, normDb / 20));
      lowVCA.connect(output);
      midVCA.connect(output);
      highVCA.connect(output);

      // Calculate envelope amounts based on tone parameter
      const lowEnvAmt = 0.666 - (cymbalConfig.tone / 100) * 0.666;
      const midEnvAmt = 0.333;
      const highEnvAmt = 0.666 - (1 - cymbalConfig.tone / 100) * 0.666;

      return {
        triggerAttackRelease: (_note: string, _duration: number, time?: number, velocity?: number) => {
          const t = time ?? Tone.now();
          const vel = velocity ?? 1;
          // Low band: longest decay (variable based on config)
          lowVCA.gain.cancelScheduledValues(t);
          lowVCA.gain.setValueAtTime(0.001, t);
          lowVCA.gain.exponentialRampToValueAtTime(lowEnvAmt * vel, t + 0.01);
          lowVCA.gain.exponentialRampToValueAtTime(0.001, t + cymbalConfig.decay / 1000);
          // Mid band: medium decay (400ms)
          midVCA.gain.cancelScheduledValues(t);
          midVCA.gain.setValueAtTime(0.001, t);
          midVCA.gain.exponentialRampToValueAtTime(midEnvAmt * vel, t + 0.01);
          midVCA.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
          // High band: short decay (150ms)
          highVCA.gain.cancelScheduledValues(t);
          highVCA.gain.setValueAtTime(0.001, t);
          highVCA.gain.exponentialRampToValueAtTime(highEnvAmt * vel, t + 0.01);
          highVCA.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
        },
        triggerAttack: (_note: string, time?: number, velocity?: number) => {
          const t = time ?? Tone.now();
          const vel = velocity ?? 1;
          lowVCA.gain.cancelScheduledValues(t);
          lowVCA.gain.setValueAtTime(0.001, t);
          lowVCA.gain.exponentialRampToValueAtTime(lowEnvAmt * vel, t + 0.01);
          lowVCA.gain.exponentialRampToValueAtTime(0.001, t + cymbalConfig.decay / 1000);
          midVCA.gain.cancelScheduledValues(t);
          midVCA.gain.setValueAtTime(0.001, t);
          midVCA.gain.exponentialRampToValueAtTime(midEnvAmt * vel, t + 0.01);
          midVCA.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
          highVCA.gain.cancelScheduledValues(t);
          highVCA.gain.setValueAtTime(0.001, t);
          highVCA.gain.exponentialRampToValueAtTime(highEnvAmt * vel, t + 0.01);
          highVCA.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
        },
        triggerRelease: () => { /* one-shot */ },
        releaseAll: () => { /* one-shot */ },
        connect: (dest: Tone.InputNode) => output.connect(dest),
        disconnect: (dest?: Tone.InputNode) => output.disconnect(dest),
        dispose: () => {
          oscillators.forEach(osc => {
            osc.stop();
            osc.dispose();
          });
          oscMix.dispose();
          lowFilter.dispose();
          midFilter.dispose();
          highFilter.dispose();
          lowVCA.dispose();
          midVCA.dispose();
          highVCA.dispose();
          output.dispose();
        },
        applyConfig: () => {
          // Cymbal parameters primarily affect triggerAttack, but we can store them
          // or update relevant static params here if needed.
          // For now, since most logic is in trigger, we just ensure it doesn't crash.
        },
        volume: output.gain,
      } as unknown as Tone.ToneAudioNode;
    }

    default:
      throw new Error(`[DrumMachine] no graph for drum type ${dmConfig.drumType}`);
  }
}

const crusherLoadedIn = new WeakSet<object>();

/** Loads the worklet modules of the lo-fi stage, once per context, so that the first note does not wait for them. */
function preloadLoFiWorklets(): void {
  const raw = Tone.getContext().rawContext;
  if (crusherLoadedIn.has(raw)) return;
  crusherLoadedIn.add(raw);
  new Tone.BitCrusher(4).dispose();
  loadSampleHold(Tone.getContext()).catch(() => { /* reported by the first note's node */ });
}

/** The converter: read at the sample rate, then rounded to the bit depth. */
const chipSampleRate = (rate: unknown) => ({ rate: Number(rate ?? DEFAULT_CHIP_SYNTH.sampleRate) });

/** Depth 0 passes the tone by the vibrato, so a sound without vibrato is not delayed by it. */
const chipVibrato = (vibrato?: Partial<ChipSynthConfig['vibrato']>) => {
  const { speed, depth } = { ...DEFAULT_CHIP_SYNTH.vibrato, ...vibrato };
  return { frequency: speed, depth: Math.min(1, depth / 100), wet: depth > 0 ? 1 : 0 };
};

/** A note asked for this close to now is a played key: its arpeggio starts and stops without waiting for the ticker. */
const ARP_ACTS_NOW_SECONDS = 0.02;

export function createChipSynth(config: InstrumentConfig): Tone.ToneAudioNode {
  // A pad saved from a preset may hold only the fields the preset names
  const chipConfig = deepMerge(DEFAULT_CHIP_SYNTH, config.chipSynth || {});
  // Live arpeggio config: presets and the editor change it after build (applyConfig/updateArpeggio).
  let arpeggioConfig = chipConfig.arpeggio;

  // Create base oscillator based on channel type
  // Note: 'pulse' channels use 'square' since Tone.Synth doesn't support pulse width
  let oscillatorType: 'square' | 'triangle' = 'square';
  if (chipConfig.channel === 'triangle') {
    oscillatorType = 'triangle';
  }

  preloadLoFiWorklets();

  if (chipConfig.channel === 'noise') {
    // Noise channel uses NoiseSynth
    const noise: SleepingSynth = new SleepingSynth({
      kind: 'noise',
      options: {
        noise: { type: 'white' },
        envelope: {
          attack: (chipConfig.envelope?.attack || 5) / 1000,
          decay: (chipConfig.envelope?.decay || 100) / 1000,
          sustain: (chipConfig.envelope?.sustain ?? 0) / 100,
          release: (chipConfig.envelope?.release || 50) / 1000,
        },
      },
      volume: getNormalizedVolume('ChipSynth', config.volume),
      build: (voice) => ({
        synth: new Tone.NoiseSynth({ ...voice.options, volume: voice.volume.value } as Partial<Tone.NoiseSynthOptions>),
        chain: { sampleHold: createSampleHold(Number(sampleHold.options.rate)), bitCrusher: new Tone.BitCrusher(Number(bitCrusher.options.bits)) },
      }),
    });

    // Add bit crusher for 8-bit sound
    const bitCrusher = noise.holdNode('bitCrusher', { bits: chipConfig.bitDepth });
    const sampleHold = noise.holdNode('sampleHold', chipSampleRate(chipConfig.sampleRate));

    return registerVoiceSource({
      triggerAttackRelease: (_note: string, duration: number, time?: number, velocity?: number) => {
        noise.triggerAttackRelease(duration, time, velocity);
      },
      triggerAttack: (_note: string, time?: number, velocity?: number) => {
        noise.triggerAttack(time, velocity);
      },
      triggerRelease: (_note: string, time?: number) => {
        noise.triggerRelease(time);
      },
      releaseAll: () => {
        // NoiseSynth doesn't have releaseAll, just release current note
        try { noise.triggerRelease(); } catch { /* ignore */ }
      },
      connect: (dest: Tone.InputNode) => noise.connect(dest),
      disconnect: (dest?: Tone.InputNode) => noise.disconnect(dest),
      dispose: () => noise.dispose(),
      applyConfig: (newConfig: Record<string, unknown>) => {
        const csc = deepMerge(DEFAULT_CHIP_SYNTH, (newConfig || {}) as Partial<ChipSynthConfig>);
        const env = csc.envelope;
        noise.set({
          envelope: {
            attack: env.attack / 1000,
            decay: env.decay / 1000,
            sustain: env.sustain / 100,
            release: env.release / 1000,
          }
        });
        bitCrusher.param('bits').value = Number(csc.bitDepth);
        sampleHold.set(chipSampleRate(csc.sampleRate));
      },
      volume: noise.volume,
    } as unknown as Tone.ToneAudioNode, noise);
  }

  // The vibrato waits `delay` ms after each key press, then comes in.
  let vibratoSound = chipConfig.vibrato;
  let liveVibrato: Tone.Vibrato | null = null;
  let keyAt = 0;
  const bringInVibrato = (fresh = false): void => {
    const { depth, wet } = chipVibrato(vibratoSound);
    const from = keyAt + vibratoSound.delay / 1000;
    const now = Math.max(keyAt, synth.context.currentTime);
    if (!synth.awakeVoice || !liveVibrato || wet === 0 || from <= now) return;
    // A vibrato made for this note is still at rest.
    if (fresh) liveVibrato.depth.setValueAtTime(0, 0);
    liveVibrato.depth.cancelAndHoldAtTime(now);
    liveVibrato.depth.linearRampToValueAtTime(0, Math.min(from, now + 0.01));
    liveVibrato.depth.setValueAtTime(0, from);
    liveVibrato.depth.linearRampToValueAtTime(depth, from + 0.05);
  };
  /** A key goes down at `time`; `play` starts its note. */
  const pressKey = (time: number | undefined, play: () => void): void => {
    const fresh = !synth.awakeVoice;
    keyAt = time ?? synth.now();
    play();
    bringInVibrato(fresh);
  };

  // Square/Triangle channels
  const synth: SleepingSynth = sleepingPoly(config, {
    oscillator: {
      type: oscillatorType,
    },
    envelope: {
      attack: chipConfig.envelope.attack / 1000,
      decay: chipConfig.envelope.decay / 1000,
      sustain: chipConfig.envelope.sustain / 100,
      release: chipConfig.envelope.release / 1000,
    },
  }, () => ({
    vibrato: (liveVibrato = new Tone.Vibrato(vibrato.options)),
    sampleHold: createSampleHold(Number(sampleHold.options.rate)),
    bitCrusher: new Tone.BitCrusher(Number(bitCrusher.options.bits)),
  }));
  const vibrato = synth.holdNode('vibrato', chipVibrato(chipConfig.vibrato));

  // Add bit crusher for 8-bit character
  const bitCrusher = synth.holdNode('bitCrusher', { bits: chipConfig.bitDepth });
  const sampleHold = synth.holdNode('sampleHold', chipSampleRate(chipConfig.sampleRate));

  // Create ArpeggioEngine only if arpeggio is ENABLED (not just configured)
  let arpeggioEngine: InstanceType<typeof ArpeggioEngine> | null = null;
  let lastArpNote: string | null = null;

  const ensureArpeggioEngine = (): void => {
    if (arpeggioEngine || !arpeggioConfig) return;
    arpeggioEngine = new ArpeggioEngine({
      config: arpeggioConfig,
      context: synth.context,
      onNoteOn: (note: string, velocity: number, duration: number, time?: number) => {
        // Release last arpeggio note before playing new one
        if (lastArpNote) {
          synth.triggerRelease(lastArpNote, time);
        }
        const fresh = !synth.awakeVoice;
        synth.triggerAttackRelease(note, duration, time, velocity);
        // The steps play under the key that started them: only a vibrato made for this step has to wait again.
        if (fresh) bringInVibrato(true);
        lastArpNote = note;
      },
      onNoteOff: (note: string, time?: number) => {
        synth.triggerRelease(note, time);
        if (lastArpNote === note) {
          lastArpNote = null;
        }
      },
    });
  };
  if (arpeggioConfig?.enabled) ensureArpeggioEngine();

  // The tracker asks for notes ahead of their time, and the arpeggio holds one state: starts and stops wait for their
  // time on the context clock, in the order they were asked, as a PolySynth's own notes do. A key played now acts now.
  const waiting = new Set<number>();
  const dropWaiting = (): void => { waiting.forEach((id) => synth.context.clearTimeout(id)); waiting.clear(); };
  const atTime = (time: number | undefined, act: () => void): void => {
    const wait = time === undefined ? 0 : time - synth.now();
    if (wait <= ARP_ACTS_NOW_SECONDS) { act(); return; }
    const id = synth.context.setTimeout(() => { waiting.delete(id); act(); }, wait);
    waiting.add(id);
  };

  // A preset or editor edit can turn the arpeggio on after the voice was built: create the
  // engine on demand, and release held arp notes when it is turned off.
  const applyArpeggio = (newConfig: typeof arpeggioConfig): void => {
    if (!newConfig) return;
    arpeggioConfig = newConfig;
    if (newConfig.enabled) ensureArpeggioEngine();
    else if (arpeggioEngine) { dropWaiting(); arpeggioEngine.stopAll(); lastArpNote = null; }
    arpeggioEngine?.updateConfig(newConfig);
  };

  // Wrapper object with arpeggio support
  const chipSynthWrapper = {
    triggerAttackRelease: (note: string, duration: number, time?: number, velocity?: number) => {
      if (arpeggioEngine && arpeggioConfig?.enabled) {
        // Start arpeggiator instead of direct note
        atTime(time, () => pressKey(time, () => arpeggioEngine?.start(note, velocity ?? 1, time)));
        // Schedule stop after duration
        if (duration && typeof duration === 'number') {
          // Audio-clock timeout, not a Transport event: the Transport is stopped
          // during live preview and would never fire the stop.
          // The synth's own context, never the global one (an offline render may have swapped it).
          const end = (time ?? synth.now()) + duration;
          atTime(end, () => arpeggioEngine?.stop(note, end));
        }
      } else {
        // Release any existing voice for this note first to prevent voice leak
        try { synth.triggerRelease(note, time); } catch { /* ignore */ }
        pressKey(time, () => synth.triggerAttackRelease(note, duration, time, velocity));
      }
    },
    triggerAttack: (note: string, time?: number, velocity?: number) => {
      if (arpeggioEngine && arpeggioConfig?.enabled) {
        atTime(time, () => pressKey(time, () => arpeggioEngine?.start(note, velocity ?? 1, time)));
      } else {
        // Release any existing voice for this note first to prevent voice leak
        try { synth.triggerRelease(note, time); } catch { /* ignore */ }
        pressKey(time, () => synth.triggerAttack(note, time, velocity));
      }
    },
    triggerRelease: (note: string, time?: number) => {
      if (arpeggioEngine && arpeggioConfig?.enabled) {
        atTime(time, () => arpeggioEngine?.stop(note, time));
      } else {
        synth.triggerRelease(note, time);
      }
    },
    releaseAll: () => {
      dropWaiting();
      if (arpeggioEngine) {
        arpeggioEngine.stopAll();
      }
      synth.releaseAll?.();
      lastArpNote = null;
    },
    connect: (dest: Tone.InputNode) => synth.connect(dest),
    disconnect: (dest?: Tone.InputNode) => synth.disconnect(dest),
    dispose: () => {
      dropWaiting();
      if (arpeggioEngine) {
        arpeggioEngine.dispose();
      }
      synth.dispose();
    },
    applyConfig: (newConfig: Record<string, unknown>) => {
      const csc = deepMerge(DEFAULT_CHIP_SYNTH, (newConfig || {}) as Partial<ChipSynthConfig>);
      const env = csc.envelope;
      synth.set({
        envelope: {
          attack: env.attack / 1000,
          decay: env.decay / 1000,
          sustain: env.sustain / 100,
          release: env.release / 1000,
        }
      });
      bitCrusher.param('bits').value = Number(csc.bitDepth);
      sampleHold.set(chipSampleRate(csc.sampleRate));
      vibratoSound = csc.vibrato;
      vibrato.set(chipVibrato(vibratoSound));
      bringInVibrato();
      applyArpeggio(csc.arpeggio);
    },
    volume: synth.volume,
    // Expose methods for real-time arpeggio updates
    updateArpeggio: (newConfig: typeof arpeggioConfig) => applyArpeggio(newConfig),
    getArpeggioEngine: () => arpeggioEngine,
    getCurrentArpeggioStep: () => arpeggioEngine?.getCurrentStep() ?? 0,
    isArpeggioPlaying: () => arpeggioEngine?.getIsPlaying() ?? false,
  };

  return registerVoiceSource(chipSynthWrapper as unknown as Tone.ToneAudioNode, synth);
}

/** The pulse of a width in percent. 50 is a plain square; the ends stay just short of silence. */
const pulseOscillator = (percent = 50) => (percent === 50
  ? { type: 'square' as const }
  : { type: 'pulse' as const, width: Math.max(-0.98, Math.min(0.98, percent / 50 - 1)) });

/**
 * One to three pulses. The first stays on the note, the second and third go `detune` cents above and below it. The start
 * phases lie 70 degrees apart, and the sum has the level of one pulse at any count.
 */
const pwmOscillators = (sound: Partial<PWMSynthConfig>): { oscillator: VoiceLayer['oscillator']; layers: VoiceLayer[] } => {
  const count = Math.max(1, Math.min(3, Math.round(sound.oscillators ?? DEFAULT_PWM_SYNTH.oscillators)));
  const detune = sound.detune ?? DEFAULT_PWM_SYNTH.detune;
  const pulse = { ...pulseOscillator(sound.pulseWidth), volume: -10 * Math.log10(count) };
  return {
    oscillator: pulse,
    layers: [detune, -detune].slice(0, count - 1).map((cents, i) => ({ cents, oscillator: { ...pulse, phase: 70 * (i + 1) } })),
  };
};

/** The filter envelope and key tracking of `sound`; a config without them plays the defaults, as its panel shows. */
const pwmFilterMotion = (sound: Partial<PWMSynthConfig>): FilterContour & { keyTracking: number } => ({
  filter: { envelopeAmount: sound.filter?.envelopeAmount ?? DEFAULT_PWM_SYNTH.filter.envelopeAmount },
  filterEnvelope: { ...DEFAULT_PWM_SYNTH.filterEnvelope, ...sound.filterEnvelope },
  keyTracking: sound.filter?.keyTracking ?? DEFAULT_PWM_SYNTH.filter.keyTracking,
});

export function createPWMSynth(config: InstrumentConfig): Tone.ToneAudioNode {
  const pwmConfig = config.pwmSynth || DEFAULT_PWM_SYNTH;
  let motion = pwmFilterMotion(pwmConfig);
  let liveFilter: EnvelopedFilter | null = null;
  let lastNote = 'C4';
  const heldNotes = new Set<string>();
  /** Full key tracking moves the cutoff as far as the key; C4 plays the cutoff knob. */
  const trackKey = (time: number): void => liveFilter?.shift((Tone.Frequency(lastNote).toMidi() - 60) * motion.keyTracking, time);
  const openFilter = (note: string, time: number): void => {
    lastNote = note;
    trackKey(time);
    liveFilter?.attack(time);
  };

  const synth = sleepingPoly(config, {
    ...pwmOscillators(pwmConfig),
    envelope: {
      attack: (pwmConfig.envelope?.attack || 10) / 1000,
      decay: (pwmConfig.envelope?.decay || 200) / 1000,
      sustain: (pwmConfig.envelope?.sustain ?? 70) / 100,
      release: (pwmConfig.envelope?.release || 300) / 1000,
    },
  }, () => {
    liveFilter = new EnvelopedFilter(filter.options).shape(motion).follow();
    return { filter: liveFilter, chorus: runningChorus(chorus.options) };
  });

  // Add filter
  const filter = synth.holdFilter('filter', {
    type: pwmConfig.filter.type,
    frequency: pwmConfig.filter.cutoff,
    Q: pwmConfig.filter.resonance / 10,
    rolloff: -24,
  });

  // Add chorus to simulate PWM modulation effect (richer than vibrato)
  const chorus = synth.holdNode('chorus', {
    frequency: pwmConfig.pwmRate,
    delayTime: 2,
    depth: pwmConfig.pwmDepth / 100,
    wet: 0.6,
  });

  return registerVoiceSource({
    triggerAttackRelease: (note: string, duration: number, time?: number, velocity?: number) => {
      const t = time ?? synth.now();
      try { synth.triggerRelease(note, t); } catch { /* ignore */ }
      synth.triggerAttackRelease(note, duration, t, velocity);
      openFilter(note, t);
      if (heldNotes.size === 0) liveFilter?.release(t + Tone.Time(duration).toSeconds());
    },
    triggerAttack: (note: string, time?: number, velocity?: number) => {
      const t = time ?? synth.now();
      try { synth.triggerRelease(note, t); } catch { /* ignore */ }
      synth.triggerAttack(note, t, velocity);
      heldNotes.add(note);
      openFilter(note, t);
    },
    triggerRelease: (note: string, time?: number) => {
      const t = time ?? synth.now();
      synth.triggerRelease(note, t);
      if (heldNotes.delete(note) && heldNotes.size === 0 && synth.awakeVoice) liveFilter?.release(t);
    },
    releaseAll: () => {
      synth.releaseAll?.();
      heldNotes.clear();
      if (synth.awakeVoice) liveFilter?.release(synth.now());
    },
    connect: (dest: Tone.InputNode) => synth.connect(dest),
    disconnect: (dest?: Tone.InputNode) => synth.disconnect(dest),
    dispose: () => synth.dispose(),
    applyConfig: (newConfig: Record<string, unknown>) => {
      const pc = newConfig || DEFAULT_PWM_SYNTH;
      const env = pc.envelope as Record<string, number>;
      const flt = pc.filter as Record<string, number & string>;
      synth.set({
        ...pwmOscillators(pc as Partial<PWMSynthConfig>),
        envelope: {
          attack: env.attack / 1000,
          decay: env.decay / 1000,
          sustain: env.sustain / 100,
          release: env.release / 1000,
        }
      });
      filter.set({
        type: flt.type,
        frequency: flt.cutoff,
        Q: flt.resonance / 10,
      });
      motion = pwmFilterMotion(pc as Partial<PWMSynthConfig>);
      if (synth.awakeVoice) {
        liveFilter?.shape(motion);
        trackKey(synth.context.currentTime);
      }
      chorus.set({
        frequency: pc.pwmRate as number,
        depth: (pc.pwmDepth as number) / 100,
      });
    },
    volume: synth.volume,
  } as unknown as Tone.ToneAudioNode, synth, { filter, lfo: { rateHz: () => Number(chorus.options.frequency), get startTime() { return synth.awakeSince; } } });
}

/**
 * The four sections, each a sawtooth at its own level: violin, viola and cello at the played pitch, slightly detuned
 * and each duller than the one before, the bass an octave below. So a typed note keeps its pitch in every mix. The
 * default mix has the level of the violin alone.
 */
const stringSections = (given?: Partial<StringMachineConfig['sections']>): { oscillator: VoiceLayer['oscillator']; layers: VoiceLayer[] } => {
  const { violin, viola, cello, bass } = { ...DEFAULT_STRING_MACHINE.sections, ...given };
  const section = (type: string, level: number) => ({ type, volume: Tone.gainToDb(level / 100) });
  return {
    oscillator: section('sawtooth', violin),
    layers: [
      { cents: 6, oscillator: section('sawtooth16', viola) },
      { cents: -6, oscillator: section('sawtooth8', cello) },
      { cents: -1200, oscillator: section('sawtooth', bass) },
    ],
  };
};

/**
 * StringMachine - Vintage ensemble strings (Solina-style)
 */
export function createStringMachine(config: InstrumentConfig): Tone.ToneAudioNode {
  const strConfig = config.stringMachine || DEFAULT_STRING_MACHINE;

  // Create polyphonic sawtooth synth
  const synth = sleepingPoly(config, {
    ...stringSections(strConfig.sections),
    envelope: {
      attack: (strConfig.attack || 100) / 1000,
      decay: 0.2,
      sustain: 0.9,
      release: (strConfig.release || 500) / 1000,
    },
  }, () => ({ filter: new Tone.Filter(filter.options), chorus: runningChorus(chorus.options) }));

  // Rich chorus effect for ensemble character
  const chorus = synth.holdNode('chorus', {
    frequency: strConfig.ensemble.rate,
    delayTime: 3.5,
    depth: strConfig.ensemble.depth / 100,
    wet: 0.8,
  });

  // Low-pass filter for warmth
  const filter = synth.holdFilter('filter', {
    type: 'lowpass',
    frequency: 2000 + (strConfig.brightness * 80),
    Q: 0.5,
    rolloff: -12,
  });

  return registerVoiceSource({
    triggerAttackRelease: (note: string, duration: number, time?: number, velocity?: number) => {
      try { synth.triggerRelease(note, time); } catch { /* ignore */ }
      synth.triggerAttackRelease(note, duration, time, velocity);
    },
    triggerAttack: (note: string, time?: number, velocity?: number) => {
      try { synth.triggerRelease(note, time); } catch { /* ignore */ }
      synth.triggerAttack(note, time, velocity);
    },
    triggerRelease: (note: string, time?: number) => {
      synth.triggerRelease(note, time);
    },
    releaseAll: () => synth.releaseAll?.(),
    connect: (dest: Tone.InputNode) => synth.connect(dest),
    disconnect: (dest?: Tone.InputNode) => synth.disconnect(dest),
    dispose: () => synth.dispose(),
    applyConfig: (newConfig: Record<string, unknown>) => {
      const sc = newConfig || DEFAULT_STRING_MACHINE;
      const ens = sc.ensemble as Record<string, number>;
      synth.set({
        ...stringSections(sc.sections as Partial<StringMachineConfig['sections']> | undefined),
        envelope: {
          attack: (sc.attack as number) / 1000,
          release: (sc.release as number) / 1000,
        }
      });
      chorus.set({
        frequency: ens.rate,
        depth: ens.depth / 100,
      });
      filter.frequency.rampTo(2000 + ((sc.brightness as number) * 80), 0.1);
    },
    volume: synth.volume,
  } as unknown as Tone.ToneAudioNode, synth, { filter, lfo: { rateHz: () => Number(chorus.options.frequency), get startTime() { return synth.awakeSince; } } });
}

/**
 * FormantSynth - Vowel synthesis using parallel bandpass filters
 */

export function applyPitchEnvelope(
  synth: Tone.PolySynth | { set: (options: { detune: number }) => void },
  pitchEnv: PitchEnvelopeConfig,
  time: number,
  duration: number
): void {
  const startCents = pitchEnv.amount * 100; // Convert semitones to cents
  const sustainCents = (pitchEnv.sustain / 100) * startCents;
  const attackTime = pitchEnv.attack / 1000;
  const releaseTime = pitchEnv.release / 1000;

  // Cast to access detune param
  const s = synth as { set?: (options: { detune: number }) => void };
  if (!s.set) return;

  // Start at initial offset
  s.set({ detune: startCents });

  // Attack phase: stay at start pitch (or ramp if attack > 0)
  if (attackTime > 0) {
    // For pitch envelope, attack means staying at the offset
    // The actual envelope starts after attack
  }

  // Decay to sustain level
  const decayStart = time + attackTime;
  setTimeout(() => {
    if (s.set) s.set({ detune: sustainCents });
  }, (decayStart - Tone.now()) * 1000);

  // Release back to 0 after note duration
  const releaseStart = time + duration;
  setTimeout(() => {
    if (s.set) s.set({ detune: 0 });
  }, (releaseStart - Tone.now()) * 1000 + releaseTime * 1000);
}

/**
 * Trigger pitch envelope attack phase
 * Sets initial pitch offset and schedules decay to sustain
 */
export function triggerPitchEnvelopeAttack(
  synth: Tone.PolySynth | { set: (options: { detune: number }) => void },
  pitchEnv: PitchEnvelopeConfig,
  time: number
): void {
  const startCents = pitchEnv.amount * 100; // Convert semitones to cents
  const sustainCents = (pitchEnv.sustain / 100) * startCents;
  const attackTime = pitchEnv.attack / 1000;
  const decayTime = pitchEnv.decay / 1000;

  const s = synth as { set?: (options: { detune: number }) => void };
  if (!s.set) return;

  // Start at initial pitch offset
  s.set({ detune: startCents });

  // Schedule decay to sustain level relative to the scheduled time
  const delayMs = Math.max(0, (time - Tone.now() + attackTime + decayTime) * 1000);
  setTimeout(() => {
    if (s.set) s.set({ detune: sustainCents });
  }, delayMs);
}

export function triggerPitchEnvelopeRelease(
  synth: Tone.PolySynth | { set: (options: { detune: number }) => void },
  pitchEnv: PitchEnvelopeConfig,
  time: number
): void {
  const releaseTime = pitchEnv.release / 1000;
  const s = synth as { set?: (options: { detune: number }) => void };
  if (!s.set) return;

  // Ramp back to 0 over release time, scheduled relative to the note release time
  const delayMs = Math.max(0, (time - Tone.now() + releaseTime) * 1000);
  setTimeout(() => {
    if (s.set) s.set({ detune: 0 });
  }, delayMs);
}

