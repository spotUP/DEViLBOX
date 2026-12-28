/**
 * Miscellaneous synth registrations (lazy-loaded)
 *
 * Covers: DubSiren, SpaceLaser, V2/V2Speech, Sam, Synare,
 * CZ101, CEM3394, SCSP, VFX, D50, MAMEDOC, MAMERSA, MAMESWP30,
 * SuperSaw, PolySynth, Organ, DrumMachine, ChipSynth, PWMSynth,
 * StringMachine, FormantSynth, WobbleBass, DrumKit, ChiptuneModule, Wavetable
 */

import * as Tone from 'tone';
import { SynthRegistry } from '../SynthRegistry';
import type { SynthDescriptor } from '../SynthDescriptor';
import type { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { DubSirenSynth } from '../../dub/DubSirenSynth';
import { SpaceLaserSynth } from '../../SpaceLaserSynth';
import { V2Synth } from '../../v2/V2Synth';
import { createV2SpeechSynth } from '../../v2/V2RonanSynth';
import { SAMSynth } from '../../sam/SAMSynth';
import { NarratorSynth } from '../../narrator/NarratorSynth';
import { DECtalkSynth } from '../../dectalk/DECtalkSynth';
import { SynareSynth } from '../../SynareSynth';
import { CZ101Synth } from '../../cz101/CZ101Synth';
import { applyChipParameters } from './mame';
import { CEM3394Synth } from '../../cem3394/CEM3394Synth';
import { SCSPSynth } from '../../scsp/SCSPSynth';
import { VFXSynth } from '../../vfx/VFXSynth';
import { D50Synth } from '../../d50/D50Synth';
import { RdPianoSynth } from '../../rdpiano/RdPianoSynth';
import { MU2000Synth } from '../../mu2000/MU2000Synth';
import { ES5503Synth } from '../../es5503/ES5503Synth';
import { DrumKitSynth } from '../../DrumKitSynth';
import { createWavetable } from '../../factories/CommunitySynthFactory';
import {
  OscBassSynth, CrushBassSynth, SonarPingSynth, RadioRiserSynth, SubSwellSynth,
} from '../../dub/DubDerivedSynths';
import {
  DEFAULT_DUB_SIREN, DEFAULT_SPACE_LASER, DEFAULT_SAM, DEFAULT_NARRATOR, DEFAULT_DECTALK, DEFAULT_SYNARE,
  DEFAULT_DRUMKIT,
  DEFAULT_OSC_BASS, DEFAULT_CRUSH_BASS, DEFAULT_SONAR_PING, DEFAULT_RADIO_RISER, DEFAULT_SUB_SWELL,
} from '@/types/instrument';

// ── Speech / Special WASM synths ─────────────────────────────────────────────

const speechAndSpecialDescs: SynthDescriptor[] = [
  {
    id: 'DubSiren',
    name: 'Dub Siren',
    category: 'native',
    loadMode: 'lazy',
    volumeOffsetDb: 13,
    create: (config) => {
      const synth = new DubSirenSynth(config.dubSiren || DEFAULT_DUB_SIREN);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, _note, time) => {
      (synth as any).triggerRelease(time);
      return true;
    },
  },
  {
    id: 'SpaceLaser',
    name: 'Space Laser',
    category: 'native',
    loadMode: 'lazy',
    volumeOffsetDb: 24,
    create: (config) => {
      const synth = new SpaceLaserSynth(config.spaceLaser || DEFAULT_SPACE_LASER);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, _note, time) => {
      (synth as any).triggerRelease(time);
      return true;
    },
  },
  {
    id: 'V2',
    name: 'Farbrausch V2',
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    volumeOffsetDb: 0,
    create: (config) => {
      const synth = new V2Synth(config.v2 || undefined);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, note, time) => {
      (synth as any).triggerRelease(note ?? time, time);
      return true;
    },
  },
  {
    id: 'V2Speech',
    name: 'V2 Speech',
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    // The speech synths share one level, -20 LUFS for a new instrument: speechVoicesShareALevel.test.ts. This is Ronan's step; the
    // SAM voice of older songs takes 7 dB off in V2SpeechSynth.
    volumeOffsetDb: 15,
    create: (config) => {
      const synth = createV2SpeechSynth(config.v2Speech || undefined);
      return synth as unknown as Tone.ToneAudioNode;
    },
  },
  {
    id: 'Sam',
    name: 'SAM Speech',
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    volumeOffsetDb: 8, // the shared speech level, see V2Speech
    create: (config) => {
      const synth = new SAMSynth(config.sam || DEFAULT_SAM);
      return synth as unknown as Tone.ToneAudioNode;
    },
  },
  {
    id: 'Narrator',
    name: 'Amiga Narrator',
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    // The shared speech level, see V2Speech. The 8-bit render peaks at -1.4..-2.3 dBFS: +16 drove it to +2.6 dBFS.
    volumeOffsetDb: 6,
    create: (config) => new NarratorSynth({ ...DEFAULT_NARRATOR, ...config.narrator }) as unknown as Tone.ToneAudioNode,
    onTriggerRelease: () => true, // one-shot: plays to completion
  },
  {
    id: 'DECtalk',
    name: 'DECtalk Speech',
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    volumeOffsetDb: 9, // the shared speech level, see V2Speech
    create: (config) => {
      const synth = new DECtalkSynth(config.dectalk || DEFAULT_DECTALK);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, _note, time) => {
      (synth as any).triggerRelease(time);
      return true;
    },
  },
  {
    id: 'Synare',
    name: 'Synare 3',
    category: 'native',
    loadMode: 'lazy',
    volumeOffsetDb: 7,
    create: (config) => {
      const synth = new SynareSynth(config.synare || DEFAULT_SYNARE);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, _note, time) => {
      (synth as any).triggerRelease(time);
      return true;
    },
  },
];

// ── JUCE WASM synths ─────────────────────────────────────────────────────────

const juceWasmDescs: SynthDescriptor[] = [
  {
    id: 'CZ101',
    name: 'Casio CZ-101',
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    volumeOffsetDb: 0,
    create: (config) => {
      const synth = new CZ101Synth();
      void synth.init();
      // The chosen preset and knob values, as the editor shows them
      applyChipParameters(synth, config);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, note, time) => {
      // Polyphonic: release the voice that plays this note (the time alone cannot name one)
      (synth as unknown as CZ101Synth).triggerRelease(note, time);
      return true;
    },
  },
  {
    id: 'CEM3394',
    name: 'Curtis CEM3394',
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    volumeOffsetDb: 20.94, // 19 dB calibrated at full chip level, plus the 1.94 dB the default Volume knob (0.8) takes off
    create: (config) => {
      const synth = new CEM3394Synth();
      applyChipParameters(synth, config);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, note, time) => {
      (synth as unknown as MAMEBaseSynth).releaseNote(note, time);
      return true;
    },
  },
  {
    id: 'SCSP',
    name: 'Sega Saturn SCSP',
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    volumeOffsetDb: 15,
    create: (config) => {
      const synth = new SCSPSynth();
      applyChipParameters(synth, config);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, note, time) => {
      (synth as unknown as MAMEBaseSynth).releaseNote(note, time);
      return true;
    },
  },
];

// ── MAME-based complex synths ────────────────────────────────────────────────

const mameComplexDescs: SynthDescriptor[] = [
  {
    id: 'MAMEVFX',
    name: 'Ensoniq VFX',
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    volumeOffsetDb: 0,
    create: (config) => {
      const synth = new VFXSynth();
      void synth.init();
      if (config.parameters) synth.applyParameters(config.parameters);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, note, time) => { (synth as any).triggerRelease(note, time); return true; },
  },
  {
    id: 'VFX',
    name: 'Ensoniq VFX',
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    volumeOffsetDb: 0,
    create: (config) => {
      const synth = new VFXSynth();
      void synth.init();
      if (config.parameters) synth.applyParameters(config.parameters);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, note, time) => { (synth as any).triggerRelease(note, time); return true; },
  },
  {
    id: 'D50',
    name: 'Roland D-50',
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    // Measured 2026-12-25 (D50.wasm in node, 48 kHz, the starting patch, one key held 2 s): RMS -32.7 to -38.7 dBFS,
    // peak -21; four keys peak at -12.9. +16 brings one key near the -16.5 of the other synths.
    volumeOffsetDb: 16,
    create: (config) => {
      const synth = new D50Synth();
      synth.applyParameters(config.parameters);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, note, time) => { (synth as any).triggerRelease(note, time); return true; },
  },
  {
    id: 'MAMEDOC',
    name: 'Ensoniq ESQ-1 (DOC)',
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    volumeOffsetDb: 11.93,  // as loud as MAMEES5503 at its default knob: this one leaves the chip at full level
    create: (config) => {
      // Route to ES5503Synth: same ES5503 DOC chip via dedicated worklet (ES5503.wasm),
      // which works reliably. MAMESynth({type:'doc'}) via MAMEChips.wasm had no audio.
      const synth = new ES5503Synth();
      synth.output.gain.value = Math.pow(10, ((config.volume ?? -12) + 11.93) / 20);
      // Only what the song stored: the defaults of the ES5503 panel would lower the level of the presets
      for (const [key, value] of Object.entries(config.parameters ?? {})) if (typeof value === 'number') synth.setParam(key, value);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, note, time) => { (synth as unknown as MAMEBaseSynth).releaseNote(note, time); return true; },
  },
  {
    id: 'MAMERSA',
    name: 'Roland SA Digital Piano',
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    volumeOffsetDb: 1.94, // makes up for the default Volume knob (0.8), which used to reach nothing
    create: (config) => {
      const synth = new RdPianoSynth(config.rdpiano || {});
      applyChipParameters(synth, config);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, note, time) => { (synth as any).triggerRelease(note, time); return true; },
  },
  {
    id: 'MAMESWP30',
    name: 'Yamaha MU-2000',
    category: 'wasm',
    loadMode: 'lazy',
    sharedInstance: true,
    useSynthBus: true,
    volumeOffsetDb: 1.94, // makes up for the default Volume knob (0.8), which used to reach nothing
    create: (config) => {
      const synth = new MU2000Synth();
      void synth.init();
      applyChipParameters(synth, config);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, note, time) => { (synth as any).triggerRelease(note, time); return true; },
  },
];

// ── Multi-sample / special ───────────────────────────────────────────────────

const specialDescs: SynthDescriptor[] = [
  {
    id: 'DrumKit',
    name: 'Drum Kit',
    category: 'native',
    loadMode: 'lazy',
    volumeOffsetDb: 0,
    controlsComponent: 'DrumKitControls',
    create: (config) => {
      const kitConfig = config.drumKit || DEFAULT_DRUMKIT;
      const synth = new DrumKitSynth(kitConfig);
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, _note, time) => {
      (synth as any).triggerRelease(time);
      return true;
    },
  },
  {
    id: 'Wavetable',
    name: 'Wavetable',
    category: 'native',
    loadMode: 'lazy',
    volumeOffsetDb: 0,
    // createWavetable deep-merges config.wavetable over DEFAULT_WAVETABLE; the
    // whole InstrumentConfig has no unison/filter blocks and crashed the voices.
    create: (config) => createWavetable(config),
  },
  {
    id: 'ChiptuneModule',
    name: 'Chiptune Module',
    category: 'native',
    loadMode: 'lazy',
    volumeOffsetDb: -6,
    create: (config) => {
      // Fallback to basic synth — full implementation requires libopenmpt WASM
      const synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: (config.oscillator?.type || 'sawtooth') as Tone.ToneOscillatorType } as Partial<Tone.OmniOscillatorOptions>,
      });
      return synth;
    },
  },
];

// ── Dub-derived standalone synths ────────────────────────────────────────────
// Extracted from DubBus.startXxx(...) so these voices are pickable as
// normal instruments on any channel, routed through that channel's
// insert-effect chain. Same DSP as the dub-bus versions, different output.

const dubDerivedDescs: SynthDescriptor[] = [
  {
    id: 'OscBass',
    name: 'Osc Bass',
    category: 'native',
    loadMode: 'lazy',
    volumeOffsetDb: 6,
    create: (config) => {
      const synth = new OscBassSynth({ ...DEFAULT_OSC_BASS, ...config.oscBass });
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, _note, time) => {
      (synth as any).triggerRelease(_note, time);
      return true;
    },
  },
  {
    id: 'CrushBass',
    name: 'Crush Bass',
    category: 'native',
    loadMode: 'lazy',
    volumeOffsetDb: 6,
    create: (config) => {
      const synth = new CrushBassSynth({ ...DEFAULT_CRUSH_BASS, ...config.crushBass });
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: (synth, _note, time) => {
      (synth as any).triggerRelease(_note, time);
      return true;
    },
  },
  {
    id: 'SonarPing',
    name: 'Sonar Ping',
    category: 'native',
    loadMode: 'lazy',
    volumeOffsetDb: 4,
    create: (config) => {
      const synth = new SonarPingSynth({ ...DEFAULT_SONAR_PING, ...config.sonarPing });
      return synth as unknown as Tone.ToneAudioNode;
    },
    // Trigger-only voice: no meaningful release, but we still answer
    // true so the note-off path doesn't fall through to a default.
    onTriggerRelease: () => true,
  },
  {
    id: 'RadioRiser',
    name: 'Radio Riser',
    category: 'native',
    loadMode: 'lazy',
    volumeOffsetDb: 6,
    create: (config) => {
      const synth = new RadioRiserSynth({ ...DEFAULT_RADIO_RISER, ...config.radioRiser });
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: () => true,
  },
  {
    id: 'SubSwell',
    name: 'Sub Swell',
    category: 'native',
    loadMode: 'lazy',
    volumeOffsetDb: 6,
    create: (config) => {
      const synth = new SubSwellSynth({ ...DEFAULT_SUB_SWELL, ...config.subSwell });
      return synth as unknown as Tone.ToneAudioNode;
    },
    onTriggerRelease: () => true,
  },
];

// ── Register all ─────────────────────────────────────────────────────────────

SynthRegistry.register(speechAndSpecialDescs);
SynthRegistry.register(juceWasmDescs);
SynthRegistry.register(mameComplexDescs);
SynthRegistry.register(specialDescs);
SynthRegistry.register(dubDerivedDescs);
