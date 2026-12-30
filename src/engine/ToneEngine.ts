/**
 * ToneEngine - Tone.js Audio Engine Wrapper
 * Manages Tone.js lifecycle, instruments, master effects, and audio context
 */

import { isTd3Voice } from './td3Step';
import { instrumentIdFromKey } from './instrumentKey';
import { endWorklet } from '@engine/audio/endWorklet';
import { applyMainOutputDevice, followMainOutput, startMainOutput } from './audio/mainOutputDevice';
import { AnalyserHolds } from '@/lib/audio/analyserHolds';
import { WholeSongKeyboardSynth, aimWholeSongKeyboard, hasWholeSongKeyboard } from './wholeSongKeyboard/WholeSongKeyboardSynth';
import { isWholeSongSynth } from './wholeSongSynths';
import { keyOnWholeSongPlayer } from './wholeSongKeyboard';
import { isMappedSampleKey, keyVoiceConfig, mappedSampleConfig, sharedKeyChannel } from './keyVoiceConfig';
import { installWorkletProfiler, installNodeCensus } from './audio/workletProfiler';
import { installIdleGate } from './audio/idleGate';
import { watchSignal, isSounding, subscribeSounding } from './audio/signalPresence';
import { installMasterIdleUnplug, masterActionIsIntent, wakeMasterForAction, wakeOnActions } from './audio/masterIdle';
import { EngineGainDuck } from './engineGainDuck';
import * as Tone from 'tone';
import type { InstrumentConfig, EffectConfig } from '@typedefs/instrument';
import { DEFAULT_SAMPLE_BASE_NOTE } from '@typedefs/instrument';
import { centsRatio, detunedNote } from '../utils/audio/cyclePitch';
import type { DevilboxSynth } from '@typedefs/synth';
import { isDevilboxSynth } from '@typedefs/synth';
import { DB303Synth, DB303Synth as JC303Synth } from './db303';
// MAMESynth imported via MAMEBaseSynth
import { MAMEBaseSynth } from './mame/MAMEBaseSynth';
import type { MAMEMacroConfig } from './mame/MAMEBaseSynth';
import { InstrumentFactory } from './InstrumentFactory';
import { keyboardPeriod, keyboardVelocity } from './keyboardPeriod';
import { sliceSeconds, reversedSliceFrames, type SliceSeconds } from './sliceRange';
import { periodToNoteIndex, getPeriodExtended, _registerToneEngineRef } from './effects/PeriodTables';
import { AmigaFilter } from './effects/AmigaFilter';
import { shimAudioListenerParams } from './tone/firefoxAudioListenerShim';
import { installNativeContextWorklets } from './tone/nativeContextWorklets';
import { installReleaseConstantOnDispose } from './tone/releaseConstantOnDispose';
import { getChannelFilterManager } from './ChannelFilterManager';
import { releaseKeyNote } from './tone/keyNotes';
import { applyLoopToPlayer, playsPingPong, sampleFades, sampleLoops, sampleVoiceLoading, setSampleNote, startKeySample, keySampleRingsOut, startPlayerNote, stopPlayerKeepLoop } from './tone/samplePlayerLoop';
import { registerChannelMeterSink } from './tone/channelMeterFeed';
import { chipChannelFor, LIVE_VOICE_BASE_CHANNEL } from './furnace-dispatch/chipChannel';
import { soundingToneVoices, trackToneVoices, untrackToneVoices, voiceSourceOf } from './tone/toneVoiceProbe';
import { cutToneNote, releaseToneNote } from './tone/toneNoteCut';
import { createToneSynthNode, toneVoiceTypeOf } from './tone/toneSynthKnobs';
import { createSuperSawMono } from './factories/ToneJSSynthFactory';
import { SleepingSynth } from './tone/sleepingSynth';
import { TrackerEnvelope } from './TrackerEnvelope';
import { InstrumentAnalyser } from './InstrumentAnalyser';
import { songInstrumentWaveform } from './songInstrumentWaveform';
import { claimEngineOutput } from './wasm/engineKeyHold';
import { releaseAfterAttack } from './wasm/afterVoiceSetup';
import { FurnaceChipEngine } from './chips/FurnaceChipEngine';
import { FurnaceDispatchSynth } from './furnace-dispatch/FurnaceDispatchSynth';
import { FurnaceDispatchEngine } from './furnace-dispatch/FurnaceDispatchEngine';
import { FurnaceSynth } from './FurnaceSynth';
import { OPL3Synth } from './opl3/OPL3Synth';
import { D50Synth } from './d50/D50Synth';
import { normalizeUrl } from '@utils/urlUtils';
import { getNativeAudioNode, setDevilboxAudioContext, noteToMidi } from '@utils/audio-context';
import { recordNoteTrigger } from './debug/noteTriggerLog';
import { FluidSynthHost } from './fluidsynth/FluidSynthHost';
import { globalSingleton, clearGlobalSingleton } from '@utils/globalSingleton';
import { SAFETY_LIMITER, makeupCancelGain, createToneSafetyLimiter } from './dj/djLimiter';
import { VinylNoiseEffect } from './effects/VinylNoiseEffect';
import { TumultEffect } from './effects/TumultEffect';
import { kontaktBridge } from './kontakt/KontaktBridge';

/** Returns true for synthTypes that route MIDI through the AU bridge (Kontakt, generic AU plugins). */
function isAUBridgeSynthType(synthType: string | undefined): boolean {
  return synthType === 'Kontakt' || synthType === 'AUPlugin';
}

import { reportSynthError } from '../stores/useSynthErrorStore';
import { SYNTH_REGISTRY } from './vstbridge/synth-registry';
import { isPerChannelNativeSynthType, perChannelInstanceChannels } from './perChannelNativeSynths';
import {
  type ChannelSynthLane,
  type ChannelSynthLaneContext,
  getChannelSynthLane,
  applyChannelSynthLaneGains,
  setChannelSynthLanePitchRate,
  applyPitchShift,
  setChannelSynthLaneLevel,
  resetChannelSynthLaneLevels,
  disposeChannelSynthLanes,
} from './tone/ChannelSynthLanes';
import { DeckKeyLock } from './dj/DeckKeyLock';
import { WAMSynth } from './wam/WAMSynth';
import { CHIP_SYNTH_DEFS } from '../constants/chipParameters';
import { showRomDialogForInstrument } from '../stores/useRomDialogStore';
import { BlepManager } from './blep/BlepManager';
import { preloadTR909Resources } from './tr909/TR909Synth';
import { SynthRegistry } from './registry/SynthRegistry';
import { addWorkletModule } from './audio/loadOnce';
import { awaitSynthStarts, hasFailedToStart, isLateSynth, isStartingSynth, isSynthTypeMissing, joinWhenReady, synthTypeToken, synthStartLimitMs, type SynthStart } from './tone/lateSynths';
import { VoiceAllocator } from './audio/VoiceAllocator';
import { getSendBusManager } from './SendBusManager';
import { MixerGroupBuses } from './MixerGroupBuses';
import { setSongSeparation } from './songSeparation';
import { AlignDelay } from './tone/AlignDelay';
import { computeAlignment, anythingSoloed, MAX_ALIGN_DELAY_SEC, type AlignableMixer, type MixerGroupState } from '@/lib/mixer/mixerRouting';
import { getNormalizedVolume } from './factories/volumeNormalization';
import { setInstrumentVolumeOn, restoreInstrumentOutputGain, restoreToneVolume, fadeOutThenRestoreInstrumentOutput } from './instrumentOutputLevel';

// Extracted modules
import { applyEffectParametersDiff as _applyEffectParamsDiff } from './tone/EffectParameterEngine';
import { followTempo } from './tone/liveEffectParameters';
import { songBeatBpm } from './songClock';
import { applyFurnaceSynthEffect as _applyFurnaceSynthEffect } from './tone/FurnaceEffects';
import { MetronomeManager } from './tone/Metronome';
import { AutoGainController } from './tone/AutoGainController';
import {
  type SynthUpdateContext,
  updateWAMParameters as _updateWAMParameters,
  updateTB303Parameters as _updateTB303Parameters,
  updateFurnaceInstrument as _updateFurnaceInstrument,
  updateHarmonicSynthParameters as _updateHarmonicSynthParameters,
  updateUpRoughSoftsynthParameters as _updateUpRoughSoftsynthParameters,
  getMAMESynthHandle as _getMAMESynthHandle,
  getMAMEChipSynth as _getMAMEChipSynth,
  setMAMEChipMacro as _setMAMEChipMacro,
  updateMAMEParameters as _updateMAMEParameters,
  updateMAMEChipParam as _updateMAMEChipParam,
  loadMAMEChipPreset as _loadMAMEChipPreset,
  updateMAMEChipTextParam as _updateMAMEChipTextParam,
  speakMAMEChipText as _speakMAMEChipText,
  loadSynthROM as _loadSynthROM,
  updateDubSirenParameters as _updateDubSirenParameters,
  updateSpaceLaserParameters as _updateSpaceLaserParameters,
  updateV2Parameters as _updateV2Parameters,
  updateSynareParameters as _updateSynareParameters,
  updateFurnaceParameters as _updateFurnaceParameters,
  updateComplexSynthParameters as _updateComplexSynthParameters,
  updateToneJsSynthInPlace as _updateToneJsSynthInPlace,
  updateBuzzmachineParameters as _updateBuzzmachineParameters,
  updateTB303Pedalboard as _updateTB303Pedalboard,
  getChipSynthArpeggioStep as _getChipSynthArpeggioStep,
  isChipSynthArpeggioPlaying as _isChipSynthArpeggioPlaying,
  updateSonicArrangerParameters as _updateSonicArrangerParameters,
  updateNativeSynthConfig as _updateNativeSynthConfig,
} from './tone/SynthParameterUpdates';
import {
  type ChannelRoutingContext,
  type ChannelOutput,
  ChannelMeterState,
  triggerChannelMeter as _triggerChannelMeter,
  clearChannelTriggerLevels as _clearChannelTriggerLevels,
  getChannelTriggerLevels as _getChannelTriggerLevels,
  getChannelTriggerGenerations as _getChannelTriggerGenerations,
  getChannelOutput as _getChannelOutput,
  getChannelLaneDestination,
  setChannelVoiceDelays,
  MAX_VOICE_DELAY_SEC,
  createVoice as _createVoice,
  stopVoice as _stopVoice,
  disposeVoiceNodes,
  takeOverVoiceSource,
  setChannelVolume as _setChannelVolume,
  channelVolumeDbToGain,
  setChannelFilterCutoff as _setChannelFilterCutoff,
  setChannelFilterResonance as _setChannelFilterResonance,
  setChannelPan as _setChannelPan,
  setChannelFunkRepeat as _setChannelFunkRepeat,
  handlePastNoteAction as _handlePastNoteAction,
  setChannelPitch as _setChannelPitch,
  setChannelFrequency as _setChannelFrequency,
  initChannelPitch as _initChannelPitch,
  clearChannelPitch as _clearChannelPitch,
  setChannelMute as _setChannelMute,
  setMixerChannelVolume as _setMixerChannelVolume,
  setMixerChannelPan as _setMixerChannelPan,
  updateMuteStates as _updateMuteStates,
  isChannelMuted as _isChannelMuted,
  disposeChannelOutputs as _disposeChannelOutputs,
  setChannelStripDestination as _setChannelStripDestination,
  setChannelStripDubTap as _setChannelStripDubTap,
  setChannelStripInsert as _setChannelStripInsert,
  type StripInsert,
  setChannelBaseDestination as _setChannelBaseDestination,
  setChannelAlignment as _setChannelAlignment,
  getChannelLevels as _getChannelLevels,
  getChannelWaveform as _getChannelWaveform,
  updateChannelEnvelopes as _updateChannelEnvelopes,
  setChannelKeyOff as _setChannelKeyOff,
  updateRealtimeChannelLevels as _updateRealtimeChannelLevels,
  getRealtimeChannelLevels as _getRealtimeChannelLevels,
} from './tone/ChannelRouting';
import {
  type MasterEffectsContext,
  rebuildMasterEffects as _rebuildMasterEffects,
  getMasterEffectNode as _getMasterEffectNode,
  getMasterEffectAnalysers as _getMasterEffectAnalysers,
  updateMasterEffectParams as _updateMasterEffectParams,
  rampMasterEffectParam as _rampMasterEffectParam,
  updateInstrumentEffectParams as _updateInstrumentEffectParams,
  registerSidechainResolver,
} from './tone/MasterEffectsChain';
import { getChannelRoutedEffectsManager } from './tone/ChannelRoutedEffects';
import { getChannelEffectsManager } from './ChannelEffectsManager';
import { getDrumPadEngine } from './drumpad/drumPadInstance';
import { getDJEngineIfActive } from './dj/DJPhase';
import { scheduleWasmEffectRebuild } from '@stores/storeAccess';
import { captureLiveAudio, mixAndNormalize, MONO_WASM_SYNTHS } from '@/lib/audio/LiveCapture';
import { notifyInstrumentAttack, notifyInstrumentBuilt, notifyInstrumentRelease } from './instrumentPlaybackTracker';
import {
  type InstrumentEffectsContext,
  buildInstrumentEffectChain as _buildInstrumentEffectChain,
  rebuildInstrumentEffects as _rebuildInstrumentEffects,
  restEffectChain as _restEffectChain,
  wakeEffectChain as _wakeEffectChain,
  setInstrumentOutputOverride as _setInstrumentOutputOverride,
  removeInstrumentOutputOverride as _removeInstrumentOutputOverride,
  throwInstrumentToEffect as _throwInstrumentToEffect,
  disposeInstrumentEffectChain as _disposeInstrumentEffectChain,
  clearConnectedNativeOutputs,
  attachVoiceSource,
  cloneChainInput as _cloneChainInput,
  getInstrumentEffectAnalysers, getInstrumentEffectNodes,
} from './tone/InstrumentEffectsChain';
import { modulationNoteOn } from './modulation/modulationState';
import { getLiveEffectNodes, getRoutedEffectAnalysers } from './tone/liveEffectNodes';
import { connectAudio } from './tone/connectAudio';
import { StereoSeparationNode } from './StereoSeparationNode';
import { xmNoteToNoteName } from './replayer/PeriodTables';
import { masterTuningRatio } from './masterTuning';

// Module-level frequency cache: avoids creating transient Tone.Frequency objects on every call.
// Always at A4 = 440 Hz: the master tuning is applied where the frequency reaches a synth.
// Note name strings (e.g. "C4", "D#3") are finite and reused, so this cache stays small.
const _freqCache = new Map<string, number>();
function cachedFrequency(note: string): number {
  let freq = _freqCache.get(note);
  if (freq === undefined) {
    freq = Tone.Frequency(note).toFrequency() / masterTuningRatio();
    _freqCache.set(note, freq);
  }
  return freq;
}

interface VoiceState {
  instrument: Tone.ToneAudioNode | DevilboxSynth;
  note: string;
  volumeEnv: TrackerEnvelope;
  panningEnv: TrackerEnvelope;
  pitchEnv: TrackerEnvelope;
  fadeout: number;
  fadeoutStep: number;
  isKeyOff: boolean;
  isFilterEnvelope: boolean;
  lastCutoff: number;
  lastResonance: number;
  chainInput?: Tone.ToneAudioNode;
  nodes: {
    gain: Tone.Gain;
    filter: BiquadFilterNode | AudioWorkletNode;
    panner: Tone.Panner;
    source?: Tone.ToneAudioNode;
  };
}

/**
 * Tone's PolySynth defers far-ahead attacks and releases through
 * context.setTimeout and does not cancel them on dispose. The deferred
 * callback then asserts "Synth was already disposed" inside Tone's
 * _timeoutLoop, which runs a callback BEFORE shifting it off the queue: the
 * same throwing event re-runs every tick (the console filled with 500 a
 * second on every song load) and every later timeout in the context starves.
 * Many PolySynths live inside wrappers (factories, community synths), so the
 * guard sits on the class: a disposed PolySynth schedules nothing
 * (2026-10-05 broken-formats sweep).
 */
{
  const proto = Tone.PolySynth.prototype as unknown as { _scheduleEvent: (...a: unknown[]) => void; disposed: boolean; __devilboxDisposeGuard?: boolean };
  if (!proto.__devilboxDisposeGuard) {
    const original = proto._scheduleEvent;
    proto._scheduleEvent = function (this: { disposed: boolean }, ...args: unknown[]) {
      if (this.disposed) return;
      original.apply(this, args);
    };
    proto.__devilboxDisposeGuard = true;
  }
}

/** Reversed copies of slices, per source buffer, keyed by range. The shared source buffer is never reversed itself. */
const _reversedSlices = new WeakMap<object, Map<string, AudioBuffer>>();

/** The seconds `range` of a whole-break buffer, backwards, as a buffer of their own; null when the source has no audio. */
function reversedSlice(source: { get?: () => AudioBuffer | undefined }, range: SliceSeconds): AudioBuffer | null {
  const audio = source.get?.();
  if (!audio) return null;
  let cache = _reversedSlices.get(source);
  if (!cache) { cache = new Map(); _reversedSlices.set(source, cache); }
  const key = `${range.start}:${range.end}`;
  let reversed = cache.get(key);
  if (!reversed) {
    const channels = Array.from({ length: audio.numberOfChannels }, (_, c) => reversedSliceFrames(audio.getChannelData(c), audio.sampleRate, range));
    reversed = Tone.getContext().rawContext.createBuffer(audio.numberOfChannels, channels[0].length, audio.sampleRate);
    channels.forEach((data, c) => reversed!.getChannelData(c).set(data));
    cache.set(key, reversed);
  }
  return reversed;
}

const TONE_ENGINE_SINGLETON = 'toneEngine';

/** Many synths take (time) in triggerRelease; those that can end one key alone have `releaseNote`. False: use triggerRelease. */
function releaseOneKey(instrument: unknown, note: string | undefined, time?: number, channel?: number): boolean {
  const synth = instrument as Pick<DevilboxSynth, 'releaseNote'>;
  if (note === undefined || typeof synth.releaseNote !== 'function') return false;
  synth.releaseNote(note, time, channel);
  return true;
}

/** Context timeouts run on Tone's ticker, up to one update interval (50 ms) late: queue a PolySynth pitch bend this far ahead. */
const POLY_BEND_LEAD_SECONDS = 0.06;

export class ToneEngine {
  private static instance: ToneEngine | null = null;
  private static itFilterWorkletLoaded: boolean = false; // Track if ITFilter worklet is loaded
  private static itFilterWorkletPromise: Promise<void> | null = null; // Promise for ITFilter loading

  // Master routing chain (AmigaFilter bypassed — players have their own):
  // - Tracker instruments → masterInput → masterEffectsInput → [master fx?] → blepInput → [BLEP?] → safetyLimiter → exportTap → masterChannel → destination
  // - DevilboxSynths → synthBus → synthBusPitchShift → masterEffectsInput → [master fx?] → blepInput → [BLEP?] → safetyLimiter → exportTap → masterChannel → destination
  public masterInput: Tone.Gain; // Where tracker instruments connect
  /**
   * Where whole-song native engines (libopenmpt, direct-routed WASM replayers)
   * connect. Runs through nativeVoiceDelay into masterInput so the native
   * stream waits out the synth-bus shifter's latency like the strips' samples
   * do (setChannelVoiceDelays); otherwise the hybrid synths it plays with
   * would land ~100 ms late while the pitch slider is off 0 with Key Lock off.
   */
  public nativeInput: Tone.Gain;
  private nativeVoiceDelay: Tone.Delay;
  public synthBus: Tone.Gain; // Bypass bus for DevilboxSynths
  private synthBusMeter: Tone.Meter; // Level meter on synthBus for WASM engine metering
  private masterMeter: Tone.Meter; // Level meter at masterEffectsInput merge point
  /**
   * DJ pitch slider for the synth bus: a time-preserving Signalsmith pitch
   * shifter (the DJ deck's Key Lock), a direct wire at pitch 0. Its latency
   * while active is mirrored into every channel strip's voice delay so sample
   * voices stay in time with the shifted synths (see applyPitchShiftLatency).
   */
  private synthBusPitchShift: DeckKeyLock;
  /** Per-channel lanes for standalone native synths (tone/ChannelSynthLanes.ts). */
  private channelSynthLanes: Map<number, ChannelSynthLane> = new Map();
  private _synthPitchRate = 1;
  public masterEffectsInput: Tone.Gain; // Merge point for master effects (both paths feed in here)
  /** The whole song behind its stereo separation. A channel or group the user has panned joins here, its separation applied in front of its pan (engine/songSeparation.ts). */
  public songMix: Tone.Gain;
  /** Where the strips of such channels go: masterInput's level, into songMix. */
  public pannedStripInput: Tone.Gain;
  public blepInput: Tone.Gain; // BLEP insertion point — isolates BLEP routing from effects chain rebuilds
  /** Stereo separation of everything that merges at masterEffectsInput (masterEffectsInput -> masterSeparation ->
   *  scratchLiveGate): native engines, tracker samples, channel strips and the synth bus all pass it, so the
   *  setting reaches every playback engine. Driven by the tracker replayer (setMasterStereoSeparation). */
  private masterSeparation: StereoSeparationNode;
  /** Live-song gate: masterEffectsInput -> scratchLiveGate -> masterChainInput. Closed while a tracker scratch holds the record. */
  private scratchLiveGate: Tone.Gain;
  /** Master FX chain input, after the scratch gate. Scratch playback and live mic/line input join here. */
  public masterChainInput: Tone.Gain;
  // Safety limiter — prevents channel summing from exceeding 0 dBFS at destination.
  // 16 channels at unity gain can peak at ±16.0 (~+24 dB), destroying WAV exports
  // and screen recordings. This near-brickwall compressor catches those peaks.
  public safetyLimiter: Tone.Compressor;
  private safetyLimiterMakeupCancel: Tone.Gain;
  // Post-limiter tap for WAV/MP3 export — captures the limited signal so exports
  // match what the user hears through speakers (post-limiter, pre-master-volume).
  public exportTap: Tone.Gain;
  /** The one node that feeds exportTap: the export puts the X/Y pad between the two. */
  public get exportTapFeed(): Tone.Gain { return this.safetyLimiterMakeupCancel; }
  public masterChannel: Tone.Channel; // Final output with volume/pan
  public analyser: Tone.Analyser;
  // FFT for frequency visualization
  public fft: Tone.FFT;
  private analysersConnected: boolean = false;
  /** Visualizers holding the master analysers (enableAnalysers / disableAnalysers). */
  private analyserHolds = new AnalyserHolds();

  // Auto-gain: proportional controller that balances sample bus vs synth bus levels
  private autoGainSampleCorr: number = 0; // dB correction applied on top of manual gain
  private autoGainSynthCorr: number = 0;
  private _manualSampleGainDb: number = 0; // tracks last setSampleBusGain arg
  private _manualSynthGainDb: number = 0;
  /** Pending restore of the tail-kill mute set by stop(); null when none. */
  private _stopTailMuteTimer: ReturnType<typeof setTimeout> | null = null;
  private _masterVolumeDb: number = 0;   // tracks intended master volume (avoids race in stop()); the master channel starts at it
  private _djModeActive = false;          // when true, masterChannel stays muted to prevent echo

  // Native AudioContext — owned by DEViLBOX, shared with Tone.js via Tone.setContext()
  // This allows WASM/WAM synths to use the real BaseAudioContext directly.
  private _nativeContext: AudioContext | null = null;
  /** Tone's wrapper of `_nativeContext`; restore with this, never re-wrap the raw context. */
  private _toneContext: Tone.BaseContext | null = null;

  // BLEP (Band-Limited Step) processor for reducing aliasing
  private blepManager: BlepManager = new BlepManager();

  // High-performance WASM instance for DSP and scheduling
  private wasmInstance: WebAssembly.Exports | null = null;

  // Global playback rate multiplier for pitch shifting (DJ slider, etc.)
  private globalPlaybackRate: number = masterTuningRatio();
  // Global detune in cents for pitch shifting synths (Wxx effect / DJ slider)
  private globalDetuneCents: number = 0;

  // Instruments keyed by numeric composite key (instrumentId<<16 | channelIndex) for per-channel independence
  public instruments: Map<number, Tone.ToneAudioNode | DevilboxSynth>;
  // Track synth types for proper release handling
  private instrumentSynthTypes: Map<number, string> = new Map();
  private kontaktChannelNotes: Map<number, Map<number, Set<number>>> = new Map();
  private bridgeSlots: Map<number, number> = new Map();
  // Cached reference to kontakt store for zero-latency MIDI — populated on first use
  private _kontaktStore: typeof import('@stores/useKontaktStore').useKontaktStore | null = null;
  // SunVox output connected to synthBus (reset on disposeAllInstruments to reconnect on next song)
  private _sunvoxOutputConnected = false;
  // Track loading promises for samplers/players (keyed by instrument key)
  private instrumentLoadingPromises: Map<number, Promise<void>> = new Map();
  // Track pending effect chain builds so preloadInstruments can await them
  private pendingEffectChains: Map<number, Promise<void>> = new Map();
  // Store decoded AudioBuffers for TrackerReplayer access (keyed by instrument ID)
  private decodedAudioBuffers: Map<number, AudioBuffer> = new Map();

  // Polyphonic voice allocation for live keyboard/MIDI playing
  // Maps note (e.g., "C4") to channel index used for that note
  private liveVoiceAllocation: Map<string, number> = new Map();
  // Voice allocator with priority-based stealing (replaces simple pool)
  private voiceAllocator: VoiceAllocator;
  private static readonly LIVE_VOICE_BASE_CHANNEL = LIVE_VOICE_BASE_CHANNEL; // Start at channel 100 to avoid tracker channels
  private static readonly MAX_LIVE_VOICES = 16;

  // Active voices per channel (for IT NNA support)
  private activeVoices: Map<number, VoiceState[]> = new Map();
  // Per-channel voice limit (0 = unlimited)
  private channelMaxVoices: Map<number, number> = new Map();

  // Master effects chain
  private masterEffectsNodes: Tone.ToneAudioNode[] = [];
  private masterEffectConfigs: Map<string, { node: Tone.ToneAudioNode; config: EffectConfig }> = new Map();
  private masterEffectsRebuildVersion = 0;
  // Pre/post AnalyserNode taps for each master effect (for visualizers)
  private masterEffectAnalysers: Map<string, { pre: AnalyserNode; post: AnalyserNode; read?: () => void; untap?: () => void }> = new Map();
  private _isPlaying = false;

  // Track native engine routing destinations (engine key → gain node + connected destinations)
  // Supports dynamic re-routing for DJ mode (deck-specific routing) vs tracker mode (synthBus)
  private nativeEngineRouting: Map<string, { gain: GainNode; destinations: Set<AudioNode> }> = new Map();

  // Per-channel audio routing (volume, pan, mute/solo, metering)
  private channelOutputs: Map<number, ChannelOutput> = new Map();

  // Channel mute/solo state for quick lookup during playback
  private channelMuteStates: Map<number, boolean> = new Map(); // true = should be muted

  // Per-channel pitch state for ProTracker effects (arpeggio, portamento, vibrato)
  // Tracks: active instrument key, base playback rate, current pitch offset
  private channelPitchState: Map<number, {
    instrumentKey: number;
    basePlaybackRate: number;  // For samplers/players
    baseFrequency: number;     // For synths (Hz)
    currentPitchMult: number;  // Current pitch multiplier (1.0 = no change)
  }> = new Map();

  // Track active looping players per channel (to stop when new note triggers)
  private channelActivePlayer: Map<number, Tone.Player> = new Map();

  // Active slice players for reference-based slicing (keyed by "instrumentId-note")
  private slicePlayersMap: Map<string, Tone.Player> = new Map();

  /** The key each channel plays on a shared synth that can set the level of one key. */
  private channelKeys?: Map<number, { synth: DevilboxSynth; key: number; time: number }>;

  // Per-channel last note state for slide/portamento effects (non-TB303 synths)
  // Tracks the last triggered note frequency so slides can glide to the new note
  private channelLastNote: Map<number, {
    frequency: number;    // Last note frequency in Hz
    time: number;         // When the note was triggered (for time-based decisions)
    instrumentId: number; // Which instrument played it
  }> = new Map();




  // Slide time constant (RC circuit time constant, similar to TB-303's ~60ms)
  private static readonly SLIDE_TIME_CONSTANT = 0.06; // 60ms slide time
  // Accent velocity boost factor
  private static readonly ACCENT_BOOST = 1.35; // 35% velocity increase for accents

  /** Enable note trigger debug logging. Toggle: (window as any).NOTE_DEBUG = true/false */
  public static get NOTE_DEBUG(): boolean { return (globalThis as any).__NOTE_DEBUG ?? false; }
  public static set NOTE_DEBUG(v: boolean) { (globalThis as any).__NOTE_DEBUG = v; }

  // ===== PERFORMANCE OPTIMIZATION: Pre-computed lookup tables =====

  // MIDI note frequency LUT (128 entries, A4=440Hz standard)
  public static readonly MIDI_FREQ_LUT: Float64Array = (() => {
    const lut = new Float64Array(128);
    for (let i = 0; i < 128; i++) {
      lut[i] = 440 * Math.pow(2, (i - 69) / 12);
    }
    return lut;
  })();

  // Filter cutoff frequency LUT (128 entries, exponential curve 100Hz to 10kHz)
  private static readonly FILTER_CUTOFF_LUT: Float64Array = (() => {
    const lut = new Float64Array(128);
    for (let i = 0; i < 128; i++) {
      // Exponential curve: 100 * 100^(i/127) gives range ~100Hz to ~10kHz
      lut[i] = 100 * Math.pow(100, i / 127);
    }
    return lut;
  })();

  // Pitch cents LUT for common pitch multipliers (avoid Math.log2 in hot path)
  public static readonly PITCH_CENTS_CACHE: Map<number, number> = new Map();

  // Metronome (delegated to MetronomeManager)
  private metronome: MetronomeManager | null = null;

  // Auto-gain controller (delegated to AutoGainController)
  private autoGain: AutoGainController | null = null;

  // Channel metering state (delegated to ChannelMeterState)
  private channelMeter: ChannelMeterState = new ChannelMeterState();

  // Amiga audio filter (E0x command) - 1:1 hardware emulation
  // E00 = filter ON (LED on), E01 = filter OFF (LED off/bypassed)
  private amigaFilter: AmigaFilter;
  /**
   * The Amiga output stage for engines that emulate Paula and do not filter
   * their own output — see `paulaOutput.ts`. A SECOND filter instance, not the
   * tracker path's: that one is driven by the E0x effect command, and these
   * formats never send it.
   */
  private paulaFilter: AmigaFilter | null = null;
  private amigaFilterEnabled: boolean = true; // Default: filter ON (like real Amiga)

  // Per-instrument effect chains (keyed by numeric composite key instrumentId<<16 | channelIndex)
  private instrumentEffectChains: Map<number, {
    effects: Tone.ToneAudioNode[];
    output: Tone.Gain;
    bridge?: Tone.Gain;
  }> = new Map();

  // Per-instrument effect nodes indexed by effectId for real-time parameter updates
  private instrumentEffectNodes: Map<string, { node: Tone.ToneAudioNode; config: EffectConfig }> = new Map();

  // Per-instrument analysers for visualization (keyed by instrumentId)
  // Lazy-created: only exists when visualization requests it
  private instrumentAnalysers: Map<number, InstrumentAnalyser> = new Map();

  // Output overrides for DJ mode: routes instrument effect chain output
  // to a deck's deckGain instead of masterInput/synthBus
  private instrumentOutputOverrides: Map<number, Tone.ToneAudioNode> = new Map();

  // Track pending releaseAll gain-restore timeouts per instrument key
  // Prevents race condition where double-releaseAll captures gain=0 and restores to 0
  private releaseRestoreTimeouts: Map<number, ReturnType<typeof setTimeout>> = new Map();
  /** dB level a pending release fade must return to; captured by the first release only, never mid-fade. */
  private releaseRestoreVolumeDb: Map<number, number> = new Map();
  /** Ends a pending release fade now: puts the instrument back at its level and drops the timer. */
  private releaseRestores: Map<number, () => void> = new Map();

  // Guard against concurrent preloadInstruments calls
  private preloadGeneration = 0;

  private constructor() {
    // === Phase 1: DEViLBOX owns the native AudioContext ===
    // Create the native AudioContext FIRST, before any Tone.js nodes.
    // This ensures all Tone.js nodes are created on the same context as native synths.
    // The context starts in 'suspended' state — init() resumes it after user interaction.
    //
    // NOTE: Do NOT hardcode sampleRate. iOS Safari natively uses 48000 Hz and
    // forcing 44100 can cause silent output or context creation failure.
    // Let the browser pick the optimal rate for the device hardware.
    this._nativeContext = new AudioContext({ latencyHint: 'interactive' });
    // Firefox lacks the AudioListener AudioParams Tone's Listener wraps —
    // without this shim Tone.setContext throws "param must be an AudioParam"
    // and the whole app crashes at boot on Firefox.
    shimAudioListenerParams(this._nativeContext);
    // Tone builds its worklet nodes (PluckSynth's comb filter, BitCrusher,
    // Freeverb, JCReverb) through standardized-audio-context, which rejects a
    // native context; without this they stay silent.
    installNativeContextWorklets();
    installReleaseConstantOnDispose();
    // Dev: census every node and edge (MCP get_audio_worklet_profile) before
    // Tone wires its destination, so the census sees that edge too.
    if ((import.meta as { env?: { DEV?: boolean } }).env?.DEV) installNodeCensus();
    // Tone's import-time default context would otherwise stay open (and get
    // resumed) beside ours. Safe to close only because no code reads the
    // import-time constants Tone.context / Tone.Draw / Tone.Destination /
    // Tone.Transport: always use Tone.getContext() / getDraw() / getDestination().
    const importCtx = Tone.getContext();
    Tone.setContext(this._nativeContext);
    if (importCtx.rawContext !== this._nativeContext && importCtx instanceof Tone.Context) {
      importCtx.dispose();
      void importCtx.close().catch(() => undefined);
    }
    // Keep the ONE Tone wrapper: every Tone.setContext(raw) builds a new wrapper
    // with its own Destination gain on the raw destination (a leaked feeder).
    this._toneContext = Tone.getContext();
    // Main Output picker: route the main mix to the chosen device (system default when none), and follow its faults.
    followMainOutput(this._nativeContext);
    // Register globally so WAM/WASM synths can access it without importing ToneEngine
    setDevilboxAudioContext(this._nativeContext);
    // Effect worklets stop computing silence once idle; every later module
    // load on this context waits for the gate (engine/audio/idleGate.ts).
    void installIdleGate(this._nativeContext);
    // Dev: time every audio worklet processor (MCP get_audio_worklet_profile).
    if ((import.meta as { env?: { DEV?: boolean } }).env?.DEV) void installWorkletProfiler(this._nativeContext);

    // Master input (where all instruments connect)
    this.masterInput = new Tone.Gain(1);
    // Native-engine input: nativeInput → nativeVoiceDelay → masterInput
    this.nativeInput = new Tone.Gain(1);
    this.nativeVoiceDelay = new Tone.Delay({ delayTime: 0, maxDelay: MAX_VOICE_DELAY_SEC });
    this.nativeInput.connect(this.nativeVoiceDelay);
    this.nativeVoiceDelay.connect(this.masterInput);

    // Amiga audio filter (E0x) - 1:1 hardware emulation
    this.amigaFilter = new AmigaFilter();

    // Master output channel with volume/pan control
    // channelCount: 2 required to preserve stereo (default is 1 = mono downmix!)
    this.masterChannel = new Tone.Channel({
      volume: this._masterVolumeDb,
      pan: 0,
      channelCount: 2,
    }).toDestination();

    // Everything the context plays passes Tone's destination: one listener
    // there tells every picture loop whether the app is sounding
    // (engine/audio/signalPresence.ts, hooks/useFrameGate.ts).
    const destinationOut = getNativeAudioNode((Tone.getDestination() as unknown as { output: unknown }).output);
    if (destinationOut) void watchSignal(this._nativeContext, destinationOut);

    // Analyzers for visualization (created but not connected by default)
    this.analyser = new Tone.Analyser('waveform', 1024);
    this.fft = new Tone.FFT(1024);

    // Don't connect analyzers by default - use enableAnalysers() to connect when needed

    // Master effects merge point — both tracker and synth audio meet here
    this.masterEffectsInput = new Tone.Gain(1);
    this.masterSeparation = new StereoSeparationNode();
    this.songMix = new Tone.Gain(1);
    this.pannedStripInput = new Tone.Gain(1);
    this.scratchLiveGate = new Tone.Gain(1);
    this.masterChainInput = new Tone.Gain(1);

    // BLEP insertion point — sits between effects chain end and safetyLimiter.
    // This node is never disconnected by rebuildMasterEffects, so BLEP routing stays stable.
    this.blepInput = new Tone.Gain(1);

    // Safety limiter — near-brickwall compressor to prevent channel summing overloads.
    // Without this, 16 channels at 0 dB can produce ±16.0 peaks (+24 dB over full scale),
    // destroying WAV exports and screen recordings while sounding OK through speakers
    // (because the DAC clips inaudibly at moderate volume).
    // The DJ path's spec (djLimiter.ts SAFETY_LIMITER): brick-wall above the
    // threshold, unity below it (the compressor's automatic make-up cancelled).
    const limiter = createToneSafetyLimiter();
    this.safetyLimiter = limiter.compressor;
    this.safetyLimiterMakeupCancel = limiter.makeupCancel;

    // Post-limiter export tap — WAV/MP3 captures tap here (post-limiter, pre-master-volume)
    this.exportTap = new Tone.Gain(1);

    // Register sidechain resolver so wireMasterSidechain can access channel outputs
    // without a circular dynamic import (this module imports MasterEffectsChain)
    registerSidechainResolver(
      (index: number) => this.getChannelOutputByIndex(index),
      () => this.masterEffectsInput,
      () => this.blepInput,
    );

    // Default routing (with safety limiter to prevent clipping from channel summing):
    //   masterInput → masterEffectsInput → blepInput → [BLEP?] → safetyLimiter → exportTap → masterChannel
    //   synthBus ──→ masterEffectsInput → blepInput → [BLEP?] → safetyLimiter → exportTap → masterChannel
    // The master FX chain hangs off masterChainInput; every song source still merges at
    // masterEffectsInput, so one gate between them silences the whole song during a scratch.
    this.masterInput.connect(this.masterEffectsInput);
    this.masterEffectsInput.connect(this.masterSeparation.inputTone);
    this.masterSeparation.outputTone.connect(this.songMix);
    this.pannedStripInput.connect(this.songMix);
    this.songMix.connect(this.scratchLiveGate);
    this.scratchLiveGate.connect(this.masterChainInput);
    getChannelFilterManager().setSongPath(this.songMix, this.scratchLiveGate);
    this.masterChainInput.connect(this.blepInput);
    // blepInput → safetyLimiter is handled by reconnectBlepChain (via BlepManager)
    this.blepInput.connect(this.safetyLimiter);
    // Static tail: safetyLimiter → exportTap → masterChannel (never rebuilt)
    this.safetyLimiterMakeupCancel.connect(this.exportTap);
    this.exportTap.connect(this.masterChannel);

    // Synth bus bypasses AmigaFilter for native synths (DB303, Vital, etc.)
    // synthBus → synthBusPitchShift → masterEffectsInput; the shifter is a direct
    // wire until the DJ pitch slider leaves 0 (setSynthBusPitchRate).
    this.synthBus = new Tone.Gain(1);
    this.synthBusPitchShift = new DeckKeyLock();
    this.synthBusPitchShift.onLatencyChange = () => this.applyPitchShiftLatency();
    this.synthBus.connect(this.synthBusPitchShift.input);
    this.synthBusPitchShift.output.connect(this.masterEffectsInput);

    // Initialize send/return buses — returns feed into masterEffectsInput
    getSendBusManager().init(this.masterEffectsInput);
    this.groupBuses = new MixerGroupBuses(this.songMix);
    this.synthBusAlign = new AlignDelay(this.synthBusPitchShift.output, this.masterEffectsInput);

    // Meters start disconnected to avoid idle CPU usage from AnalyserNode processing.
    // Connected on play via connectMeters(), disconnected on stop via disconnectMeters().
    this.synthBusMeter = new Tone.Meter({ normalRange: true });
    this.masterMeter = new Tone.Meter({ normalRange: true });

    /* Pre-register the dub-bus feedback-tap NaN/soft-limit worklet on the
       shared AudioContext. DubBus is constructed later by DrumPadEngine;
       by the time its constructor runs, this addModule promise is usually
       resolved so the worklet can be instantiated synchronously on the
       feedback tap — closing the race window where the placeholder
       passthrough GainNode would leak NaN from an echo-engine swap into
       the feedback biquad chain and latch all 5 biquads to "state is
       bad" (the King Tubby preset symptom). Fire-and-forget; DubBus
       also retries the load itself as a safety net. */
    try {
      const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
      addWorkletModule(Tone.getContext().rawContext as AudioContext, `${base}worklets/nan-scrubber.worklet.js`)
        .catch((e) => {
          console.warn('[ToneEngine] nan-scrubber worklet pre-load failed (dub bus will fallback):', e);
        });
    } catch { /* ok — DubBus has its own load path */ }

    // Instrument map
    this.instruments = new Map();

    // Initialize polyphonic voice allocator with priority-based stealing
    this.voiceAllocator = new VoiceAllocator(
      ToneEngine.LIVE_VOICE_BASE_CHANNEL,
      ToneEngine.MAX_LIVE_VOICES
    );

    // The format engines report channel levels through ChannelMeterFeed.report().
    registerChannelMeterSink(this);

    // A silent app takes the master out of the graph (~28 % of the audio
    // thread idle); every action that can make sound plugs it back first
    // (engine/audio/masterIdle.ts). The signal tap stays on the destination
    // output, which the context always pulls.
    const destination = Tone.getDestination();
    installMasterIdleUnplug(
      () => this.masterChannel.connect(destination),
      () => this.masterChannel.disconnect(destination),
      () => this._isPlaying,
    );
    wakeOnActions(this, wakeMasterForAction, masterActionIsIntent);
    if (masterTuningRatio() !== 1) this.setSynthBusPitchRate(masterTuningRatio());
  }

  /**
   * Singleton pattern - get or create instance
   */
  public static getInstance(): ToneEngine {
    if (!ToneEngine.instance) {
      // The instance is kept on globalThis, not only in this static field: an
      // HMR re-evaluation of this module starts with `instance = null` and
      // would otherwise build a second engine with a second AudioContext that
      // hijacks getDevilboxAudioContext() for every synth created after it
      // (utils/globalSingleton.ts).
      ToneEngine.instance = globalSingleton(TONE_ENGINE_SINGLETON, () => {
        const engine = new ToneEngine();
        engine._followTransport();
        engine._watchAudioHealth();
        // Expose for console diagnostics (scripts/db303-knob-diag.js)
        (window as unknown as Record<string, unknown>)._toneEngine = engine;
        return engine;
      });
    }
    return ToneEngine.instance;
  }

  /**
   * Get the native AudioContext owned by DEViLBOX.
   * Always available — created in the constructor before any Tone.js nodes.
   * WASM/WAM synths should use getDevilboxAudioContext() from audio-context.ts
   * to avoid circular imports. This accessor is for ToneEngine-internal use.
   */
  public get nativeContext(): AudioContext {
    return this._nativeContext!;
  }

  /** Tone's one wrapper of nativeContext; pass this to Tone.setContext, never the raw context. */
  public get toneContext(): Tone.BaseContext | null {
    return this._toneContext;
  }

  /**
   * Connect a native AudioNode (from a DevilboxSynth) into a Tone.js effect chain.
   * Bridges the native → Tone.js boundary using getNativeAudioNode().
   */
  public connectNativeSynth(synthOutput: AudioNode, destination: Tone.ToneAudioNode): void {
    const nativeDestination = getNativeAudioNode(destination as any);
    if (nativeDestination) {
      // Validate contexts match before connecting
      const sourceCtx = synthOutput.context;
      const destCtx = nativeDestination.context;

      if (sourceCtx !== destCtx) {
        console.warn('[ToneEngine] AudioContext mismatch — bridging via MediaStream.',
          'Source:', sourceCtx.state, 'Dest:', destCtx.state);
        // Create a cross-context bridge: source → MediaStreamDestination → MediaStreamSource → dest
        try {
          const msDest = (sourceCtx as AudioContext).createMediaStreamDestination();
          synthOutput.connect(msDest);
          const msSource = (destCtx as AudioContext).createMediaStreamSource(msDest.stream);
          msSource.connect(nativeDestination);
          console.log('[ToneEngine] connectNativeSynth: cross-context bridge established');
          return;
        } catch (bridgeErr) {
          console.error('[ToneEngine] Cross-context bridge failed:', bridgeErr);
          return;
        }
      }

      try {
        synthOutput.connect(nativeDestination);
      } catch (e) {
        console.error('[ToneEngine] connectNativeSynth failed:', e,
          'synthOutput context:', sourceCtx.constructor?.name,
          'dest context:', destCtx.constructor?.name);
      }
    } else {
      console.log('[ToneEngine] Could not find native AudioNode in Tone.js destination, falling back');
      // Last resort: try connecting to Tone.js input property
      const destWithInput = destination as unknown as { input?: AudioNode };
      if (destWithInput.input) {
        try {
          synthOutput.connect(destWithInput.input);
          console.log('[ToneEngine] connectNativeSynth: fallback connected successfully');
        } catch (e) {
          console.error('[ToneEngine] connectNativeSynth fallback also failed:', e);
        }
      }
    }
  }

  /**
   * Route a native chip engine's audio output to synthBus so it goes through the
   * master effects chain. Chip engines (FurnaceChipEngine, FurnaceDispatchEngine)
   * have their own native AudioWorklets whose output needs to feed into synthBus
   * instead of going directly to destination. Only routes each engine once (to synthBus
   * by default). Use rerouteNativeEngine() to redirect to a different destination (e.g. DJ deck).
   */
  public routeNativeEngineOutput(instrument: Tone.ToneAudioNode | DevilboxSynth): void {
    const nativeSynthBus = getNativeAudioNode(this.synthBus as any);
    if (!nativeSynthBus) return;

    let engineKey: string;
    let engineGain: GainNode | null = null;

    if (instrument instanceof FurnaceSynth) {
      engineKey = 'FurnaceChipEngine';
      const chipEngine = FurnaceChipEngine.getInstance();
      if (!chipEngine.isInitialized()) return;
      engineGain = chipEngine.getNativeOutput();
    } else if (instrument instanceof FurnaceDispatchSynth) {
      engineKey = 'FurnaceDispatchEngine';
      const dispatchEngine = FurnaceDispatchEngine.getInstance();
      if (!dispatchEngine.isInitialized) return;
      engineGain = dispatchEngine.getOrCreateSharedGain();
    } else {
      // DevilboxSynths with GainNode outputs (FP, JC, SA, HivelySynth, UADESynth, etc.)
      // are routed by buildInstrumentEffectChain — no extra routing needed here.
      // Only FurnaceSynth/FurnaceDispatchSynth need explicit routing because their
      // shared engine GainNode is separate from the synth instance's output.
      return;
    }

    if (!engineGain) return;

    let routing = this.nativeEngineRouting.get(engineKey);
    if (!routing) {
      routing = { gain: engineGain, destinations: new Set() };
      this.nativeEngineRouting.set(engineKey, routing);
    } else if (routing.gain !== engineGain) {
      // New instance of same synth type (e.g. SunVox song reload after reset).
      // Disconnect the old GainNode from all its destinations and re-route to the new one.
      routing.destinations.forEach((dest) => {
        try { routing!.gain.disconnect(dest); } catch { /* already disconnected */ }
      });
      routing.gain = engineGain;
      routing.destinations.clear();
    }

    // Default: connect to synthBus if not connected to anything yet
    if (routing.destinations.size === 0) {
      engineGain.connect(nativeSynthBus);
      routing.destinations.add(nativeSynthBus);
      console.log(`[ToneEngine] Routed ${engineKey} output → synthBus`);
    }
  }

  /**
   * Redirect a native engine's audio output to a new destination (e.g. a DJ deck's deckGain).
   * Disconnects from all current destinations and connects to the new one.
   */
  public rerouteNativeEngine(engineKey: string, newDestination: AudioNode): void {
    const routing = this.nativeEngineRouting.get(engineKey);
    if (!routing?.gain) return;

    // Disconnect from all current destinations
    for (const dest of routing.destinations) {
      try { routing.gain.disconnect(dest); } catch { /* not connected */ }
    }
    routing.destinations.clear();

    // Connect to new destination
    routing.gain.connect(newDestination);
    routing.destinations.add(newDestination);
    console.log(`[ToneEngine] Rerouted ${engineKey} output → DJ deck`);
  }

  public getNativeEngineOutput(engineKey: string): GainNode | null {
    return this.nativeEngineRouting.get(engineKey)?.gain ?? null;
  }

  /**
   * Restore a native engine's audio output back to synthBus (default routing).
   * Called when a DJ deck unloads a Furnace song or disposes.
   */
  public restoreNativeEngineRouting(engineKey: string): void {
    const routing = this.nativeEngineRouting.get(engineKey);
    if (!routing?.gain) return;

    const nativeSynthBus = getNativeAudioNode(this.synthBus as any);
    if (!nativeSynthBus) return;

    // Already connected to synthBus only? Nothing to do.
    if (routing.destinations.has(nativeSynthBus) && routing.destinations.size === 1) return;

    // Disconnect from all current destinations
    for (const dest of routing.destinations) {
      try { routing.gain.disconnect(dest); } catch { /* not connected */ }
    }
    routing.destinations.clear();

    // Reconnect to synthBus
    routing.gain.connect(nativeSynthBus);
    routing.destinations.add(nativeSynthBus);
    console.log(`[ToneEngine] Restored ${engineKey} output → synthBus`);
  }

  /**
   * Stop a native engine (UADE/Hively) by type name.
   */
  public async stopNativeEngine(type: string): Promise<void> {
    if (type === 'UADESynth') {
      const { UADEEngine } = await import('./uade/UADEEngine');
      if (UADEEngine.hasInstance()) {
        UADEEngine.getInstance().stop();
      }
    } else if (type === 'HivelySynth') {
      const { HivelyEngine } = await import('./hively/HivelyEngine');
      if (HivelyEngine.hasInstance()) {
        HivelyEngine.getInstance().stop();
      }
    } else if (type === 'SymphonieSynth') {
      const { SymphonieEngine } = await import('./symphonie/SymphonieEngine');
      if (SymphonieEngine.hasInstance()) {
        SymphonieEngine.getInstance().stop();
      }
    } else if (type === 'MusicLineSynth') {
      const { MusicLineEngine } = await import('./musicline/MusicLineEngine');
      if (MusicLineEngine.hasInstance()) {
        MusicLineEngine.getInstance().stop();
      }
    }
  }

  /**
   * Helper to decode an ArrayBuffer to an AudioBuffer
   * Also handles AudioBuffer (returns as-is) and Uint8Array (converts to ArrayBuffer)
   */
  public async decodeAudioData(buffer: ArrayBuffer | AudioBuffer | Uint8Array): Promise<AudioBuffer> {
    // If already an AudioBuffer, return as-is
    if (buffer instanceof AudioBuffer) {
      return buffer;
    }

    // Normalize to ArrayBuffer
    let arrayBuffer: ArrayBuffer;
    if (buffer instanceof Uint8Array) {
      arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    } else if (buffer instanceof ArrayBuffer) {
      arrayBuffer = buffer;
    } else {
      console.error('[ToneEngine] decodeAudioData: expected ArrayBuffer but got:', typeof buffer, buffer);
      throw new Error(`Invalid buffer type: ${typeof buffer}`);
    }

    // Native decoder first; manual WAV parse (resampled to the context rate) for WAVs it rejects.
    const { decodeAudioWithWavFallback } = await import('@/utils/audio/wavParser');
    return decodeAudioWithWavFallback(Tone.getContext().rawContext as BaseAudioContext, arrayBuffer);
  }

  /**
   * Helper to convert an AudioBuffer back to an ArrayBuffer (Float32 PCM)
   * Note: This returns the raw Float32 data of the first channel for now.
   * Proper multi-channel interleaved encoding is a future enhancement.
   */
  public async encodeAudioData(buffer: AudioBuffer): Promise<ArrayBuffer> {
    return buffer.getChannelData(0).buffer.slice(0);
  }

  /**
   * Get a decoded AudioBuffer for an instrument (used by TrackerReplayer)
   * Returns undefined if the instrument hasn't been loaded yet
   */
  public getDecodedBuffer(instrumentId: number): AudioBuffer | undefined {
    return this.decodedAudioBuffers.get(instrumentId);
  }

  /**
   * Await all pending Sampler/Player decode operations (with timeout).
   * Called from TrackerReplayer.play() so the scheduler doesn't fire notes
   * before sample buffers are ready — which would cause dropped first notes.
   */
  public async awaitPendingLoads(timeoutMs = 5000): Promise<void> {
    const pending = Array.from(this.instrumentLoadingPromises.values());
    if (pending.length === 0) return;
    try {
      await Promise.race([
        Promise.all(pending),
        new Promise<void>(resolve => setTimeout(resolve, timeoutMs)),
      ]);
    } catch {
      // Individual decode failures are already logged inside each promise; ignore here
    }
  }

  /**
   * Get the global high-performance WASM instance
   */
  public getWasmInstance(): WebAssembly.Exports | null {
    return this.wasmInstance;
  }

  /**
   * Initialize audio context (must be called after user interaction)
   * Native AudioContext was already created in the constructor and passed to Tone.js.
   * This method resumes the context (which starts suspended until user gesture).
   *
   * It waits until the context runs, however long that takes. A Play press passes `forPlay`: it rejects
   * when the output does not start (the user is told), so the song never starts later by itself.
   */
  public async init(options?: { forPlay?: boolean }): Promise<void> {
    const nativeCtx = this._nativeContext!;
    if (options?.forPlay && !await startMainOutput()) throw new Error('The sound output did not start');

    // Resume if EITHER Tone.js or the native AudioContext is not running.
    // Tone.js can cache a stale 'running' state after the browser auto-suspends
    // the context (30s silence, page focus lost, etc.), so we check both.
    if (Tone.getContext().state === 'suspended' || nativeCtx.state !== 'running') {
      await Tone.start();
      // Belt-and-suspenders: also resume native context directly in case
      // Tone.start() didn't catch the stale-state scenario.
      if (nativeCtx.state !== 'running') {
        await nativeCtx.resume().catch(() => {
          // resume() requires a user gesture — safe to swallow here since
          // init() is always called from user-gesture handlers.
        });
      }
    }
    // Re-apply after resume: a device plugged in after load takes effect here (no-op when already on it).
    void applyMainOutputDevice(nativeCtx);

    // Configure Transport for rock-solid audio scheduling
    // Always use interactive (10ms) for maximum snappiness
    Tone.getContext().lookAhead = 0.01;
    Tone.getTransport().bpm.value = 125; // Default BPM

    // Wait for context to actually be running
    if (nativeCtx.state !== 'running') {
      await new Promise<void>((resolve) => {
        const checkState = () => {
          if (nativeCtx.state === 'running') {
            resolve();
          } else {
            setTimeout(checkState, 10);
          }
        };
        checkState();
      });
    }

    // === UNIFIED WASM LOADING ===
    let dspBinary: ArrayBuffer | null = null;
    const fetchDSP = async () => {
      if (dspBinary) return dspBinary;
      const baseUrl = import.meta.env.BASE_URL || '/';
      const res = await fetch(`${baseUrl}DevilboxDSP.wasm`);
      if (res.ok) {
        dspBinary = await res.arrayBuffer();
        
        // Initialize the WASM instance for Main Thread usage (Scheduler)
        try {
          const imports = { env: { abort: () => console.error('Main WASM Aborted') } };
          const { instance } = await WebAssembly.instantiate(dspBinary, imports);
          this.wasmInstance = instance.exports;
          if ((this.wasmInstance as any).init) (this.wasmInstance as any).init();
          console.warn('[ToneEngine] Unified DevilboxDSP WASM instance ready');
        } catch (e) {
          console.error('[ToneEngine] Failed to init Main Thread WASM:', e);
        }

        return dspBinary;
      }
      return null;
    };

    // Pre-load ITFilter AudioWorklet
    if (!ToneEngine.itFilterWorkletLoaded) {
      if (!ToneEngine.itFilterWorkletPromise) {
        ToneEngine.itFilterWorkletPromise = (async () => {
          try {
            const baseUrl = import.meta.env.BASE_URL || '/';
            // Add module to native AudioContext (not standardized-audio-context wrapper)
            // toneCreateAudioWorkletNode throws InvalidStateError with rawContext
            await addWorkletModule(nativeCtx, `${baseUrl}ITFilter.worklet.js`);

            const binary = await fetchDSP();
            if (binary) {
              // Use native AudioWorkletNode directly (matches FurnaceDispatch fix)
              const tempNode = new AudioWorkletNode(nativeCtx, 'it-filter-processor');
              tempNode.port.postMessage({ type: 'init', wasmBinary: binary });
              endWorklet(tempNode);
            }

            ToneEngine.itFilterWorkletLoaded = true;
          } catch (error: unknown) {
            console.error('[ToneEngine] Failed to load ITFilter worklet:', error);
            // Only keep the promise if it's already registered.
            // Otherwise, allow retry on next attempt.
            const errMsg = error instanceof Error ? error.message : '';
            const isAlreadyRegistered = errMsg.includes('already') || errMsg.includes('duplicate');
            if (!isAlreadyRegistered) {
              ToneEngine.itFilterWorkletPromise = null;
            }
          }
        })();
      }
      await ToneEngine.itFilterWorkletPromise;
    }

    // Furnace WASM chip engine is initialized lazily — only when a Furnace
    // synth instrument is first created (via ensureWASMSynthsReady or getInstrument).
    // No reason to load 347KB of chip emulation for non-Furnace formats.

    // Initialize BLEP processor — await so the chain is stable before playback starts.
    try {
      await this.blepManager.init();
      this.reconnectBlepChain();
    } catch (error) {
      console.warn('[ToneEngine] BLEP init failed (continuing without BLEP):', error);
    }

    // Preload TR909 samples in background (shared singleton — fast for all pads)
    preloadTR909Resources(nativeCtx).catch(e => {
      console.warn('[ToneEngine] TR909 sample preload failed:', e);
    });

    // Load AmigaFilter worklet handled by its class
  }

  /**
   * Reconnect the BLEP audio chain based on current settings.
   * Routes through: blepInput → [BLEP worklet?] → safetyLimiter
   * The static tail (safetyLimiter → exportTap → masterChannel) is never rebuilt.
   */
  private reconnectBlepChain(): void {
    // Disconnect blepInput → safetyLimiter (and any native worklet connections)
    try {
      this.blepInput.disconnect(this.safetyLimiter);
    } catch {
      // Ignore if not connected
    }

    // Reconnect with or without BLEP — BLEP targets safetyLimiter
    this.blepManager.connect(this.blepInput, this.safetyLimiter);
  }

  /**
   * Enable or disable BLEP processing
   * @param enabled Whether to enable BLEP
   */
  public setBlepEnabled(enabled: boolean): void {
    this.blepManager.setEnabled(enabled);
    // Reconnect audio chain to route through or bypass BLEP
    if (this.blepManager.isInitialized()) {
      this.reconnectBlepChain();
    }
  }

  /**
   * Check if BLEP is currently enabled
   */
  public isBlepEnabled(): boolean {
    return this.blepManager.isEnabled();
  }

  /**
   * Get audio context state
   */
  public getContextState(): AudioContextState {
    return Tone.getContext().state;
  }

  /**
   * Returns true only when BOTH the Tone.js wrapper AND the native AudioContext
   * report 'running'. Tone.js can cache a stale 'running' state after the browser
   * auto-suspends the context (e.g. after 30s of silence), so checking both is
   * required to avoid false positives.
   */
  public isContextActuallyRunning(): boolean {
    return (
      Tone.getContext().state === 'running' &&
      (this._nativeContext?.state ?? 'suspended') === 'running'
    );
  }

  /**
   * Synchronously fire-and-forget resume attempt, for use within iOS user gesture handlers.
   *
   * iOS requires AudioContext.resume() to be called synchronously within the gesture event
   * (or in a microtask directly chained from it). Calling it later via await breaks the
   * gesture chain on iOS < 14.5. This method must be called synchronously — before any
   * await — inside a touchstart/mousedown/keydown handler.
   *
   * Safe to call on every key press: it's a no-op when the context is already running.
   */
  public syncResume(): void {
    if (this._nativeContext?.state !== 'running') {
      void this._nativeContext?.resume().catch(() => {});
    }
  }

  /**
   * Preload instruments (especially Samplers) and wait for them to be ready
   * Call this after importing a module to ensure samples are loaded before playback
   */
  /**
   * Preload every instrument of a song. `usage` (instrument id -> channels it
   * plays on, from `instrumentChannelUsage(song.patterns)`) decides how many
   * instances a per-channel native synth gets: one per used channel, so the
   * channel strip (volume, pan, mute, channel effects) reaches each one. An
   * instrument with no usage entry keeps the single shared `-1` instance.
   * `notes` (instrument id -> XM notes it plays, from `instrumentNoteUsage`)
   * reach each synth's `warmUp`, so a per-note renderer renders them at load.
   */
  public async preloadInstruments(
    configs: InstrumentConfig[],
    usage?: ReadonlyMap<number, ReadonlySet<number>>,
    notes?: ReadonlyMap<number, ReadonlySet<number>>,
  ): Promise<void> {
    configs = configs.map(keyVoiceConfig);
    // Bump generation to invalidate any in-flight preload
    const generation = ++this.preloadGeneration;

    // First, ensure lazy-loaded synths are registered
    const deadline = Date.now() + synthStartLimitMs();
    const allConfigs = configs;
    configs = await this.withLoadedSynthTypes(configs, deadline, usage);
    if (generation !== this.preloadGeneration) return; // Superseded

    // Then, dispose any existing instruments to start fresh
    allConfigs.forEach((config) => {
      // Every instance of the id: the shared -1 key and the per-channel keys.
      if (this.instancesOf(config.id).length > 0) {
        this.disposeInstrument(config.id);
      }
    });

    // Create all instruments
    const samplerConfigs = configs.filter((c) => c.synthType === 'Sampler' || c.synthType === 'Player');
    // Speech synths need async rendering (SAM and V2 with v2Speech)
    const speechConfigs = configs.filter((c) => c.synthType === 'Sam' || (c.synthType === 'V2' && c.v2Speech));
    const otherConfigs = configs.filter((c) =>
      c.synthType &&
      c.synthType !== 'Sampler' &&
      c.synthType !== 'Player' &&
      c.synthType !== 'Sam' &&
      !(c.synthType === 'V2' && c.v2Speech)
    );

    // For native whole-song players (HivelySynth, UADESynth, etc.) only create ONE
    // instance — the engine is a singleton that handles all channels internally.
    // Creating a standalone player per instrument exhausts the WASM player pool.
    const nativePlayerTypes = new Set([
      'HivelySynth', 'UADESynth', 'UADEEditableSynth', 'SymphonieSynth',
      'MusicLineSynth', 'JamCrackerSynth', 'MaxTraxSynth', 'PreTrackerSynth', 'FuturePlayerSynth',
      'TFMXSynth', 'FCSynth', 'C64SID',
      // WASM player-pool synths — each has a fixed-size pool, must dedup
      'SoundMonSynth', 'SidMonSynth', 'SidMon2Synth', 'SidMon1Synth', 'DigMugSynth', 'JxsSynth', 'ProTrekkrSynth',
      'FredSynth', 'OctaMEDSynth',
      'HippelCoSoSynth', 'RobHubbardSynth', 'SteveTurnerSynth', 'HippelStSynth', 'MedleySynth', 'AProSysSynth', 'SynTrackerSynth', 'LMESynth', 'GlueMonSynth', 'MajorTomSynth',
      'DavidWhittakerSynth', 'SonicArrangerSynth',
      'InStereo2Synth', 'InStereo1Synth', 'StartrekkerAMSynth',
      'DeltaMusic1Synth', 'DeltaMusic2Synth',
      // OPL3 has 18 internal voices — one WASM instance handles all channels
      'OPL3',
    ]);
    const seenNativeTypes = new Set<string>();
    const dedupedOther = otherConfigs.filter((c) => {
      if (c.synthType && nativePlayerTypes.has(c.synthType)) {
        if (seenNativeTypes.has(c.synthType)) return false;
        seenNativeTypes.add(c.synthType);
      }
      return true;
    });

    // Create non-sampler instruments immediately; a per-channel native synth
    // gets one instance per channel it plays on.
    dedupedOther.forEach((config) => {
      for (const channel of this.instanceChannels(config, usage)) {
        this.getInstrument(config.id, config, channel);
      }
    });

    // Create sampler instruments
    samplerConfigs.forEach((config) => {
      this.getInstrument(config.id, config);
      // The next getInstrument (a played note) wakes it.
      _restEffectChain(this._instrFxCtx, this.getInstrumentKey(config.id, -1));
    });

    // Create and wait for speech synths
    const speechStarts: SynthStart[] = [];
    speechConfigs.forEach((config) => {
      for (const channel of this.instanceChannels(config, usage)) {
        const instrument = this.getInstrument(config.id, config, channel);
        if (instrument && (instrument as any).ready) {
          speechStarts.push({ name: config.name, synth: instrument, ready: () => (instrument as any).ready() });
        }
      }
    });

    // Wait for all audio buffers to load
    if (samplerConfigs.length > 0) {
      try {
        // Wait for Tone.js internal loading (URL-based samples)
        await Tone.loaded();
        if (generation !== this.preloadGeneration) return; // Superseded by newer preload

        // Also wait for any custom buffer loading promises (ArrayBuffer-based samples)
        const pendingLoads = Array.from(this.instrumentLoadingPromises.values());
        if (pendingLoads.length > 0) {
          await Promise.all(pendingLoads);
          if (generation !== this.preloadGeneration) return; // Superseded
        }
      } catch (error) {
        console.error('[ToneEngine] Some samples failed to load:', error);
      }
    }

    // Wait for speech synths to render
    if (speechStarts.length > 0) {
      await this.awaitStarts(speechStarts, deadline);
      if (generation !== this.preloadGeneration) return; // Superseded
    }

    // Wait for ALL WASM-based synths to initialize their AudioWorklet
    // This includes: MAME synths, Buzzmachine, TB303, V2, DubSiren, etc.
    await this.awaitSynthsReady(configs.flatMap((config) =>
      this.instancesOf(config.id).map((instrument): [string, unknown] => [config.name, instrument])), configs, deadline);
    if (generation !== this.preloadGeneration) return; // Superseded

    // Prime synths that ask to be primed — and never by playing a note.
    //
    // Two warm-up loops used to live here, both playing a "silent" note on
    // song load. Neither was silent:
    //
    //   Tone.js synths   `volume = -Infinity`, schedule the note, restore
    //                    `volume` — all in one synchronous run. The last
    //                    write wins before the note starts, so the mute
    //                    never applied at all.
    //   DevilboxSynths   `output.gain = 0`, attack, release + restore 50 ms
    //                    later. Silent only for a synth whose sound all
    //                    passes through `output` AND dies within 50 ms of
    //                    release. A release envelope outlives that, and a
    //                    native engine's per-channel dub-send outputs never
    //                    pass through `output` in the first place.
    //
    // Measured 2026-09-23 on a crash-recovery restore of an AHX song: the
    // warm-up note reached the dub bus return at 0.41 with the dry path at 0
    // and rang for two seconds, seeding the external feedback loop —
    // "i clicked restore and audio fires". Reported "not isolated to hively".
    //
    // There is no place to mute a note that is silent for every synth, so
    // the engine does not play one. A synth that measurably needs priming
    // implements `warmUp()` and does it silently, on its own terms. The WASM
    // engines were already `ensureInitialized()` above and their worklets are
    // rendering. UpRoughSoftsynth renders the song's notes here: a render on
    // the trigger path made the first row start late, one channel after another.
    for (const config of configs) {
      const songNotes = notes?.get(config.id);
      const noteNames = songNotes ? [...songNotes].map(xmNoteToNoteName).filter((n): n is string => !!n) : undefined;
      for (const instrument of this.instancesOf(config.id)) {
        if (isDevilboxSynth(instrument)) {
          try { (instrument as DevilboxSynth).warmUp?.(noteNames); } catch { /* a warm-up must never break a load */ }
        }
      }
    }

    // Check ROM status for MAME chip synths that have romConfig.
    // Initialization is already handled above in the general WASM init loop.
    const romChipConfigs = configs.filter((c) => {
      const chipDef = CHIP_SYNTH_DEFS[c.synthType || ''];
      return chipDef?.romConfig;
    });
    if (romChipConfigs.length > 0) {
      // Check ROM loaded status for each chip (lazy import to avoid circular dep)
      const { useInstrumentStore: romInstStore } = await import('../stores/useInstrumentStore');
      const instStore = romInstStore.getState();
      for (const config of romChipConfigs) {
        // Every instance of a chip loads the same ROM files; read whichever exists.
        const synth = this.instancesOf(config.id)[0] as any;
        const chipDef = CHIP_SYNTH_DEFS[config.synthType || ''];
        if (!synth || !chipDef?.romConfig || synth.engineFailed || isStartingSynth(synth)) continue;

        const loaded = synth.romLoaded === true;
        const inst = instStore.instruments.find((i: any) => i.id === config.id);
        if (inst) {
          instStore.updateInstrument(config.id, {
            parameters: { ...inst.parameters, _romsLoaded: loaded ? 1 : 0 },
          });
        }

        if (!loaded) {
          // Note the first chip without its ROM: the dialog opens when it is played or its editor is opened
          showRomDialogForInstrument(config.id, config.synthType || '', 'loaded');
          break; // Only show one dialog at a time
        }
      }
    }

  }

  /**
   * Ensure all WASM-based synths for the given instruments are initialized.
   * Creates instances if needed and waits for their AudioWorklet WASM to be ready.
   */
  public async ensureWASMSynthsReady(configs: InstrumentConfig[], usage?: ReadonlyMap<number, ReadonlySet<number>>): Promise<void> {
    configs = configs.map(keyVoiceConfig);
    const deadline = Date.now() + synthStartLimitMs();
    this.dropFailedInstruments();
    // Any synth may have a ready promise, so no list of types here: a list missed MiniTone303, Braids, DX7 and more.
    // Samples are loaded by preloadInstruments.
    const wasmConfigs = configs.filter((c) => c.synthType && c.synthType !== 'Sampler' && c.synthType !== 'Player');
    if (wasmConfigs.length === 0) return;

    // For native whole-song players (HivelySynth, UADESynth) only create ONE
    // instance regardless of how many instrument configs use them — the engine
    // is a singleton that handles all channels internally.
    const seenNativePlayers = new Set<string>();
    const deduped = wasmConfigs.filter(c => {
      if (c.synthType === 'HivelySynth' || c.synthType === 'UADESynth' || c.synthType === 'UADEEditableSynth' || c.synthType === 'SymphonieSynth' || c.synthType === 'MusicLineSynth' || c.synthType === 'JamCrackerSynth' || c.synthType === 'MaxTraxSynth' || c.synthType === 'PreTrackerSynth' || c.synthType === 'FuturePlayerSynth' || c.synthType === 'TFMXSynth' || c.synthType === 'FCSynth' || c.synthType === 'C64SID'
        || c.synthType === 'SoundMonSynth' || c.synthType === 'SidMonSynth' || c.synthType === 'SidMon2Synth' || c.synthType === 'SidMon1Synth' || c.synthType === 'DigMugSynth' || c.synthType === 'JxsSynth' || c.synthType === 'ProTrekkrSynth'
        || c.synthType === 'FredSynth' || c.synthType === 'OctaMEDSynth'
        || c.synthType === 'HippelCoSoSynth' || c.synthType === 'RobHubbardSynth' || c.synthType === 'SteveTurnerSynth' || c.synthType === 'HippelStSynth' || c.synthType === 'MedleySynth' || c.synthType === 'AProSysSynth' || c.synthType === 'SynTrackerSynth' || c.synthType === 'LMESynth' || c.synthType === 'GlueMonSynth' || c.synthType === 'MajorTomSynth'
        || c.synthType === 'DavidWhittakerSynth' || c.synthType === 'SonicArrangerSynth'
        || c.synthType === 'InStereo2Synth' || c.synthType === 'InStereo1Synth' || c.synthType === 'StartrekkerAMSynth'
        || c.synthType === 'DeltaMusic1Synth' || c.synthType === 'DeltaMusic2Synth'
        || c.synthType === 'OPL3') {
        if (seenNativePlayers.has(c.synthType!)) return false;
        seenNativePlayers.add(c.synthType!);
      }
      return true;
    });

    const waits: Array<[string, unknown]> = [];
    for (const config of await this.withLoadedSynthTypes(deduped, deadline, usage)) {
      // Create the instrument if it doesn't exist yet (per channel for the
      // per-channel native types, see preloadInstruments)
      // Called without usage, a per-channel synth already built per channel (preload) is ready as it is: a
      // shared instance here is a second engine nobody plays (8 idle DUB-1 engines per generated song)
      const built = !usage && isPerChannelNativeSynthType(config.synthType) ? this.instancesOf(config.id) : [];
      const instances = built.length > 0
        ? built
        : this.instanceChannels(config, usage).map((channel) => this.getInstrument(config.id, config, channel));
      for (const instrument of instances) waits.push([config.name, instrument]);
    }
    await this.awaitSynthsReady(waits, deduped, deadline);
  }

  /**
   * Wait for each synth's own ready promise, then for the effect chains still being built (without its chain a native
   * synth reaches no output). Nothing waits past `deadline`; what is not ready then joins later (lateSynths.ts).
   */
  private async awaitSynthsReady(synths: Array<[name: string, instrument: unknown]>, configs: InstrumentConfig[], deadline: number): Promise<void> {
    type Initialized = { ensureInitialized?: () => Promise<void> };
    await this.awaitStarts(synths.flatMap(([name, instrument]) => ((instrument as Initialized | null)?.ensureInitialized
      ? [{ name, synth: instrument as object, ready: () => (instrument as Required<Initialized>).ensureInitialized() }] : [])), deadline);
    if (this.pendingEffectChains.size === 0) return;
    await this.awaitStarts([...this.pendingEffectChains].flatMap(([key, chain]) => {
      const synth = this.instruments.get(key);
      const name = configs.find((c) => c.id === instrumentIdFromKey(key))?.name;
      return synth && name !== undefined ? [{ name, synth, ready: () => chain }] : [];
    }), deadline);
  }

  private async awaitStarts(starts: SynthStart[], deadline: number): Promise<void> {
    if (starts.length === 0) return;
    const inUse = (synth: object): boolean => [...this.instruments.values()].some((instrument) => instrument === synth);
    await awaitSynthStarts(starts.map((start) => ({ ...start, gone: () => !inUse(start.synth) })), deadline,
      () => !this._nativeContext || this._nativeContext.state === 'running');
  }

  /**
   * Load the code of synth types that come on demand. Returns the instruments that can be built now. A type that is not
   * here at the deadline gets its instruments when it arrives, and they join the song then.
   */
  private async withLoadedSynthTypes(configs: InstrumentConfig[], deadline: number, usage?: ReadonlyMap<number, ReadonlySet<number>>): Promise<InstrumentConfig[]> {
    const missing = [...new Set(configs.map((c) => c.synthType))].filter((type) => type && !SynthRegistry.has(type) && SynthRegistry.knows(type));
    if (missing.length === 0) return configs;
    const generation = this.preloadGeneration;
    const arrived = new Set<string>();
    let waiting = true;
    const join = (type: string): void => {
      if (generation !== this.preloadGeneration) return; // another song
      for (const config of configs.filter((c) => c.synthType === type)) {
        for (const channel of this.instanceChannels(config, usage)) {
          const synth = this.getInstrument(config.id, config, channel) as (object & { ensureInitialized?: () => Promise<void> }) | null;
          if (synth) joinWhenReady({ name: config.name, synth, ready: () => synth.ensureInitialized?.(), gone: () => generation !== this.preloadGeneration });
        }
      }
    };
    await awaitSynthStarts(missing.map((type) => ({
      name: configs.filter((c) => c.synthType === type).map((c) => c.name).join(', '),
      synth: synthTypeToken(type),
      ready: async () => {
        await SynthRegistry.ensure(type);
        if (waiting) arrived.add(type);
        else join(type);
      },
      gone: () => generation !== this.preloadGeneration,
    })), deadline, () => true);
    waiting = false;
    return configs.filter((c) => !missing.includes(c.synthType) || arrived.has(c.synthType));
  }

  /** A synth whose load failed does not try again by itself: forget it, so that the next use builds a new one. */
  private dropFailedInstruments(instrumentId?: number): void {
    for (const [key, instrument] of [...this.instruments]) {
      if (hasFailedToStart(instrument) && (instrumentId === undefined || instrumentIdFromKey(key) === instrumentId)) this.disposeInstrumentByKey(key);
    }
  }

  /** A note of the song (it names its tracker channel; a key of the hand does not) for a synth that is not ready yet. */
  private isSongNoteOfLateSynth(channelIndex: number | undefined, instrument: object): boolean {
    return channelIndex !== undefined && channelIndex < ToneEngine.LIVE_VOICE_BASE_CHANNEL && isLateSynth(instrument);
  }

  /**
   * Ensure a single instrument is ready to play.
   * Creates the instrument if needed and waits for WASM/async initialization.
   * Call this before triggerNoteAttack for FurnaceDispatch and other WASM synths.
   */
  public async ensureInstrumentReady(config: InstrumentConfig): Promise<void> {
    config = keyVoiceConfig(config);
    this.dropFailedInstruments(config.id);
    // Lazily-registered synths (all MAME chips) are invisible to the sync
    // SynthRegistry.get inside getInstrument until their loader has run —
    // without this await, a cold-created instrument silently falls back to a
    // plain Tone.js Synth ("Unknown synth type" warning).
    await SynthRegistry.ensure(config.synthType);
    const instrument = this.getInstrument(config.id, config);
    if (instrument && typeof (instrument as any).ensureInitialized === 'function') {
      await (instrument as any).ensureInitialized();
    }
  }

  /**
   * Set master volume
   */
  public setMasterVolume(volumeDb: number): void {
    this._masterVolumeDb = volumeDb;
    // In DJ mode, masterChannel stays muted — store the value but don't apply
    if (!this._djModeActive) {
      this.masterChannel.volume.value = volumeDb;
    }
  }

  /**
   * Set sample bus gain (tracker/MOD/XM sample path: masterInput → amigaFilter)
   * Use to balance samples vs synths. 0 = unity gain (default).
   */
  public setSampleBusGain(db: number): void {
    this._manualSampleGainDb = db;
    this._applyBusGains();
  }

  /**
   * Set synth bus gain (native chip/UADE/DB303 path: synthBus → masterEffectsInput)
   * Use to balance synths vs samples. 0 = unity gain (default).
   */
  public setSynthBusGain(db: number): void {
    this._manualSynthGainDb = db;
    this._applyBusGains();
  }

  /** Apply bus gains: manual setting + auto-gain correction combined */
  private _applyBusGains(): void {
    const sampleDb = this._manualSampleGainDb + this.autoGainSampleCorr;
    const synthDb = this._manualSynthGainDb + this.autoGainSynthCorr;
    this.masterInput.gain.value = Math.pow(10, sampleDb / 20);
    this.pannedStripInput.gain.value = this.masterInput.gain.value;
    this.groupBuses.setStripGain(this.masterInput.gain.value);
    this.synthBus.gain.value = Math.pow(10, synthDb / 20);
    applyChannelSynthLaneGains(this._laneCtx);
  }

  /**
   * Enable/disable automatic bus gain balancing.
   * When enabled, a proportional controller continuously adjusts sample and synth
   * bus gains to equalize their RMS levels. Corrections reset to 0 when disabled.
   */
  public setAutoGain(enabled: boolean): void {
    if (!this.autoGain) {
      this.autoGain = new AutoGainController(
        this.masterInput, this.synthBus,
        (sampleCorr, synthCorr) => {
          this.autoGainSampleCorr = sampleCorr;
          this.autoGainSynthCorr = synthCorr;
          this._applyBusGains();
        }
      );
    }
    this.autoGain.setAutoGain(enabled);
    if (!enabled) {
      this.autoGainSampleCorr = 0;
      this.autoGainSynthCorr = 0;
      this._applyBusGains();
    }
  }

  public getAutoGain(): boolean {
    return this.autoGain?.getAutoGain() ?? false;
  }

  /** Returns current auto-gain corrections in dB (informational, for UI display) */
  public getAutoGainCorrections(): { sample: number; synth: number } {
    return this.autoGain?.getAutoGainCorrections() ?? { sample: 0, synth: 0 };
  }

  /** Enable/disable the master safety limiter. When disabled, the limiter
   *  passes audio through unchanged (ratio set to 1:1). */
  public setMasterLimiterEnabled(enabled: boolean): void {
    this.safetyLimiter.ratio.value = enabled ? SAFETY_LIMITER.ratio : 1;
    this.syncLimiterMakeupCancel();
  }

  /** Set the master limiter threshold in dB (-24 to 0). */
  public setMasterLimiterThreshold(db: number): void {
    this.safetyLimiter.threshold.value = Math.max(-24, Math.min(0, db));
    this.syncLimiterMakeupCancel();
  }

  /** Unity below the threshold at any setting: cancel the compressor's automatic make-up. */
  private syncLimiterMakeupCancel(): void {
    this.safetyLimiterMakeupCancel.gain.value = makeupCancelGain(
      this.safetyLimiter.threshold.value, this.safetyLimiter.ratio.value);
  }

  /** Get current limiter gain reduction in dB (0 = no compression, negative = compressing). */
  public getMasterLimiterReduction(): number {
    return this.safetyLimiter.reduction;
  }

  /**
   * Set master mute
   */
  public setMasterMute(muted: boolean): void {
    this.masterChannel.mute = muted;
  }

  /**
   * Set Amiga audio filter state (E0x command)
   * E00 = filter ON (LED on, softer sound)
   * E01 = filter OFF (LED off, brighter sound)
   */
  public setAmigaFilter(enabled: boolean): void {
    this.amigaFilterEnabled = enabled;
    this.amigaFilter.filterEnabled = enabled;
    this.amigaFilter.ledFilterEnabled = enabled;
  }

  /**
   * Get current Amiga filter state
   */
  public getAmigaFilterEnabled(): boolean {
    return this.amigaFilterEnabled;
  }

  /**
   * One tracker tick of the chip macros of a song's instruments (`instruments` is keyed by instrument id).
   * FurnaceSynth is left out: it runs its macros on a clock of its own.
   */
  public processInstrumentTicks(time: number, instruments: ReadonlyMap<number, unknown>): void {
    this.instruments.forEach((instrument, key) => {
      if (instrument instanceof MAMEBaseSynth && instruments.has(instrumentIdFromKey(key))) instrument.processTick(time);
    });
  }

  /**
   * Set BPM with smooth ramping to prevent audio glitches
   */
  public setBPM(bpm: number): void {
    const transport = Tone.getTransport();
    // Use a tiny ramp (20ms) to prevent clicks/glitches when changing BPM during playback
    if (transport.state === 'started') {
      transport.bpm.rampTo(bpm, 0.02);
    } else {
      transport.bpm.value = bpm;
    }

    // Update all BPM-synced effects (master + per-instrument)
    this.updateBpmSyncedEffects(bpm);

    // Sync BPM to AU plugin bridge if playing
    if (this._isPlaying) {
      try { kontaktBridge.transportSetTempo(bpm); } catch { /* bridge not connected */ }
    }
  }

  /**
   * Get current BPM
   */
  public getBPM(): number {
    return Tone.getTransport().bpm.value;
  }

  /**
   * Set global playback rate multiplier for pitch shifting (affects all sample playback)
   * @param rate - Playback rate multiplier (1.0 = normal, 2.0 = double speed/up one octave, 0.5 = half speed/down one octave)
   */
  public setGlobalPlaybackRate(rate: number): void {
    this.globalPlaybackRate = rate;
  }

  /**
   * Get current global playback rate multiplier
   */
  public getGlobalPlaybackRate(): number {
    return this.globalPlaybackRate;
  }

  private get _laneCtx(): ChannelSynthLaneContext {
    return {
      lanes: this.channelSynthLanes,
      synthBusGain: () => this.synthBus.gain.value,
      createGain: (gain) => new Tone.Gain(gain),
      getLaneDestination: (ch) => getChannelLaneDestination(this._channelCtx, ch),
      synthPitchRate: () => this._synthPitchRate,
      createPitchShift: () => {
        const shift = new DeckKeyLock();
        shift.onLatencyChange = () => this.applyPitchShiftLatency();
        return shift;
      },
    };
  }

  /** Channels that have a native synth lane (test and diagnostics hook). */
  public getChannelSynthLaneChannels(): number[] {
    return [...this.channelSynthLanes.keys()];
  }

  /**
   * Set pitch rate for WASM/native synth bus and every per-channel lane (DJ pitch slider).
   * Rate 1.0 = normal, 2.0 = octave up, 0.5 = octave down. Pitch is shifted
   * time-preserving (Signalsmith Stretch); rate 1 bypasses the shifters.
   */
  public setSynthBusPitchRate(rate: number): void {
    this._synthPitchRate = rate;
    applyPitchShift(this.synthBusPitchShift, rate);
    setChannelSynthLanePitchRate(this._laneCtx, rate);
    this.applyPitchShiftLatency();
  }

  /**
   * Mirror the synth-bus shifter's latency (0 when bypassed) into every channel
   * strip's voice delay and the native-engine input delay, so sample voices,
   * native replayers and shifted synths stay in sync.
   * Also runs when a shifter finishes loading, since it reports latency only then.
   */
  private applyPitchShiftLatency(): void {
    const latency = this.synthBusPitchShift.latencySec();
    setChannelVoiceDelays(this._channelCtx, latency);
    this.nativeVoiceDelay.delayTime.value = Math.min(Math.max(latency + this.mixAlignSec, 0), MAX_VOICE_DELAY_SEC);
  }

  private groupBuses!: MixerGroupBuses;
  /** Delay compensation of audio that passes no channel strip: engines that mix the song themselves, shared synths. */
  private synthBusAlign!: AlignDelay;
  private mixAlignSec = 0;
  /** Strips that go straight to the master while a bus is slower. */
  private directAlign: Tone.Delay | null = null;
  /** The same delay for strips with a pan of their own. */
  private pannedDirectAlign: Tone.Delay | null = null;

  /**
   * Put the mixer's groups, outputs, sends and delay compensation in the graph.
   * With no group and no compensation it adds no node.
   */
  public applyMixerRouting(mixer: AlignableMixer & {
    groups: readonly MixerGroupState[];
    channels: readonly { muted: boolean; soloed: boolean; outputGroup?: number | null }[];
  }): void {
    const align = computeAlignment(mixer, Tone.getContext().sampleRate);
    this.groupBuses.sync(mixer.groups, mixer.channels, anythingSoloed(mixer.channels, mixer.groups), align.groups);
    const retired = align.direct > 0 ? [] : [this.directAlign, this.pannedDirectAlign];
    if (align.direct > 0) {
      this.directAlign ??= new Tone.Delay({ delayTime: 0, maxDelay: MAX_ALIGN_DELAY_SEC }).connect(this.masterInput);
      this.pannedDirectAlign ??= new Tone.Delay({ delayTime: 0, maxDelay: MAX_ALIGN_DELAY_SEC }).connect(this.pannedStripInput);
      for (const delay of [this.directAlign, this.pannedDirectAlign]) delay.delayTime.value = Math.min(align.direct, MAX_ALIGN_DELAY_SEC);
    } else {
      this.directAlign = null;
      this.pannedDirectAlign = null;
    }
    const pannedDirect = this.pannedDirectAlign;
    mixer.channels.forEach((c, ch) => {
      _setChannelAlignment(this._channelCtx, ch, align.channels[ch]);
      _setChannelBaseDestination(this._channelCtx, ch, this.groupBuses.stripInput(c.outputGroup) ?? this.directAlign,
        () => this.groupBuses.pannedInput(c.outputGroup, 'strip') ?? pannedDirect);
    });
    for (const delay of retired) delay?.dispose();
    this.groupBuses.prune(mixer.groups);
    getSendBusManager().setAlignment(align.sends);
    this.synthBusAlign.set(align.mix);
    if (this.mixAlignSec !== align.mix) {
      this.mixAlignSec = align.mix;
      this.applyPitchShiftLatency();
    }
  }

  /** A group bus's input, for channels that reach it outside their strip (isolation slots). */
  public mixerGroupInput(id: number): Tone.Gain | null { return this.groupBuses.input(id); }
  /** The same for a slot with a pan of its own, or the mix it joins without a group. */
  public pannedSlotInput(id: number | null): Tone.Gain { return this.groupBuses.pannedInput(id, 'slot') ?? this.songMix; }
  public mixerGroupLevel(id: number): number { return this.groupBuses.meterLevel(id); }

  /**
   * Set global detune in cents for synth instruments (Wxx effect / DJ slider).
   * Sample-based instruments use playback rate instead; this handles synths that
   * use triggerAttack(note) and need real-time pitch adjustment.
   */
  public setGlobalDetune(cents: number): void {
    this.globalDetuneCents = cents;
    // Apply to all currently active synth voices
    this.applyGlobalDetuneToActiveVoices();
  }

  /**
   * Get current global detune in cents
   */
  public getGlobalDetune(): number {
    return this.globalDetuneCents;
  }

  /**
   * Apply global detune to all currently active synth voices.
   * Iterates activeVoices and sets detune on Tone.js synths that support it.
   */
  private applyGlobalDetuneToActiveVoices(): void {
    this.activeVoices.forEach((voices) => {
      for (const voice of voices) {
        const inst = voice.instrument;
        // Tone.js synths (Synth, FMSynth, MonoSynth, etc.) have a detune signal
        if (!isDevilboxSynth(inst) && (inst as any).detune?.value !== undefined) {
          (inst as any).detune.value = this.globalDetuneCents;
        }
        // PolySynth wraps individual voices — set detune on each
        if ((inst as any).set && (inst as any)._voices) {
          try { (inst as any).set({ detune: this.globalDetuneCents }); } catch { /* not all synths support detune */ }
        }
      }
    });
  }

  /**
   * Start transport (also ensures audio context is running)
   */
  public async start(): Promise<void> {
    // Ensure audio context is running (may have suspended due to inactivity)
    if (Tone.getContext().state === 'suspended') {
      await Tone.start();
    }

    this.endStopTailMute();
    this.endReleaseFades();
    this._isPlaying = true;
    this._notifyNoiseEffectsPlaying(true);
    Tone.getTransport().start();

    // Sync AU plugin transport (safe — no-op if bridge not connected)
    try { kontaktBridge.transportStart(Tone.getTransport().bpm.value); } catch { /* bridge not connected */ }
  }

  /**
   * Stop transport
   */
  public stop(): void {
    // Release all active notes before stopping to prevent hanging notes
    this.releaseAll();
    this._isPlaying = false;
    this._notifyNoiseEffectsPlaying(false);

    // Sync AU plugin transport (safe — no-op if bridge not connected)
    try { kontaktBridge.transportStop(); } catch { /* bridge not connected */ }

    // Clear VU meter trigger levels so meters die instantly on stop
    this.clearChannelTriggerLevels();

    // Kill master effects tails (delay, reverb) by temporarily muting output
    // then restoring after the effect buffers have cleared.
    // Use _masterVolumeDb (not .volume.value) to avoid race condition:
    // if stop() is called twice within 50ms, reading .volume.value captures
    // -Infinity from the first call, permanently silencing the master channel.
    this.masterChannel.volume.value = -Infinity;

    // Restore volume after effects have flushed (delay/reverb tails), or as
    // soon as playback starts again, whichever comes first (see endStopTailMute).
    if (this._stopTailMuteTimer !== null) clearTimeout(this._stopTailMuteTimer);
    this._stopTailMuteTimer = setTimeout(() => this.endStopTailMute(), 50);

    Tone.getTransport().stop();
  }

  /**
   * Mute or unmute the ToneEngine master output for DJ mode.
   *
   * In DJ mode, audio reaches speakers through the DJ mixer's own path to
   * Tone.getDestination(). The ToneEngine's masterChannel also connects to
   * destination. If ANY audio leaks into masterEffectsInput (e.g. instrument
   * effect chains built before overrides were set, or native engine routing
   * edge cases), it would be heard ALONGSIDE the DJ mixer output — creating
   * an audible echo / flanging artifact.
   *
   * Muting masterChannel for the duration of DJ mode eliminates this class
   * of bugs entirely. DJ deck audio flows through the DJ mixer, not through
   * the ToneEngine master chain.
   */
  public setDJMode(active: boolean): void {
    this._djModeActive = active;
    if (active) {
      this.masterChannel.volume.value = -Infinity;
    } else {
      this.masterChannel.volume.value = this._masterVolumeDb;
    }
  }

  /**
   * Ends every pending releaseAll fade at once, so playback that starts inside the 100 ms restore window
   * plays at the instrument's level. Play Song stops the engine and starts again 60 ms later: without this
   * the first notes landed on an instrument still held at -Infinity ("weaker, missing attack").
   */
  private endReleaseFades(): void {
    for (const restore of [...this.releaseRestores.values()]) restore();
  }

  /**
   * End the tail-kill mute that stop() puts on the master channel.
   *
   * The mute exists to cut delay/reverb tails of the playback that just
   * stopped. It must never cover the playback that follows: a restart on a
   * WASM-backed song (Shift on a libopenmpt hybrid song) is stop() followed
   * at once by play(), and row 00 reaches the speakers well inside 50 ms, so a
   * timer-only restore swallowed the attack of the first notes ("I hear like
   * half the snare"). Playback start therefore ends the mute immediately.
   * The master stays muted in DJ mode, where setDJMode owns it.
   */
  private endStopTailMute(): void {
    if (this._stopTailMuteTimer === null) return;
    clearTimeout(this._stopTailMuteTimer);
    this._stopTailMuteTimer = null;
    if (!this._djModeActive) {
      this.masterChannel.volume.value = this._masterVolumeDb;
    }
  }

  /** Notify noise-generating master effects (VinylNoise, Tumult) of playback state. */
  /**
   * Follow the song transport's playing state.
   *
   * The vinyl / Tumult noise layers run only while `_isPlaying`, and only
   * ToneEngine.start()/stop() set it - which the song transport never calls.
   * Every song played with the flag false, so the crackle, hiss and pops were
   * gated off: "the vinyl crackles etc are not audible" (2026-09-30). One
   * subscription covers every place the transport starts or stops.
   */
  private _followTransport(): void {
    void import('../stores/useTransportStore').then(({ useTransportStore }) => {
      let last = useTransportStore.getState().isPlaying;
      const apply = (playing: boolean) => {
        if (playing) { this.endStopTailMute(); this.endReleaseFades(); }
        this._isPlaying = playing;
        this._notifyNoiseEffectsPlaying(playing);
      };
      if (last) apply(true);
      useTransportStore.subscribe((state) => {
        if (state.isPlaying === last) return;
        last = state.isPlaying;
        apply(last);
      });
    }).catch(() => { /* no transport store (tests) */ });
  }

  /** Tell the user when notes make no sound or the audio thread is overloaded (audio/audioHealthMonitor.ts). */
  private _watchAudioHealth(): void {
    const ctx = this._nativeContext;
    if (!ctx) return;
    void import('./audio/audioHealthMonitor').then(({ startAudioHealthMonitor }) => {
      startAudioHealthMonitor(ctx);
    }).catch((e) => { console.warn('[ToneEngine] audio health monitor not started:', e); });
  }

  private _notifyNoiseEffectsPlaying(playing: boolean): void {
    this.masterEffectConfigs.forEach(({ node }) => {
      if (node instanceof VinylNoiseEffect) {
        node.setPlaying(playing);
      } else if (node instanceof TumultEffect) {
        node.setPlaying(playing);
      }
    });
  }

  /**
   * Pause transport
   */
  public pause(): void {
    Tone.getTransport().pause();
  }

  /**
   * Get transport position
   */
  public getPosition(): string {
    return Tone.getTransport().position as string;
  }

  /**
   * Set transport position
   */
  public setPosition(position: string): void {
    Tone.getTransport().position = position;
  }

  /**
   * Return the final output Gain of an instrument's effect chain, if it has
   * been built. Used by the drumpad's dub-bus tap to feed synth-pad audio
   * into the shared dub bus (see DrumPadEngine.attachSynthPadDubSend).
   *
   * Returns `undefined` when:
   *   - The instrument has never been triggered (chain not built yet).
   *   - The composite key doesn't match (wrong channelIndex).
   * Callers should attempt re-attachment on the NEXT trigger rather than retry.
   */
  public getInstrumentChainOutput(instrumentId: number, channelIndex?: number): Tone.Gain | undefined {
    const key = this.getInstrumentKey(instrumentId, channelIndex);
    return this.instrumentEffectChains.get(key)?.output;
  }

  /**
   * Generate composite key for per-channel instrument instances
   */
  /**
   * The synth type actually created for an instrument, by id.
   *
   * `constructor.name` is unusable for this — bundlers minify it — and callers
   * outside the engine need to tell a whole-song replayer from an ordinary
   * synth before they send it a per-cell parameter.
   */
  public getInstrumentSynthType(instrumentId: number, channelIndex?: number): string | undefined {
    const perChannel = channelIndex !== undefined
      ? this.instrumentSynthTypes.get(this.getInstrumentKey(instrumentId, channelIndex))
      : undefined;
    return perChannel ?? this.instrumentSynthTypes.get(this.getInstrumentKey(instrumentId, -1));
  }

  public getInstrumentKey(instrumentId: number, channelIndex?: number): number {
    // Numeric composite key: instrumentId in upper 16 bits, channelIndex in lower 16.
    // Avoids string allocation on every call (~512/sec).
    return (instrumentId << 16) | ((channelIndex ?? -1) & 0xFFFF);
  }

  /** Every live instance of an instrument: the shared one plus one per tracker channel. */
  public instancesOf(instrumentId: number): Array<Tone.ToneAudioNode | DevilboxSynth> {
    const out: Array<Tone.ToneAudioNode | DevilboxSynth> = [];
    this.instruments.forEach((instrument, key) => {
      if (instrumentIdFromKey(key) === instrumentId) out.push(instrument);
    });
    return out;
  }

  /**
   * Live volume change for every instance of an instrument, at the same
   * normalized level InstrumentFactory gives a new instance. Returns the
   * number of instances that took the level.
   */
  public setInstrumentVolume(instrumentId: number, synthType: string, volumeDb: number | undefined): number {
    return setInstrumentVolumeOn(this.instruments, instrumentId, synthType, volumeDb);
  }

  /**
   * The channels a song load creates instances on: each used tracker channel
   * for a per-channel native synth type, else `undefined` (the shared `-1` key).
   */
  private instanceChannels(config: InstrumentConfig, usage?: ReadonlyMap<number, ReadonlySet<number>>): Array<number | undefined> {
    return perChannelInstanceChannels(config.synthType, usage?.get(config.id));
  }

  /**
   * Put the Amiga output stage between an engine and where it was going.
   *
   * Every Amiga 500 filtered Paula's DAC before the jacks, and the in-house
   * replayers hand over that DAC output raw — 48 of their C mixers were
   * surveyed and not one filters. This inserts the stage they are missing
   * WITHOUT changing where the audio ends up, so channel isolation, the dub
   * tap and the stereo separation downstream are untouched.
   *
   * The FIXED ~4.4 kHz stage only. The LED filter is the switchable one and
   * nothing here sends the E0x that switches it.
   *
   * Returns false when the stage could not be inserted, so the caller connects
   * directly rather than dropping the audio on the floor.
   */
  public routeThroughPaulaStage(source: AudioNode, destination: AudioNode): boolean {
    try {
      if (!this.paulaFilter) {
        this.paulaFilter = new AmigaFilter();
        this.paulaFilter.filterEnabled = true;
        this.paulaFilter.ledFilterEnabled = false;
      }
      // `AmigaFilter` keeps SEPARATE input and output gains with the worklet
      // between them. Resolving the node twice and calling one of them
      // "output" wires source -> input and input -> destination, which is a
      // passthrough AROUND the filter — measured, and it cost an attempt.
      const input = getNativeAudioNode(this.paulaFilter.input);
      const output = getNativeAudioNode(this.paulaFilter.output);
      if (!input || !output) return false;
      // One stage serves whichever engine is playing; only one plays at a time.
      try { output.disconnect(); } catch { /* not connected */ }
      source.connect(input);
      output.connect(destination);
      return true;
    } catch (e) {
      console.error('[ToneEngine] Paula output stage could not be inserted:', e);
      return false;
    }
  }

  /**
   * What feeds a Tone.js voice's gain. When the voice node is the channel's
   * own instrument instance, its effect chain output (so instrument effects
   * stay in the strip path); otherwise the voice node itself (per-voice
   * Player/Synth clones, shared instances, or a chain still being built).
   */
  private voiceSource(
    instrumentId: number,
    channelIndex: number,
    voiceNode: Tone.ToneAudioNode,
    owner: Tone.ToneAudioNode | DevilboxSynth,
    config: InstrumentConfig,
    voice: VoiceState,
  ): Tone.ToneAudioNode {
    const key = this.getInstrumentKey(instrumentId, channelIndex);
    const chainOutput = this.instrumentEffectChains.get(key)?.output;
    if (this.instruments.get(key) === voiceNode) return chainOutput ?? voiceNode;
    // Per-voice clone of a shared instance (Sampler/Player): feed the channel's clone chain
    // so instrument effects stay audible on tracker channels.
    if (voiceNode !== owner && !this.instruments.has(key) && config.effects?.some((fx) => fx.enabled)) {
      const input = _cloneChainInput(this._instrFxCtx, key, owner, config.effects);
      voiceNode.connect(input);
      voice.chainInput = input;
      return chainOutput ?? input;
    }
    return voiceNode;
  }

  /**
   * Where an instrument's effect chain output goes. An output override (DJ deck,
   * stem export) wins; a native per-channel instance plays into its channel's
   * synth lane; the shared native instance goes to synthBus; Tone.js instruments
   * on the shared / live-voice keys to masterInput. A Tone.js instrument on a
   * tracker channel never gets a static destination: its chain output feeds its
   * voices' gains (connectChainOutput / voiceSource), i.e. the channel strip.
   */
  private getInstrumentOutputDestination(instrumentId: number, isNativeSynth: boolean, channelIndex = -1): Tone.ToneAudioNode {
    const override = this.instrumentOutputOverrides.get(instrumentId);
    if (override) return override;
    if (!isNativeSynth) return this.masterInput;
    if (channelIndex >= 0 && channelIndex < ToneEngine.LIVE_VOICE_BASE_CHANNEL) {
      return getChannelSynthLane(this._laneCtx, channelIndex).gain;
    }
    return this.synthBus;
  }

  /** The channel half of a composite instrument key; -1 for the shared instance. */
  private channelFromKey(key: number): number {
    const channel = key & 0xFFFF;
    return channel === 0xFFFF ? -1 : channel;
  }

  // Track the last trigger time to ensure strictly increasing times
  private lastTriggerTime: number = 0;

  /**
   * Get a safe time value for scheduling audio events
   * Returns null if audio context is not ready
   * Ensures each returned time is strictly greater than the previous one
   */
  private getSafeTime(time?: number): number | null {
    // Check if audio context is running — use isContextActuallyRunning() which checks BOTH
    // the Tone.js wrapper state AND the native AudioContext state. Tone.js can cache a stale
    // 'running' state after the browser auto-suspends the context (silence timeout, tab focus),
    // causing getSafeTime to return valid times even when audio is actually suspended.
    if (!this.isContextActuallyRunning()) {
      const toneState = Tone.getContext().state;
      const nativeState = this._nativeContext?.state ?? 'unknown';
      console.warn(`[ToneEngine] getSafeTime: context not ready (Tone: '${toneState}', native: '${nativeState}')`);
      return null;
    }

    // Determine base time: use immediate (currentTime) for interactive triggers,
    // or now() (currentTime + lookAhead) for scheduled triggers
    const isInteractive = time === undefined || time === null || isNaN(time) || time <= 0;
    const baseTime = isInteractive ? Tone.immediate() : Tone.now();

    // If time is provided and valid (> 0), use it as base
    // Time of 0 means "play immediately"
    let targetTime: number;
    if (time !== undefined && time !== null && !isNaN(time) && time > 0) {
      // A busy main thread hands a row over late. A drum started in the past has already decayed, so it plays now.
      targetTime = Math.max(time, Tone.immediate());
    } else {
      // Use base time with a tiny offset to ensure it's scheduled properly
      targetTime = baseTime + 0.001;
    }

    // Ensure this time is strictly greater than the last trigger time
    // This prevents "Start time must be strictly greater than previous start time" errors
    if (targetTime <= this.lastTriggerTime) {
      targetTime = this.lastTriggerTime + 0.0005;
    }

    this.lastTriggerTime = targetTime;
    return targetTime;
  }

  /**
   * Get an immediate time value for user interactions (keyboard/MIDI)
   * Bypasses the lookAhead buffer for instant response
   */
  private getImmediateTime(): number {
    const immediate = Tone.immediate();
    
    // Still ensure strictly increasing times to avoid Web Audio API warnings
    let targetTime = immediate;
    if (targetTime <= this.lastTriggerTime) {
      targetTime = this.lastTriggerTime + 0.0001; // Smaller increment for immediate triggers
    }
    
    this.lastTriggerTime = targetTime;
    return targetTime;
  }

  /**
   * Create or get instrument (per-channel to avoid automation conflicts)
   */
  public getInstrument(instrumentId: number, config: InstrumentConfig, channelIndex?: number): Tone.ToneAudioNode | DevilboxSynth | null {
    config = keyVoiceConfig(config);
    // Ensure Tone.js context matches our native context — prevents cross-context
    // AudioNode errors when creating instruments after libopenmpt/UADE playback
    if (this._nativeContext && Tone.getContext().rawContext !== this._nativeContext) {
      Tone.setContext(this._toneContext ?? this._nativeContext);
    }

    // CRITICAL FIX: Many synth types don't need per-channel instances
    // They're already polyphonic and don't have per-channel automation
    // Creating new instances causes them to reload samples/ROMs/WASM, causing silence and performance issues
    const isMAME = config.synthType?.startsWith('MAME') || config.synthType === 'CZ101' || config.synthType === 'CEM3394' || config.synthType === 'SCSP';
    const isFurnace = config.synthType?.startsWith('Furnace') || config.synthType === 'Furnace';
    const isBuzzmachine = config.synthType?.startsWith('Buzz') || config.synthType === 'Buzzmachine';
    const isWAM = config.synthType?.startsWith('WAM');
    const isWASMSynth = [
      // AudioWorklet WASM synths — use shared instances (one per instrument ID)
      // to avoid exhausting fixed player-handle pools across channels.
      'TB303', 'Buzz3o3', 'V2', 'V2Speech', 'Sam', 'Narrator', 'DECtalk', 'PinkTrombone', 'DubSiren', 'SpaceLaser', 'Synare', 'WAM',
      'TR808', 'TR909',
      'SonicArrangerSynth', 'InStereo2Synth', 'InStereo1Synth', 'JamCrackerSynth', 'MaxTraxSynth', 'PreTrackerSynth', 'FuturePlayerSynth',
      'SoundMonSynth', 'SidMonSynth', 'SidMon2Synth', 'SidMon1Synth',
      'DigMugSynth', 'JxsSynth', 'ProTrekkrSynth', 'DeltaMusic1Synth', 'DeltaMusic2Synth',
      'DeltaMusic1WasmSynth', 'DeltaMusic2WasmSynth', 'DigMugWasmSynth', 'InStereo2WasmSynth', 'SonicArrangerWasmSynth',
      'InStereo1WasmSynth', 'JxsWasmSynth', 'DavidWhittakerWasmSynth', 'FutureComposerWasmSynth',
      'FCSynth', 'TFMXSynth', 'MusicLineSynth', 'SymphonieSynth', 'SunVoxSynth',
      'FredSynth', 'HippelCoSoSynth', 'RobHubbardSynth', 'SteveTurnerSynth', 'HippelStSynth', 'MedleySynth', 'AProSysSynth', 'SynTrackerSynth', 'LMESynth', 'GlueMonSynth', 'MajorTomSynth', 'RonKlarenWasmSynth', 'StartrekkerAMSynth',
      'OctaMEDSynth', 'DavidWhittakerSynth', 'SunTronicSynth',
      'HivelySynth', 'KlysSynth', 'MAMEVASynth', 'UADESynth', 'UADEEditableSynth',
      'WaveSabreSynth', 'OidosSynth', 'TunefishSynth', 'SunVoxModular', 'VoodooWasmSynth', 'MusicMakerSynth', 'MusicAssemblerSynth', 'T0astWasmSynth', 'BeRoTrackerWasmSynth', 'RobHubbardSTSynth',
      // Zynthian WASM synths — shared instances
      'MdaEPiano', 'MdaJX10', 'MdaDX10', 'Braids', 'Plaits', 'Elements', 'Rings', 'Lace', 'VibeHost', 'Tulle', 'Bass303', 'DfdAcid', 'MiniTone303', 'Atek303', 'UpRoughTing', 'LemusMs20', 'Chordism', 'Monk', 'Fm1Amb', 'Fm1Dub', 'Dubplate', 'KWasub', 'LoafBreaker', 'Amsynth', 'RaffoSynth', 'CalfMono',
      'SetBfree', 'SynthV1', 'TalNoizeMaker', 'Aeolus', 'FluidSynth', 'Sfizz',
      'ZynAddSubFX', 'Monique', 'VL1',
      'LemusSH101', 'LemusTB303',
      'DX7', 'OPL3', 'OpenWurli', 'ReRebirth303', 'ReRebirth808', 'ReRebirth909',
    ].includes(config.synthType || '') || SynthRegistry.packageOf(config.synthType) !== undefined;
    const isVSTBridge = !isWASMSynth && typeof config.synthType === 'string' && SYNTH_REGISTRY.has(config.synthType);
    // Standalone native synths get one instance per tracker channel so the
    // channel strip reaches them (see perChannelNativeSynths.ts). Preview and
    // live-voice channels keep the shared -1 instance.
    const isLiveVoiceChannel = channelIndex !== undefined && channelIndex >= ToneEngine.LIVE_VOICE_BASE_CHANNEL;
    const isTrackerChannel = channelIndex !== undefined && channelIndex >= 0 && channelIndex < 100;
    const isPerChannelNative = isTrackerChannel && isPerChannelNativeSynthType(config.synthType);
    const isSharedType = !isPerChannelNative && (config.synthType === 'Sampler' || config.synthType === 'Player' || config.synthType === 'SunVoxSynth' || isMAME || isFurnace || isBuzzmachine || isWASMSynth || isWAM || isVSTBridge);
    const key = isSharedType
      ? this.getInstrumentKey(instrumentId, sharedKeyChannel(config))  // Use shared instance
      : this.getInstrumentKey(instrumentId, channelIndex);
    if (config.synthType === 'SuperCollider') {
      console.log('[SC:ToneEngine] getInstrument — id:', instrumentId, 'channelIndex:', channelIndex, 'isSharedType:', isSharedType, 'key:', key, 'hasCached:', this.instruments.has(key));
    }

    // Check if instrument already exists for this channel
    if (this.instruments.has(key)) {
      const cached = this.instruments.get(key);
      // Diagnostic: warn if cached instrument type doesn't match requested config
      // Use instrumentSynthTypes map (not constructor.name which gets minified by bundlers)
      const storedType = this.instrumentSynthTypes.get(key);
      if (config.synthType && storedType && storedType !== config.synthType && storedType !== 'Player') {
        console.warn(`[ToneEngine] STALE INSTRUMENT: key=${key} stored as ${storedType} but config wants ${config.synthType} — disposing and recreating`);
        // Dispose the stale instrument immediately and create a new one
        this.disposeInstrumentByKey(key);
        // Continue to create new instrument below
      } else {
        // FP/JC singleton synths: always update the instrument pointer from config
        // before returning, since all instrument IDs share the same synth instance.
        if (cached && config.synthType === 'FuturePlayerSynth') {
          const fpPtr = config.metadata?.fpInstrPtr;
          if (typeof fpPtr === 'number' && fpPtr > 0) {
            (cached as any).set('instrumentPtr', fpPtr);
          }
        } else if (cached && hasWholeSongKeyboard(config.synthType)) {
          aimWholeSongKeyboard(cached as unknown as WholeSongKeyboardSynth, config);
        } else if (cached && config.synthType === 'JamCrackerSynth') {
          const jcIdx = typeof config.id === 'number' ? config.id - 1 : 0;
          (cached as any).set('instrumentIndex', jcIdx);
        }
        _wakeEffectChain(this.instrumentEffectChains, key);
        // Type matches, return cached instrument
        return cached ?? null;
      }
    }

    // PERFORMANCE FIX: Check for shared/legacy instrument before creating new one
    // Preload creates instruments with key ${id}--1, but playback uses ${id}-${channel}
    // Reuse the shared instance instead of creating expensive new synths per channel
    // BUT: Don't reuse for live voice channels (100+) - those need separate instances for polyphony
    // BUT: Don't reuse a Tone-built instrument on a tracker channel: the shared instance also plays into
    //       masterInput past the channel strip, so channel volume and a cut on the voice never silence it,
    //       and pitch effects need one monophonic instance per channel.
    const legacyKey = this.getInstrumentKey(instrumentId, -1);
    const legacy = isTrackerChannel && isPerChannelNative ? undefined : this.instruments.get(legacyKey);
    if (!isSharedType && !isLiveVoiceChannel && legacy) {
      // Verify the stored type matches what's requested — if not, dispose the stale instance
      const storedLegacyType = this.instrumentSynthTypes.get(legacyKey);
      if (config.synthType && storedLegacyType && storedLegacyType !== config.synthType) {
        console.warn(`[ToneEngine] STALE LEGACY INSTRUMENT: key=${legacyKey} stored as ${storedLegacyType} but config wants ${config.synthType} — disposing and recreating`);
        this.disposeInstrumentByKey(legacyKey);
      } else if (!isTrackerChannel || isDevilboxSynth(legacy)) {
        return legacy;
      }
    }

    // Singleton WASM engine synths: FuturePlayer and JamCracker engines are singletons.
    // Reuse any existing instance of the same synthType (just update the instrument pointer/index).
    // This avoids creating disconnected synth instances that can't route audio.
    if (config.synthType === 'FuturePlayerSynth' || config.synthType === 'JamCrackerSynth' || hasWholeSongKeyboard(config.synthType)) {
      for (const [existingKey, existingSynth] of this.instruments) {
        const storedType = this.instrumentSynthTypes.get(existingKey);
        if (storedType === config.synthType && existingSynth) {
          // Update the instrument pointer/index for the new instrument
          if (config.synthType === 'FuturePlayerSynth') {
            const fpPtr = config.metadata?.fpInstrPtr;
            if (typeof fpPtr === 'number' && fpPtr > 0) {
              (existingSynth as any).set('instrumentPtr', fpPtr);
            }
          } else if (hasWholeSongKeyboard(config.synthType)) {
            aimWholeSongKeyboard(existingSynth as unknown as WholeSongKeyboardSynth, config);
          } else if (config.synthType === 'JamCrackerSynth') {
            const jcIdx = typeof config.id === 'number' ? config.id - 1 : 0;
            (existingSynth as any).set('instrumentIndex', jcIdx);
          }
          // Cache under the new key so future lookups find it
          this.instruments.set(key, existingSynth);
          this.instrumentSynthTypes.set(key, config.synthType);
          return existingSynth;
        }
      }
    }

    // OPL3 singleton: one WASM instance handles all 18 voices via register addressing.
    // Set the channel FIRST (for channel-addressed patch routing), then update the patch.
    if (config.synthType === 'OPL3') {
      for (const [existingKey, existingSynth] of this.instruments) {
        const storedType = this.instrumentSynthTypes.get(existingKey);
        if (storedType === 'OPL3' && existingSynth) {
          // Set channel before patch so chSetPatch goes to the right voice
          if (channelIndex !== undefined && existingSynth instanceof OPL3Synth) {
            existingSynth.setChannel(channelIndex % 18);
          }
          const opl = config.opl3;
          if (opl) {
            (existingSynth as any).applyPatch?.(opl);
          }
          this.instruments.set(key, existingSynth);
          this.instrumentSynthTypes.set(key, 'OPL3');
          return existingSynth;
        }
      }
    }

    // Create new instrument based on config
    let instrument: Tone.ToneAudioNode | DevilboxSynth | null = null;
    
    switch (config.synthType) {
      // The Tone core synths: options, voice class, modulation rig and volume all come from toneSynthKnobs, the same
      // builder the registry and the live update path use.
      case 'Synth': {
        const synthPolyphony = this.currentPerformanceQuality === 'high' ? 16 :
                               this.currentPerformanceQuality === 'medium' ? 8 : 4;
        // Tracker channels get a MonoSynth: the engine drives its frequency directly (arpeggio, portamento, vibrato).
        instrument = createToneSynthNode('Synth', config, { monophonic: isTrackerChannel, polyphony: synthPolyphony });
        break;
      }

      case 'MonoSynth':
        instrument = createToneSynthNode('MonoSynth', config);
        break;

      case 'DuoSynth':
        instrument = createToneSynthNode('DuoSynth', config);
        break;

      case 'FMSynth': {
        const fmPolyphony = this.currentPerformanceQuality === 'high' ? 16 :
                            this.currentPerformanceQuality === 'medium' ? 6 : 3;
        instrument = createToneSynthNode('FMSynth', config, { monophonic: isTrackerChannel, polyphony: fmPolyphony });
        break;
      }

      case 'ToneAM': {
        const amPolyphony = this.currentPerformanceQuality === 'high' ? 16 :
                            this.currentPerformanceQuality === 'medium' ? 8 : 4;
        instrument = createToneSynthNode('ToneAM', config, { monophonic: isTrackerChannel, polyphony: amPolyphony });
        break;
      }

      case 'PluckSynth': {
        // The registry's plain PluckSynth, one per tracker channel. A Tone.PolySynth of PluckSynth voices never frees
        // a voice (PluckSynth fires no onsilence), so it went silent after maxPolyphony notes.
        instrument = InstrumentFactory.createInstrument(config);
        break;
      }

      case 'MetalSynth':
      case 'MembraneSynth':
      case 'NoiseSynth':
        // Use SynthRegistry (proper Tone.MetalSynth/MembraneSynth/NoiseSynth)
        instrument = InstrumentFactory.createInstrument(config);
        break;

      case 'TB303':
        // Always use InstrumentFactory which now uses JC303 WASM engine
        instrument = InstrumentFactory.createInstrument(config);
        break;

      case 'Sampler': {
        // Sample-based instrument - loads a sample URL and pitches it
        // sample.url (new standard) takes priority over parameters.sampleUrl (legacy)
        // to match SampleEditor's display priority and ensure preset changes take effect
        let sampleUrl = (config.sample?.url || config.parameters?.sampleUrl) as string | undefined;
        // CRITICAL FIX: Use the actual base note from the sample config, not hardcoded C4
        // Strip dash from tracker-style notes (C-4 → C4) for Tone.js compatibility
        const rawBaseNote = config.sample?.baseNote || DEFAULT_SAMPLE_BASE_NOTE;
        const baseNote = rawBaseNote.replace('-', '');
        const hasLoop = config.sample?.loop === true;

        // Check if we have an edited buffer stored (takes priority over URL)
        const storedBuffer = config.sample?.audioBuffer;

        // Detect potentially stale blob URLs — blob URLs don't survive page
        // refreshes. But if audioBuffer exists alongside the blob URL, the URL
        // was likely created this session (e.g., baked chord) and is still valid.
        // A baked instrument's prints are blobs of this session too: saving and loading drop them (bakedPrint.ts).
        if (sampleUrl && sampleUrl.startsWith('blob:') && !storedBuffer && !config.metadata?.preservedSynth) {
          console.warn(`[ToneEngine] Sampler ${instrumentId} has stale blob URL (won't survive page refresh). Re-import the module to fix.`);
          sampleUrl = undefined; // Clear invalid URL
        }

        // Prepend BASE_URL for relative paths (handles /DEViLBOX/ prefix in production)
        if (sampleUrl) {
          sampleUrl = normalizeUrl(sampleUrl);
        }

        // If we have a stored edited buffer, use that instead of URL
        // Note: audioBuffer can be ArrayBuffer, Uint8Array, or base64 string (from persistence)
        // Guard: after JSON deserialization, ArrayBuffer becomes {} — reject non-buffer objects
        // Also reject empty buffers (byteLength === 0) from OpenMPT empty samples — cause EncodingError
        const isValidBuffer = (storedBuffer instanceof ArrayBuffer && storedBuffer.byteLength > 0) ||
          ((storedBuffer as unknown) instanceof Uint8Array && (storedBuffer as unknown as Uint8Array).byteLength > 0) ||
          typeof storedBuffer === 'string';
        if (storedBuffer && isValidBuffer) {
          // Convert base64 string to ArrayBuffer if needed
          let bufferToUse: ArrayBuffer | Uint8Array | null = storedBuffer;
          if (typeof storedBuffer === 'string') {
            try {
              // Base64 decode
              const binaryString = atob(storedBuffer);
              const bytes = new Uint8Array(binaryString.length);
              for (let i = 0; i < binaryString.length; i++) {
                bytes[i] = binaryString.charCodeAt(i);
              }
              bufferToUse = bytes.buffer;
            } catch {
              console.warn(`[ToneEngine] Sampler ${instrumentId}: audioBuffer is string but not valid base64, skipping`);
              bufferToUse = null;
            }
          }

          if (bufferToUse) {
            const usePeriodPlayback = config.metadata?.modPlayback?.usePeriodPlayback;

            if (usePeriodPlayback || hasLoop) {
              instrument = new Tone.Player({
                loop: hasLoop,
                volume: getNormalizedVolume('Player', config.volume),
              });
              this.instrumentSynthTypes.set(key, 'Player');

              const bufferForDecode = bufferToUse;
              const playerRef = instrument as Tone.Player;
              const loadPromise = (async () => {
                try {
                  const audioBuffer = await this.decodeAudioData(bufferForDecode);
                  playerRef.buffer = new Tone.ToneAudioBuffer(audioBuffer);
                  
                  if (hasLoop) applyLoopToPlayer(playerRef, config.sample, audioBuffer);
                  
                  this.decodedAudioBuffers.set(instrumentId, audioBuffer);
                } catch (err) {
                  // Raw Amiga/module PCM fails decodeAudioData — expected for tracker samples
                  console.warn(`[ToneEngine] Sampler ${instrumentId} could not decode audio buffer (raw PCM?):`, (err as Error)?.message ?? err);
                  // Fallback: try loading from data URL (e.g. WAV-wrapped PCM from createSamplerInstrument)
                  if (sampleUrl) {
                    playerRef.load(sampleUrl).catch(e => console.warn(`[ToneEngine] URL fallback also failed for Sampler ${instrumentId}:`, e));
                  }
                }
              })();
              this.instrumentLoadingPromises.set(key, loadPromise);
            } else {
              // Standard style: Use Tone.Sampler for polyphonic keyboard/MIDI play
              instrument = new Tone.Sampler({
                volume: getNormalizedVolume('Sampler', config.volume),
              });
              this.instrumentSynthTypes.set(key, 'Sampler');

              const bufferForDecode = bufferToUse;
              const samplerRef = instrument as Tone.Sampler;
              const loadPromise = (async () => {
                try {
                  const audioBuffer = await this.decodeAudioData(bufferForDecode);
                  const toneBuffer = new Tone.ToneAudioBuffer(audioBuffer);
                  samplerRef.add(baseNote as Tone.Unit.Note, toneBuffer);
                  this.decodedAudioBuffers.set(instrumentId, audioBuffer);
                } catch (err) {
                  // Raw Amiga/module PCM fails decodeAudioData — expected for tracker samples
                  console.warn(`[ToneEngine] Sampler ${instrumentId} could not decode audio buffer (raw PCM?):`, (err as Error)?.message ?? err);
                  // Fallback: try loading from data URL (e.g. WAV-wrapped PCM from createSamplerInstrument)
                  if (sampleUrl) {
                    samplerRef.add(baseNote as Tone.Unit.Note, sampleUrl);
                  }
                }
              })();
              this.instrumentLoadingPromises.set(key, loadPromise);
            }
          }
        }

        // If no instrument created from stored buffer, try URL. Pro Bake has one print per note and no single URL.
        const multiMap = Object.keys(config.sample?.multiMap ?? {}).length > 0 ? config.sample?.multiMap : undefined;
        if (!instrument && (sampleUrl || multiMap)) {
          const usePeriodPlayback = config.metadata?.modPlayback?.usePeriodPlayback;

          if (sampleUrl && (usePeriodPlayback || hasLoop)) {
            const playerRef = new Tone.Player({
              url: sampleUrl,
              loop: hasLoop,
              volume: getNormalizedVolume('Player', config.volume),
              onload: () => {
                // The decoded sample, read before a ping-pong loop swaps the Player's buffer for its unrolled one.
                const audioBuffer = playerRef.buffer.get();
                if (audioBuffer) {
                  if (hasLoop) applyLoopToPlayer(playerRef, config.sample, audioBuffer);
                  this.decodedAudioBuffers.set(instrumentId, audioBuffer);
                }
              },
              onerror: (err: Error) => {
                console.error(`[ToneEngine] Player ${instrumentId} failed to load sample:`, err);
              },
            });
            instrument = playerRef;
            this.instrumentSynthTypes.set(key, 'Player');
          } else {
            // Use multi-map if available, otherwise single sample
            const urls: Record<string, string> = multiMap ?? (sampleUrl ? { [baseNote]: sampleUrl } : {});

            const sampleBad = new Set<number>();
            instrument = new Tone.Sampler({
              urls,
              volume: getNormalizedVolume('Sampler', config.volume),
              onerror: (err: Error) => {
                sampleBad.add(instrumentId);
                console.warn(`[ToneEngine] Sampler ${instrumentId} "${config.name ?? '?'}" has unusable audio data — skipping (${(err as Error)?.message ?? err})`);
              },
            });
            this.instrumentSynthTypes.set(key, 'Sampler');
            // Tone.Sampler has no onload callback with direct AudioBuffer access.
            // Fetch+decode the primary URL separately so TrackerReplayer's period-based
            // playback path can find it in decodedAudioBuffers after .dbx reload.
            if (sampleUrl) {
              const primaryUrl = sampleUrl;
              const loadPromise = (async () => {
                try {
                  const response = await fetch(primaryUrl);
                  const arrayBuffer = await response.arrayBuffer();
                  const audioBuffer = await this.decodeAudioData(arrayBuffer);
                  this.decodedAudioBuffers.set(instrumentId, audioBuffer);
                } catch (err) {
                  // If Tone.Sampler already reported this one as bad, don't double-log.
                  if (!sampleBad.has(instrumentId)) {
                    console.warn(`[ToneEngine] Sampler ${instrumentId} "${config.name ?? '?'}" URL decode failed — skipping (${(err as Error)?.message ?? err})`);
                  }
                }
              })();
              this.instrumentLoadingPromises.set(key, loadPromise);
            }
          }
        }

        // If still no instrument created, create empty sampler (will be silent)
        if (!instrument) {
          console.debug(`[ToneEngine] Sampler ${instrumentId} has no valid sample source`);
          instrument = new Tone.Sampler({
            volume: getNormalizedVolume('Sampler', config.volume),
          });
          this.instrumentSynthTypes.set(key, 'EmptySampler');
        }
        break;
      }

      case 'Player': {
        // One-shot player (doesn't pitch)
        const playerUrl = config.parameters?.sampleUrl as string | undefined;

        if (playerUrl) {
          instrument = new Tone.Player({
            url: playerUrl,
            volume: getNormalizedVolume('Player', config.volume),
            onload: () => {
            },
            onerror: (err: Error) => {
              console.error(`[ToneEngine] Player ${instrumentId} failed to load sample:`, err);
            },
          });
        } else {
          instrument = new Tone.Player({
            volume: getNormalizedVolume('Player', config.volume),
          });
        }
        break;
      }

      case 'GranularSynth': {
        // Granular synthesis from sample
        const granularUrl = (config.granular?.sampleUrl || config.parameters?.sampleUrl) as string | undefined;
        const granularConfig = config.granular;

        if (granularUrl) {
          instrument = new Tone.GrainPlayer({
            url: granularUrl,
            grainSize: (granularConfig?.grainSize || 100) / 1000, // ms to seconds
            overlap: (granularConfig?.grainOverlap || 50) / 100, // percentage to ratio
            playbackRate: granularConfig?.playbackRate || 1,
            detune: granularConfig?.detune || 0,
            reverse: granularConfig?.reverse || false,
            loop: true,
            volume: getNormalizedVolume('GranularSynth', config.volume),
            onload: () => {
            },
            onerror: (err: Error) => {
              console.error(`[ToneEngine] GranularSynth ${instrumentId} failed to load sample:`, err);
            },
          });
        } else {
          instrument = new Tone.GrainPlayer({
            grainSize: 0.1,
            overlap: 0.5,
            loop: true,
            volume: getNormalizedVolume('GranularSynth', config.volume),
          });
        }
        break;
      }

      // New synths - use InstrumentFactory for complex synths
      // For tracker channels, PolySynth/SuperSaw create MonoSynth for pitch effects
      case 'PolySynth': {
        // The Synth family's creation path: top-level oscillator / envelope / filter / octave, a MonoSynth on tracker channels.
        instrument = isTrackerChannel
          ? createToneSynthNode(toneVoiceTypeOf(config), config, { monophonic: true })
          : InstrumentFactory.createInstrument(config);
        break;
      }
      case 'SuperSaw': {
        instrument = isTrackerChannel ? createSuperSawMono(config) : InstrumentFactory.createInstrument(config);
        break;
      }
      case 'Organ':
      case 'DrumMachine':
      case 'TR808':
      case 'TR909':
      case 'ChipSynth':
      case 'PWMSynth':
      case 'StringMachine':
      case 'FormantSynth':
      case 'Wavetable':
      case 'WobbleBass':
      case 'Furnace':
      // Furnace chip-specific synth types - all use FurnaceSynth with different chip IDs
      // FM Synthesis Chips -- falls through
      case 'FurnaceOPN':
      case 'FurnaceOPM':
      case 'FurnaceOPL':
      case 'FurnaceOPLL':
      case 'FurnaceOPZ':
      case 'FurnaceOPNA':
      case 'FurnaceOPNB':
      case 'FurnaceOPL4':
      case 'FurnaceY8950':
      case 'FurnaceESFM':
      // Console PSG Chips -- falls through
      case 'FurnaceNES':
      case 'FurnaceGB':
      case 'FurnacePSG':
      case 'FurnacePCE':
      case 'FurnaceSNES':
      case 'FurnaceVB':
      case 'FurnaceLynx':
      case 'FurnaceSWAN':
      // NES Expansion Audio -- falls through
      case 'FurnaceVRC6':
      case 'FurnaceVRC7':
      case 'FurnaceN163':
      case 'FurnaceFDS':
      case 'FurnaceMMC5':
      // Computer Chips -- falls through
      case 'FurnaceC64':
      case 'FurnaceSID6581':
      case 'FurnaceSID8580':
      case 'FurnaceAY':
      case 'FurnaceVIC':
      case 'FurnaceSAA':
      case 'FurnaceTED':
      case 'FurnaceVERA':
      // Arcade PCM Chips -- falls through
      case 'FurnaceSEGAPCM':
      case 'FurnaceQSOUND':
      case 'FurnaceES5506':
      case 'FurnaceRF5C68':
      case 'FurnaceC140':
      case 'FurnaceK007232':
      case 'FurnaceK053260':
      case 'FurnaceGA20':
      case 'FurnaceOKI':
      case 'FurnaceYMZ280B':
      // Wavetable Chips -- falls through
      case 'FurnaceSCC':
      case 'FurnaceX1_010':
      case 'FurnaceBUBBLE':
      // Other -- falls through
      case 'FurnaceTIA':
      case 'FurnaceSM8521':
      case 'FurnaceT6W28':
      case 'FurnaceSUPERVISION':
      case 'FurnaceUPD1771':
      case 'FurnaceOPN2203':
      case 'FurnaceOPNBB':
      case 'FurnaceAY8930':
      case 'FurnaceNDS':
      case 'FurnaceGBA':
      case 'FurnacePOKEMINI':
      case 'FurnaceNAMCO':
      case 'FurnacePET':
      case 'FurnacePOKEY':
      case 'FurnaceMSM6258':
      case 'FurnaceMSM5232':
      case 'FurnaceMULTIPCM':
      case 'FurnaceAMIGA':
      case 'FurnacePCSPKR':
      case 'FurnacePONG':
      case 'FurnacePV1000':
      case 'FurnaceDAVE':
      case 'FurnaceSU':
      case 'FurnacePOWERNOISE':
      case 'FurnaceZXBEEPER':
      case 'FurnaceSCVTONE':
      case 'FurnacePCMDAC':
      case 'DrumKit':
      case 'ChiptuneModule':
      // MAME-based Synths -- falls through
      case 'MAMEVFX':
      case 'MAMEDOC':
      case 'MAMERSA':
      case 'MAMESWP30':
      case 'CZ101':
      case 'CEM3394':
      case 'SCSP':
      // MAME Per-Chip WASM Synths -- falls through
      case 'MAMEASC':
      case 'MAMEAstrocade':
      case 'MAMEC352':
      case 'MAMEES5503':
      case 'MAMEICS2115':
      case 'MAMEK054539':
      case 'MAMEMEA8000':
      case 'MAMEMSM5232':
      case 'MAMERF5C400':
      case 'MAMESN76477':
      case 'MAMESNKWave':
      case 'MAMESP0250':
      case 'MAMETIA':
      case 'MAMETMS36XX':
      case 'MAMETMS5220':
      case 'MAMETR707':
      case 'MAMEUPD931':
      case 'MAMEUPD933':
      case 'MAMEVotrax':
      case 'MAMEYMF271':
      case 'MAMEYMOPQ':
      case 'MAMEVASynth':
      case 'MAMECMI':
      case 'MAMEFZPCM':
      case 'MAMEPS1SPU':
      case 'MAMEMultiPCM':
      case 'MAMEZSG2':
      case 'MAMEKS0164':
      case 'MAMESWP00':
      case 'MAMESWP20':
      case 'MAMERolandGP':
      case 'MAMES14001A':
      case 'MAMEVLM5030':
      case 'MAMEHC55516':
      // Buzzmachine Generators (WASM-emulated Buzz synths) -- falls through
      case 'BuzzDTMF':
      case 'BuzzFreqBomb':
      case 'BuzzKick':
      case 'BuzzKickXP':
      case 'BuzzNoise':
      case 'BuzzTrilok':
      case 'Buzz4FM2F':
      case 'BuzzDynamite6':
      case 'BuzzM3':
      case 'Buzz3o3':
      case 'DubSiren':
      case 'SpaceLaser':
      case 'V2':
      case 'V2Speech':
      case 'Sam':
      case 'Narrator':
      case 'DECtalk':
      case 'PinkTrombone':
      case 'Synare':
      case 'WAM':
      case 'Buzzmachine':
      // WASM song players (full-module playback via AudioWorklet)
      case 'SawteethSynth': // keyboard preview voice; the song still plays on the whole-song engine
      case 'HivelySynth':
      case 'UADESynth':
      case 'UADEEditableSynth':
      case 'SymphonieSynth':
      case 'MusicLineSynth':
      case 'JamCrackerSynth':
      case 'FuturePlayerSynth':
      // Klystrack chiptune synth
      case 'KlysSynth':
      // UADE format-specific synths (per-note WASM synthesis)
      case 'SoundMonSynth':
      case 'SidMonSynth':
      case 'SidMon2Synth':
      case 'DigMugSynth':
      case 'JxsSynth':
      case 'ProTrekkrSynth':
      case 'FCSynth':
      case 'FredSynth':
      case 'TFMXSynth':
      case 'OctaMEDSynth':
      case 'SidMon1Synth':
      case 'HippelCoSoSynth':
      case 'RobHubbardSynth':
      case 'HippelStSynth':
      case 'MedleySynth':
      case 'AProSysSynth':
      case 'SynTrackerSynth':
      case 'LMESynth':
      case 'GlueMonSynth':
      case 'MajorTomSynth':
      case 'SteveTurnerSynth':
      case 'DavidWhittakerSynth':
      case 'SonicArrangerSynth':
      case 'InStereo2Synth':
      case 'InStereo1Synth':
      case 'StartrekkerAMSynth':
      case 'DeltaMusic1Synth':
      case 'DeltaMusic2Synth':
      // Preset-bank instruments: the per-format keyboard voice plus the bank params (InstrumentFactory)
      case 'DeltaMusic1WasmSynth':
      case 'DeltaMusic2WasmSynth':
      case 'DigMugWasmSynth':
      case 'InStereo2WasmSynth':
      case 'SonicArrangerWasmSynth':
      // Picker replayer types with a per-note format voice (InstrumentFactory)
      case 'InStereo1WasmSynth':
      case 'JxsWasmSynth':
      case 'DavidWhittakerWasmSynth':
      case 'FutureComposerWasmSynth':
      case 'ActionamicsWasmSynth':
      case 'SoundMonWasmSynth':
      // SunTronic V1.3 native wavetable voice (pure-JS render, no WASM pool)
      case 'SunTronicSynth':
      // SunVox WASM patch player / modular editor
      case 'SunVoxSynth':
      case 'SunVoxModular':
      // Demoscene synths
      case 'WaveSabreSynth':
      case 'OidosSynth':
      case 'TunefishSynth': {
        instrument = InstrumentFactory.createInstrument(config);
        break;
      }

      // Zynthian community synth ports
      case 'MdaEPiano':
      case 'MdaJX10':
      case 'MdaDX10':
      case 'Braids':
      case 'Plaits':
      case 'Elements':
      case 'Rings':
      case 'Lace':
      case 'VibeHost':
      case 'Tulle':
      case 'Bass303':
      case 'DfdAcid':
      case 'MiniTone303':
      case 'Atek303':
      case 'UpRoughTing':
      case 'LemusMs20':
      case 'Chordism':
      case 'Monk':
      case 'Fm1Amb':
      case 'Fm1Dub':
      case 'Dubplate':
      case 'KWasub':
      case 'LoafBreaker':
      case 'Amsynth':
      case 'RaffoSynth':
      case 'CalfMono':
      case 'SetBfree':
      case 'SynthV1':
      case 'TalNoizeMaker':
      case 'Aeolus':
      case 'FluidSynth':
      case 'Sfizz':
      case 'ZynAddSubFX':
      case 'Monique':
      case 'LemusSH101':
      case 'LemusTB303':
      case 'VL1': {
        instrument = InstrumentFactory.createInstrument(config);
        if (instrument && config.synthType === 'FluidSynth' && isDevilboxSynth(instrument)) {
          // Song-wide reverb/chorus of the shared FluidSynth worklet; the dry signal goes per channel.
          const busNode = getNativeAudioNode(this.synthBus as unknown as Record<string, unknown>);
          if (busNode) FluidSynthHost.peek(instrument.output.context)?.connectFxReturn(busNode);
        }
        if (instrument) {
          console.log('[ToneEngine] Zynthian synth created:', config.synthType,
            'isDevilbox:', isDevilboxSynth(instrument),
            'output:', (instrument as any).output?.constructor?.name,
            'toDestination:', typeof (instrument as any).toDestination);
        }
        break;
      }

      // The shared SID engine makes the sound; this proxy plays a key on it (jam note), also with no song loaded.
      case 'GTUltraSynth':
        instrument = InstrumentFactory.createInstrument(config);
        break;

      // A SID import instrument with a decoded sound plays it on the Furnace SID (InstrumentFactory).
      case 'C64SID':
        if (!config.furnace) return null;
        instrument = InstrumentFactory.createInstrument(config);
        break;

      // Direct-routing WASM engines with no per-instrument audio
      case 'Sc68Synth':
      case 'SF2Synth':
      case 'Kontakt':
      case 'AUPlugin':
      // NOTE: Cinter4Synth is intentionally NOT in this null-return group — it is
      // now a first-class playable voice (SynthRegistry) for editor auditioning
      // and harvested presets. `.cinter4` song replay is unaffected: those songs
      // run through the WASM replayer with note-suppression, so the per-instrument
      // voice is never triggered during playback.
      case 'PumaTrackerSynth':
      case 'ArtOfNoiseSynth':
        return null;

      default: {
        // Check VSTBridge registry and new SynthRegistry for dynamically registered synths
        const synthTypeStr = config.synthType || '';
        if (config.synthType === 'SuperCollider') {
          console.log('[SC:ToneEngine] getInstrument default case — synthType:', config.synthType, 'SYNTH_REGISTRY.has:', SYNTH_REGISTRY.has(synthTypeStr), 'SynthRegistry.knows:', SynthRegistry.knows(synthTypeStr));
        }
        // A lazy type whose loader has not run yet is unknown to the sync
        // SynthRegistry.get, so InstrumentFactory would build a plain Tone.js
        // Synth and the cache would keep it under this type's name for good.
        // Start the loader and cache nothing; the next call gets the real synth.
        if (!SYNTH_REGISTRY.has(synthTypeStr) && SynthRegistry.knows(synthTypeStr) && !SynthRegistry.get(synthTypeStr)) {
          void SynthRegistry.ensure(synthTypeStr);
          return null;
        }
        if (SYNTH_REGISTRY.has(synthTypeStr) || SynthRegistry.knows(synthTypeStr)) {
          if (config.synthType === 'SuperCollider') {
            console.log('[SC:ToneEngine] creating SuperColliderSynth via InstrumentFactory...');
          }
          instrument = InstrumentFactory.createInstrument(config);
          break;
        }
        // A whole-song engine's instruments are labels for the mixer, not
        // voices: the engine plays the file. The hand-kept case list above
        // missed AsapSynth, AyletSynth and PiyoPiyoSynth, and each raised the
        // blocking "Unsupported synth type" dialog that silenced the tab
        // (2026-10-05 broken-formats sweep). wholeSongSynths.ts is the list.
        // Whole-song engines with a C note routine play the key on the engine itself.
        if (hasWholeSongKeyboard(config.synthType)) {
          const ws = new WholeSongKeyboardSynth(config.synthType!);
          aimWholeSongKeyboard(ws, config);
          instrument = ws;
          break;
        }
        if (isWholeSongSynth(config.synthType)) {
          instrument = null;
          break;
        }
        reportSynthError(
          config.synthType || 'Unknown',
          `Unsupported synth type "${config.synthType}". This instrument cannot produce sound.`,
          {
            synthName: config.name,
            errorType: 'init',
            debugData: { synthType: config.synthType, instrumentId },
          }
        );
        return null;
      }
    }

    if (!instrument) {
      return null;
    }

    // Apply filter if specified
    if (config.filter && (instrument as any).filter) {
      (instrument as any).filter.type = config.filter.type;
      (instrument as any).filter.frequency.value = config.filter.frequency;
      (instrument as any).filter.Q.value = config.filter.Q;
    }

    // Store instrument with composite key (per-channel)
    this.instruments.set(key, instrument);
    // Live voice markers of the editor curves watch Tone instruments (no-op for any other kind)
    trackToneVoices(instrumentId, instrument);
    notifyInstrumentBuilt(instrumentId);
    // Track the synth type for proper release handling
    // Don't overwrite if already set (e.g., Sampler converted to Player)
    if (!this.instrumentSynthTypes.has(key)) {
      this.instrumentSynthTypes.set(key, config.synthType);
    }

    // SunVoxModular: all instances share one GainNode (SunVoxEngine singleton output).
    // Connect it directly to synthBus ONCE — don't use per-instrument effect chains
    // which would disconnect/reconnect the shared node on every React re-render.
    if (config.synthType === 'SunVoxModular' && isDevilboxSynth(instrument)) {
      if (!this._sunvoxOutputConnected) {
        // Connect the worklet's raw output directly to synthBus's native node.
        // Using the intermediate engine.output GainNode is unreliable — Tone.js/SAC
        // dispose cycles silently sever native-level connections between songs.
        // Guard with hasInstance() to avoid eagerly initializing WASM on project
        // restore from IndexedDB — the heavy init should only happen on first play.
        const nativeSynthBus = getNativeAudioNode(this.synthBus as any);
        if (nativeSynthBus) {
          import('./sunvox/SunVoxEngine').then(({ SunVoxEngine }) => {
            if (SunVoxEngine.hasInstance()) {
              SunVoxEngine.getInstance().connectWorkletTo(nativeSynthBus);
            }
            // else: will connect lazily when engine is actually created on play
          });
        }
        this._sunvoxOutputConnected = true;
      }
    } else {
      // Create instrument effect chain and connect — track promise so
      // preloadInstruments can await all chains before playback starts.
      const chainPromise = this.buildInstrumentEffectChain(key, config.effects || [], instrument)
        .catch((error) => {
          console.error('[ToneEngine] Failed to build initial effect chain:', error);
        })
        .finally(() => {
          this.pendingEffectChains.delete(key);
        });
      this.pendingEffectChains.set(key, chainPromise);
    }

    // Route native chip engine output to synthBus for master effects processing.
    // Chip engines (FurnaceChipEngine, FurnaceDispatchEngine) use native AudioWorklets
    // that output to a shared GainNode. We connect that GainNode to synthBus so the
    // audio flows through the master effects chain instead of going directly to destination.
    this.routeNativeEngineOutput(instrument);

    return instrument;
  }

  // ============================================================================
  // INSTRUMENT ANALYSER FOR VISUALIZATION
  // ============================================================================

  /** True when any live instance of the instrument is a native (DevilboxSynth) instrument. */
  /**
   * Get or create a per-instrument analyser: a parallel tap on every effect
   * chain output of the instrument. The chains keep their own destinations
   * (strip voices, synth lane, synthBus, masterInput or an output override),
   * so opening an oscilloscope never moves or duplicates the audio path.
   */
  public getInstrumentAnalyser(instrumentId: number): InstrumentAnalyser | null {
    let analyser = this.instrumentAnalysers.get(instrumentId);
    if (analyser) {
      return analyser;
    }

    analyser = new InstrumentAnalyser(() => songInstrumentWaveform(instrumentId));
    this.instrumentEffectChains.forEach((chain, key) => {
      if (instrumentIdFromKey(key) !== instrumentId) return;
      connectAudio(chain.output, analyser.input);
    });

    // Chains built later (buildInstrumentEffectChain) tap the stored analyser themselves
    this.instrumentAnalysers.set(instrumentId, analyser);
    return analyser;
  }

  /**
   * Dispose an instrument analyser when no longer needed: drop the tap edges,
   * the chains' own destinations are untouched.
   */
  public disposeInstrumentAnalyser(instrumentId: number): void {
    const analyser = this.instrumentAnalysers.get(instrumentId);
    if (!analyser) return;

    this.instrumentEffectChains.forEach((chain, key) => {
      if (instrumentIdFromKey(key) !== instrumentId) return;
      try { chain.output.disconnect(analyser.input); } catch { /* not connected */ }
    });

    analyser.dispose();
    this.instrumentAnalysers.delete(instrumentId);
  }

  /**
   * Dispose all instrument analysers
   */
  private disposeAllInstrumentAnalysers(): void {
    this.instrumentAnalysers.forEach((_analyser, id) => {
      this.disposeInstrumentAnalyser(id);
    });
  }

  /**
   * Apply automation parameter to an instrument (per-channel)
   */
  public applyAutomation(
    instrumentId: number,
    parameter: string,
    value: number, // 0-1 normalized
    channelIndex?: number
  ): void {
    const key = this.getInstrumentKey(instrumentId, channelIndex);
    const instrument = this.instruments.get(key);
    if (!instrument) {
      // Try legacy key without channel (backwards compatibility)
      const legacyInstrument = this.instruments.get(this.getInstrumentKey(instrumentId, -1));
      if (!legacyInstrument) {
        console.warn(`[ToneEngine.applyAutomation] No instrument found for key ${key}`);
        return;
      }
      // Use legacy instrument
      this.applyAutomationToInstrument(legacyInstrument, parameter, value);
      return;
    }

    this.applyAutomationToInstrument(instrument, parameter, value);
  }

  /**
   * Apply automation to a specific instrument instance
   */
  private applyAutomationToInstrument(instrument: Tone.ToneAudioNode | DevilboxSynth, parameter: string, value: number): void {
    // Get safe time for automation - skip if context not ready
    const now = this.getSafeTime();
    if (now === null) {
      return;
    }

    try {
      // TB303-style synths — delegate to set() for all params
      if (instrument instanceof JC303Synth || instrument.constructor.name === 'BuzzmachineGenerator') {
        if (typeof instrument.set === 'function') {
          instrument.set(parameter, value);
          return;
        }
      }

      // Non-TB303 instruments
      const inst = instrument as any;
      switch (parameter) {
        case 'cutoff':
          if (inst.filter) {
            const cutoffHz = 200 * Math.pow(100, value);
            inst.filter.frequency.setValueAtTime(cutoffHz, now);
          }
          break;

        case 'resonance':
          if (inst.filter) {
            inst.filter.Q.setValueAtTime(value * 10, now);
          }
          break;

        case 'volume': {
          const volumeDb = -40 + value * 40;
          if (isDevilboxSynth(instrument)) {
            const gain = Math.pow(10, volumeDb / 20);
            (instrument.output as GainNode).gain.setValueAtTime(gain, now);
          } else if (inst.volume) {
            inst.volume.setValueAtTime(volumeDb, now);
          }
          break;
        }

        case 'pan': {
          const panValue = value * 2 - 1;
          if (inst.pan) {
            inst.pan.setValueAtTime(panValue, now);
          }
          break;
        }

        case 'distortion':
        case 'delay':
        case 'reverb':
          // These are handled by master effects chain
          break;

        default:
          // Handle WAM parameters or generic setParam
          if (instrument instanceof WAMSynth) {
            instrument.setParameter(parameter, value);
          } else if (typeof inst.setParam === 'function') {
            inst.setParam(parameter, value);
          }
          break;
      }
    } catch (error) {
      console.error(`Failed to apply automation for ${parameter}:`, error);
    }
  }

  /**
   * Trigger note attack
   */

  /**
   * Apply slide (portamento) and accent effects to a synth instrument
   * This implements 303-style slide/accent for all oscillator-based synths
   * 
   * @param instrument The synth instrument
   * @param targetFreq Target note frequency in Hz
   * @param time Scheduled time for the note
   * @param velocity Original velocity (0-1)
   * @param accent If true, boost velocity
   * @param slide If true, glide from previous frequency
   * @param channelIndex Channel index for tracking last note
   * @param instrumentId Instrument ID for tracking
   * @returns Modified velocity (with accent boost applied)
   */
  private applySlideAndAccent(
    instrument: Tone.ToneAudioNode | DevilboxSynth,
    targetFreq: number,
    time: number,
    velocity: number,
    accent?: boolean,
    slide?: boolean,
    channelIndex?: number,
    instrumentId?: number
  ): number {
    // Apply accent: boost velocity
    let finalVelocity = velocity;
    if (accent) {
      finalVelocity = Math.min(1, velocity * ToneEngine.ACCENT_BOOST);
    }

    // Apply slide: glide from previous note frequency
    if (slide && channelIndex !== undefined) {
      const lastNote = this.channelLastNote.get(channelIndex);
      
      // Only slide if there was a previous note on this channel
      if (lastNote && lastNote.frequency > 0) {
        if (instrument instanceof SleepingSynth) instrument.wake();
        // Get the oscillator frequency parameter
        // Different synths have different structures
        let freqParam: Tone.Param<'frequency'> | null = null;
        const s = instrument as any;

        if (s.oscillator?.frequency) {
          // Synth, MonoSynth, etc.
          freqParam = s.oscillator.frequency;
        } else if (s.voice0?.oscillator?.frequency) {
          // DuoSynth has voice0 and voice1
          freqParam = s.voice0.oscillator.frequency;
        } else if (s.frequency) {
          // Some synths expose frequency directly
          freqParam = s.frequency;
        }
        
        if (freqParam) {
          try {
            // Set to previous frequency first (no ramp)
            const tuning = isDevilboxSynth(instrument) ? 1 : masterTuningRatio();
            freqParam.setValueAtTime(lastNote.frequency * tuning, time);
            // Then exponentially approach target frequency (RC circuit style)
            freqParam.setTargetAtTime(targetFreq * tuning, time, ToneEngine.SLIDE_TIME_CONSTANT);
          } catch {
            // Silently ignore if frequency manipulation fails
            // The note will still play at the target frequency
          }
        }
      }
    }

    this.recordChannelNote(targetFreq, time, channelIndex, instrumentId);

    return finalVelocity;
  }

  /**
   * Record the note a channel last played. SynthEffectProcessor reads it as the base
   * frequency for per-tick pitch effects (0xx, 1xx, 2xx, 3xx, 4xx); a channel note that
   * skips this leaves the base at 0 and every pitch effect on that channel does nothing.
   */
  private recordChannelNote(
    frequency: number,
    time: number,
    channelIndex?: number,
    instrumentId?: number
  ): void {
    if (channelIndex === undefined || instrumentId === undefined) return;
    this.channelLastNote.set(channelIndex, { frequency, time, instrumentId });
  }

  /**
   * Whether the song in the replayer plays by Amiga periods (everything but
   * XM/IT/S3M/AdPlug). Set by TrackerReplayer on load; a key on a period-playback
   * Sampler takes the grid note's period only then (keyboardPeriod.ts).
   */
  public amigaPeriodSong = true;

  /** Whether the song slides by linear periods (an XM can use Amiga ones): the auto-vibrato of a key follows it. Set beside amigaPeriodSong. */
  public linearPeriodSong = true;

  /** First key after an instrument (re)creation hits an unloaded buffer: wait for the load once, then play the note instead of dropping it. */
  private retryingAttack = new Map<number, { note: string; pressedAt: number; attack: Promise<void> }>();
  private retryAfterLoad(
    key: number, instrumentId: number, note: string, velocity: number, config: InstrumentConfig,
    keyed: boolean, accent?: boolean, slide?: boolean, channelIndex?: number, hammer?: boolean,
  ): boolean {
    // A replayer note (it brings its own period) is timed: played late it would be wrong, so only keys wait.
    if (!keyed || this.retryingAttack.has(key)) return false;
    const pending = this.instrumentLoadingPromises.get(key) ?? Promise.resolve();
    const attack = Promise.all([pending, Tone.loaded()]).catch(() => {}).then(() => {
      // Forgotten only after the retry: a Player with no sample at all never loads, and a retry that may wait again
      // loops in microtasks for ever and freezes the page.
      try {
        this.triggerNoteAttack(instrumentId, note, Tone.now(), velocity, config, undefined, accent, slide, channelIndex, hammer);
      } finally { this.retryingAttack.delete(key); }
    });
    this.retryingAttack.set(key, { note, pressedAt: Tone.now(), attack });
    return true;
  }

  /** The release of a key that still waits for its sample follows it, after the time the key was held. False: no such key waits. */
  private releaseAfterRetry(key: number, note: string, release: (time: number) => void): boolean {
    const waiting = this.retryingAttack.get(key);
    if (waiting?.note !== note) return false;
    const held = Math.max(0, Tone.now() - waiting.pressedAt);
    releaseAfterAttack(waiting.attack, () => release(Tone.now() + held));
    return true;
  }

  public triggerNoteAttack(
    instrumentId: number,
    note: string,
    time: number,
    velocity: number = 1,
    config: InstrumentConfig,
    period?: number,
    accent?: boolean,
    slide?: boolean,
    channelIndex?: number,
    hammer?: boolean,
    sampleOffset?: number, // 9xx effect, for the MAME sample chips
    keyPitch?: number // Up Rough Ting effect K: the key of a pad note of the song
  ): void {
    config = mappedSampleConfig(keyVoiceConfig(config), note);
    recordNoteTrigger('triggerNoteAttack', instrumentId, note, channelIndex);
    const keyed = period === undefined; // keyboardPeriod below gives a key a period too
    const givenVelocity = velocity; // a retry after load scales it again, so it gets the unscaled one
    velocity = keyboardVelocity(config.metadata?.modPlayback, velocity, this.amigaPeriodSong, period);
    period = keyboardPeriod(config.metadata?.modPlayback, note, this.amigaPeriodSong, period, config.sample?.detune);
    if (ToneEngine.NOTE_DEBUG) {
      console.log(`[NOTE] ▶ attack id=${instrumentId} ${config.synthType} ${note} ch=${channelIndex ?? '-'} vel=${velocity.toFixed(2)}`);
    }

    // AU bridge instruments (Kontakt, generic AU plugins) — route MIDI via bridge WebSocket
    if (isAUBridgeSynthType(config.synthType)) {
      const instrumentKey = this.getInstrumentKey(instrumentId, channelIndex);
      this.instrumentSynthTypes.set(instrumentKey, config.synthType!);
      const slot = config.bridgeSlotId ?? 0;
      this.bridgeSlots.set(instrumentKey, slot);
      const midiNote = typeof note === 'string' ? noteToMidi(note) : (typeof note === 'number' ? note : 60);
      const midiVel = Math.round(velocity * 127);
      this.sendKontaktNoteOn(midiNote, midiVel, slot, keyed);
      return;
    }

    if (isSynthTypeMissing(config.synthType)) return;
    if (config.synthType === 'SuperCollider') {
      console.log('[SC:ToneEngine] triggerNoteAttack called — id:', instrumentId, 'note:', note, 'channelIndex:', channelIndex);
    }
    const instrument = this.getInstrument(instrumentId, config, channelIndex);

    if (!instrument) {
      if (ToneEngine.NOTE_DEBUG) {
        console.warn(`[NOTE] ✗ DROPPED (no instrument) id=${instrumentId} ${config.synthType} ${note}`);
      }
      if (config.synthType === 'SuperCollider') {
        console.warn('[SC:ToneEngine] triggerNoteAttack: getInstrument returned null!');
      }
      // A key on a whole-song player that cannot play one note: say so, never only silence.
      if (keyed && isWholeSongSynth(config.synthType)) keyOnWholeSongPlayer('This format', config.synthType);
      return;
    }
    if (this.isSongNoteOfLateSynth(channelIndex, instrument)) return;

    // Sync the latest config into cached SC instances. The cached synth may have
    // been created with a stale (empty) config if the React prop hadn't updated yet
    // when the instance was first created. updateConfig() only reloads the binary
    // when it actually changes, so this is safe to call on every note trigger.
    if (config.synthType === 'SuperCollider' && config.superCollider) {
      (instrument as { updateConfig?: (c: typeof config.superCollider) => void })
        .updateConfig?.(config.superCollider);
    }

    // Check if instrument can play - allow triggerAttack (synths) or start (Players)
    const canPlay = (instrument as any).triggerAttack || (instrument as any).start;
    if (!canPlay) {
      if (ToneEngine.NOTE_DEBUG) {
        console.warn(`[NOTE] ✗ DROPPED (no triggerAttack/start) id=${instrumentId} ${config.synthType} ${note}`);
      }
      return;
    }

    // Resume audio context if suspended (prevents first keypress silence)
    // Do this synchronously before any timing checks
    const ctx = this._nativeContext;
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => { /* safe to ignore - requires user gesture */ });
    }

    // Get safe time for the attack.
    // isLive instruments (and SuperCollider which ignores the time param) always use immediate
    // triggering to bypass the Tone.js lookahead buffer and the getSafeTime null-check.
    const useImmediate = config.isLive || config.synthType === 'SuperCollider';
    const safeTime = useImmediate ? this.getImmediateTime() : this.getSafeTime(time);
    if (safeTime === null) {
      if (ToneEngine.NOTE_DEBUG) {
        console.warn(`[NOTE] ✗ DROPPED (context not ready) id=${instrumentId} ${config.synthType} ${note}`);
      }
      return; // Audio context not ready
    }

    // Every sample edit, undo or preset change rebuilds the instrument, and its new Player/Sampler decodes
    // asynchronously: the next key lands on an unloaded buffer. Wait for the load and play it, on every
    // path (the registry's Sampler hook dropped it silently).
    if (sampleVoiceLoading(instrument)) {
      this.retryAfterLoad(this.getInstrumentKey(instrumentId, channelIndex), instrumentId, note, givenVelocity, config, keyed, accent, slide, channelIndex, hammer);
      return;
    }
    modulationNoteOn(instrumentId, instrument, safeTime);
    if (instrument instanceof MAMEBaseSynth) instrument.setSampleOffset(sampleOffset ?? 0);
    if (instrument instanceof D50Synth) instrument.setChannel(channelIndex);

    if (keyed && isDevilboxSynth(instrument)) claimEngineOutput(instrument.output as GainNode);

    try {
      // Try SynthRegistry hook first (new registry architecture)
      const registryDesc = SynthRegistry.get(config.synthType);
      if (registryDesc?.onTriggerAttack) {
        const handled = registryDesc.onTriggerAttack(instrument, note, safeTime, velocity, {
          accent, slide, hammer, period, channelIndex, config,
        });
        if (handled) {
          // A song note runs its envelopes in the replayer and reports itself (songInstrumentTriggers).
          if (keyed) startKeySample(instrumentId, instrument, note, config, safeTime, this.linearPeriodSong);
          this.recordChannelNote(cachedFrequency(note), safeTime, channelIndex, instrumentId);
          return;
        }
      }

      // Handle TB-303 with JC303 or DB303 engine (both support accent/slide)
      // JC303Synth is DB303Synth (db303/index.ts): one branch, so hammer reaches both engines
      if (instrument instanceof DB303Synth) {
        // DEBUG LOGGING for DB303 synth calls
        if (typeof window !== 'undefined' && (window as unknown as { TB303_DEBUG_ENABLED?: boolean }).TB303_DEBUG_ENABLED) {
          console.log(
            `%c  └─► DB303.triggerAttack(%c"${note}", t=${safeTime.toFixed(3)}, vel=${velocity.toFixed(2)}, acc=${accent}, sld=${slide}, ham=${hammer}%c)`,
            'color: #66f',
            'color: #aaa',
            'color: #66f'
          );
        }
        // DB303Synth supports hammer for legato without pitch glide (TT-303 extension)
        this.recordChannelNote(cachedFrequency(note), safeTime, channelIndex, instrumentId);
        instrument.triggerAttack(note, safeTime, velocity, accent, slide, hammer);
      } else if (config.synthType === 'NoiseSynth') {
        // NoiseSynth.triggerAttack(time, velocity) - no note
        (instrument as Tone.NoiseSynth).triggerAttack(safeTime, velocity);
      } else if (config.synthType === 'Sampler') {
        // MOD/XM samples with period-based playback are created as Players
        // Check the stored type to determine actual instrument class
        const key = this.getInstrumentKey(instrumentId, sharedKeyChannel(config));
        const actualType = this.instrumentSynthTypes.get(key);

        if (actualType === 'Player') {
          // This is actually a Player (MOD/XM sample), handle as Player
          const player = instrument as Tone.Player;

          if (!player.buffer || !player.buffer.loaded) return; // still decoding: retried above

          // Apply velocity as volume
          setSampleNote(player, config, velocity);

          // Check if this is a MOD/XM sample with period-based playback
          if (config.metadata?.modPlayback?.usePeriodPlayback && period) {
            // Calculate playback rate from Amiga period (same formula as triggerNote)
            const modPlayback = config.metadata.modPlayback;
            let finetunedPeriod = period;

            if (modPlayback.finetune !== 0) {
              // Use ProTracker period table lookup for 100% accuracy
              const noteIndex = periodToNoteIndex(period, 0);
              if (noteIndex >= 0) {
                // Look up finetuned period from table
                finetunedPeriod = getPeriodExtended(noteIndex, modPlayback.finetune);
              }
            }

            // Calculate target frequency from period
            const frequency = modPlayback.periodMultiplier / finetunedPeriod;
            // Use the sample's original rate (8363 Hz for MOD), NOT the audio context rate
            const sampleRate = config.sample?.sampleRate || 8363;
            const playbackRate = frequency / sampleRate;

            // Apply global playback rate multiplier for pitch shifting
            (player as unknown as { playbackRate: number }).playbackRate = playbackRate * this.globalPlaybackRate;
          } else {
            // No period provided (keyboard playback) - calculate playback rate from note
            // The sample's base note is the pitch at playbackRate 1.0
            const baseNote = config.sample?.baseNote || DEFAULT_SAMPLE_BASE_NOTE;
            const baseFreq = cachedFrequency(baseNote);
            const targetFreq = cachedFrequency(note);
            const playbackRate = (targetFreq / baseFreq) * centsRatio(config.sample?.detune);

            // Apply global playback rate multiplier for pitch shifting
            (player as unknown as { playbackRate: number }).playbackRate = playbackRate * this.globalPlaybackRate;
          }

          startPlayerNote(player, safeTime);
          startKeySample(instrumentId, player, note, config, safeTime, this.linearPeriodSong);
        } else {
          // Regular Sampler (or empty Sampler with no buffers)
          if (actualType === 'EmptySampler') return; // No sample data, skip silently
          const sampler = instrument as Tone.Sampler;
          if (!sampler.loaded) return; // still decoding: retried above

          // Reference-based slicing: Check if this is a sliced instrument
          const isSlicedSample = config.sample?.sliceStart !== undefined && config.sample?.sliceEnd !== undefined;

          if (isSlicedSample) {
            // Play only the slice range using Tone.Player
            const baseNote = config.sample?.baseNote || DEFAULT_SAMPLE_BASE_NOTE;
            const samplerInternal = sampler as unknown as { _buffers?: { get?: (note: string) => Tone.ToneAudioBuffer | undefined; _buffers?: Record<string, Tone.ToneAudioBuffer> } };
            const buffer = samplerInternal._buffers?.get?.(baseNote) ||
                           samplerInternal._buffers?._buffers?.[baseNote];

            // A slice that holds its own audio (sliceWav) is the whole buffer: no range to play.
            // A slice in seconds of the whole break; seconds survive the decoder's resample to the context rate.
            const range = buffer ? sliceSeconds(config.sample, buffer.duration, buffer.sampleRate) : null;
            if (buffer && range) {
              // The slice plays until release. A reversed slice is its own buffer, from its start.
              const reversed = config.sample!.reverse ? reversedSlice(buffer, range) : null;
              const startTime = reversed ? 0 : range.start;

              try {
                // Create a one-shot Player for this slice (no duration, plays until release)
                const slicePlayer = new Tone.Player({
                  url: reversed ?? buffer,
                  volume: Tone.gainToDb(velocity) + getNormalizedVolume('Sampler', config.volume),
                });
                slicePlayer.connect(this.getInstrumentOutputDestination(instrumentId, false));

                // Calculate pitch adjustment for the note (relative to base note)
                const baseFreq = cachedFrequency(baseNote);
                const targetFreq = cachedFrequency(note);
                const playbackRate = (targetFreq / baseFreq) * centsRatio(config.sample?.detune);

                // Apply global playback rate multiplier for pitch shifting
                (slicePlayer as unknown as { playbackRate: number }).playbackRate = playbackRate * this.globalPlaybackRate;

                // Start at slice start
                slicePlayer.start(safeTime, startTime);

                // Store player reference for later release
                this.slicePlayersMap.set(`${instrumentId}-${note}`, slicePlayer);

              } catch (e) {
                console.warn('[ToneEngine] Slice triggerAttack failed, falling back:', e);
                sampler.triggerAttack(detunedNote(note, config.sample?.detune), safeTime, velocity);
              }
            } else {
              sampler.triggerAttack(detunedNote(note, config.sample?.detune), safeTime, velocity);
            }
          } else {
            try {
              sampler.triggerAttack(detunedNote(note, config.sample?.detune), safeTime, velocity);
            } catch {
              // Sampler may throw "No available buffers" if async loading hasn't completed
            }
          }
        }
      } else if (config.synthType === 'Player' || config.synthType === 'GranularSynth') {
        // Player/GranularSynth need a buffer loaded
        const player = instrument as Tone.Player | Tone.GrainPlayer;
        if (!player.buffer || !player.buffer.loaded) {
          // Silently skip - no sample loaded yet
          return;
        }

        // Apply velocity as volume (Player doesn't have velocity parameter like Sampler)
        // Convert velocity (0-1) to dB: velocity 1.0 = 0dB, 0.5 = -6dB, 0 = -Infinity
        setSampleNote(player, config, velocity);

        // Check if this is a MOD/XM sample with period-based playback
        if (config.metadata?.modPlayback?.usePeriodPlayback && period) {
          // Calculate playback rate from Amiga period (same formula as triggerNote)
          const modPlayback = config.metadata.modPlayback;
          let finetunedPeriod = period;

          if (modPlayback.finetune !== 0) {
            // Use ProTracker period table lookup for 100% accuracy
            const noteIndex = periodToNoteIndex(period, 0);
            if (noteIndex >= 0) {
              // Look up finetuned period from table
              finetunedPeriod = getPeriodExtended(noteIndex, modPlayback.finetune);
            }
          }

          // Calculate target frequency from period
          const frequency = modPlayback.periodMultiplier / finetunedPeriod;
          // Use the sample's original rate (8363 Hz for MOD), NOT the audio context rate
          const sampleRate = config.sample?.sampleRate || 8363;
          const playbackRate = frequency / sampleRate;
          player.playbackRate = playbackRate * masterTuningRatio();
        } else {
          // No period provided (keyboard playback) - calculate playback rate from note
          const baseNote = config.sample?.baseNote || DEFAULT_SAMPLE_BASE_NOTE;
          const baseFreq = cachedFrequency(baseNote);
          const targetFreq = cachedFrequency(note);
          const playbackRate = (targetFreq / baseFreq) * centsRatio(config.sample?.detune);
          player.playbackRate = playbackRate * masterTuningRatio();
        }

        startPlayerNote(player, safeTime);
        notifyInstrumentAttack(instrumentId, safeTime, player.playbackRate);
      } else if ((config.synthType as string) === 'NoiseSynth') {
        // NoiseSynth doesn't use note frequencies - just trigger at time with velocity
        const noiseSynth = instrument as Tone.NoiseSynth;
        const finalVelocity = accent ? Math.min(1, velocity * ToneEngine.ACCENT_BOOST) : velocity;
        noiseSynth.triggerAttack(safeTime, finalVelocity);
      } else if (config.synthType === 'MetalSynth') {
        // MetalSynth uses frequency but through its own API
        const metalSynth = instrument as Tone.MetalSynth;
        const finalVelocity = accent ? Math.min(1, velocity * ToneEngine.ACCENT_BOOST) : velocity;
        // MetalSynth.triggerAttack(time, velocity) - no note parameter
        metalSynth.triggerAttack(safeTime, finalVelocity);
      } else if (config.synthType === 'MembraneSynth') {
        // MembraneSynth takes note but has a different signature
        const membraneSynth = instrument as Tone.MembraneSynth;
        const finalVelocity = accent ? Math.min(1, velocity * ToneEngine.ACCENT_BOOST) : velocity;
        membraneSynth.triggerAttack(note, safeTime, finalVelocity);
      } else if (instrument.constructor.name === 'BuzzmachineGenerator') {
        // Buzzmachine generators support accent/slide for 303 behavior
        (instrument as unknown as { triggerAttack: (note: string, time: number, velocity: number, accent?: boolean, slide?: boolean) => void }).triggerAttack(note, safeTime, velocity, accent, slide);
      } else if (instrument instanceof WAMSynth) {
        instrument.triggerAttack(note, safeTime, velocity);
      } else {
        // Set chip channel on FurnaceSynth before triggering (for multi-channel tracker playback)
        // (a live keyboard/MIDI voice plays on the instrument's preview channel - chipChannel.ts)
        if (instrument instanceof FurnaceSynth && channelIndex !== undefined) {
          const maxCh = FurnaceSynth.getMaxChannels(instrument.getChipType());
          instrument.setChannelIndex(chipChannelFor(channelIndex, maxCh, config.furnace));
        }
        // Set chip channel on FurnaceDispatchSynth (for C64/GB/NES multi-channel tracker playback)
        // A note with no song channel (instrument list click, pad, MCP trigger_note, mono keyboard)
        // is a live note too: without this it stayed on the synth's stand-alone chip, whose level
        // differs from the song chip (Genesis FM 3x louder than the YM2610 FM, AY quieter).
        if (instrument instanceof FurnaceDispatchSynth) {
          instrument.setSongChannel(channelIndex ?? LIVE_VOICE_BASE_CHANNEL, config.furnace);
        }
        if (isTd3Voice(instrument)) {
          this.recordChannelNote(cachedFrequency(note), safeTime, channelIndex, instrumentId);
          instrument.triggerAttack(note, safeTime, velocity, accent, slide, hammer);
          return;
        }
        // A machine with an ACCENT level knob gets the accent itself, not a velocity boost.
        const ownAccent = config.synthType === 'TR808' || (instrument as DevilboxSynth).ownAccent === true;
        // Standard synths - apply slide/accent for 303-style effects
        const targetFreq = cachedFrequency(note);
        const finalVelocity = this.applySlideAndAccent(
          instrument, targetFreq, safeTime, velocity,
          accent && !ownAccent, slide, channelIndex, instrumentId
        );
        if (ownAccent) {
          // A song's note has full velocity and says itself whether it is accented; a key has only its velocity
          (instrument as any).triggerAttack(note, safeTime, finalVelocity, accent || (channelIndex !== undefined ? false : undefined));
          return;
        }
        // a channel means the note comes from the song, not from a key
        if (channelIndex !== undefined && (instrument as any).songAttack) (instrument as any).songAttack(note, safeTime, finalVelocity, keyPitch, channelIndex);
        else (instrument as any).triggerAttack(note, safeTime, finalVelocity);
      }
    } catch (error) {
      console.error(`[ToneEngine] Error in triggerNoteAttack for ${config.synthType}:`, error);
    }
  }

  /**
   * Hard retrigger: end the channel's current note so that it is silent at `time`, where a raw (non-sliding) note
   * starts. The normal release runs first so every wrapper's own note bookkeeping stays in step; then Tone instruments
   * get their envelopes cut (toneNoteCut). The order matters: a release at `time` holds its envelope at `time`
   * (cancelAndHoldAtTime) and would wipe a cut queued before it. Native synths (DevilboxSynth) end their note through
   * the release alone.
   */
  public triggerNoteCut(
    instrumentId: number,
    note: string,
    time: number,
    config: InstrumentConfig,
    channelIndex?: number
  ): void {
    this.triggerNoteRelease(instrumentId, note, time, config, channelIndex);
    if (!isAUBridgeSynthType(config.synthType) && !isSynthTypeMissing(config.synthType)) {
      const instrument = this.getInstrument(instrumentId, config, channelIndex);
      if (instrument && !isDevilboxSynth(instrument)) cutToneNote(instrument, time);
    }
  }

  /**
   * Trigger note release
   */
  public triggerNoteRelease(
    instrumentId: number,
    note: string,
    time: number,
    config: InstrumentConfig,
    channelIndex?: number
  ): void {
    config = mappedSampleConfig(keyVoiceConfig(config), note);
    notifyInstrumentRelease(instrumentId);

    // AU bridge instruments — route MIDI noteOff via bridge WebSocket
    if (isAUBridgeSynthType(config.synthType)) {
      this.sendKontaktNoteOff(note, config.bridgeSlotId ?? 0);
      return;
    }
    if (this.releaseAfterRetry(this.getInstrumentKey(instrumentId, channelIndex), note, (at) => this.triggerNoteRelease(instrumentId, note, at, config, channelIndex))) return;
    if (isSynthTypeMissing(config.synthType)) return;

    const instrument = this.getInstrument(instrumentId, config, channelIndex);
    if (instrument && this.isSongNoteOfLateSynth(channelIndex, instrument)) return; // its attack was left out too
    if (this.releaseShapedKey(instrument, note, time, config, channelIndex)) return;

    if (!instrument || !(instrument as any).triggerRelease) {
      // Special case: Sampler instruments created as Tone.Player (looped waves/wavetables)
      // have no triggerRelease but must be explicitly stopped to prevent infinite looping.
      if (config.synthType === 'Sampler') {
        const playerKey = this.getInstrumentKey(instrumentId, sharedKeyChannel(config));
        const playerActualType = this.instrumentSynthTypes.get(playerKey);
        if (playerActualType === 'Player') {
          const player = instrument as Tone.Player;
          if (player.state === 'started') {
            const stopTime = config.isLive ? this.getImmediateTime() : this.getSafeTime(time);
            if (stopTime !== null) player.stop(stopTime);
          }
        }
      }
      // Special case: GranularSynth (Tone.GrainPlayer) has no triggerRelease — use stop().
      if (config.synthType === 'GranularSynth' && instrument) {
        const player = instrument as Tone.GrainPlayer;
        if (player.state === 'started') {
          const stopTime = config.isLive ? this.getImmediateTime() : this.getSafeTime(time);
          if (stopTime !== null) player.stop(stopTime);
        }
      }
      return;
    }

    // Ensure we have a valid time - Tone.now() can return null if context isn't ready
    // If instrument is marked as "Live", always use immediate time to bypass lookahead
    const safeTime = config.isLive ? this.getImmediateTime() : this.getSafeTime(time);
    if (safeTime === null) {
      return; // Audio context not ready, skip release
    }

    if (instrument instanceof D50Synth) instrument.setChannel(channelIndex);

    try {
      // Try SynthRegistry hook first (new registry architecture)
      const registryDesc = SynthRegistry.get(config.synthType);
      if (registryDesc?.onTriggerRelease) {
        const handled = registryDesc.onTriggerRelease(instrument, note, safeTime, { config });
        if (handled) return;
      }
      if (releaseOneKey(instrument, note, safeTime, channelIndex)) return;

      // Handle sample-based instruments
      if (config.synthType === 'Sampler') {
        // Check if this is a sliced sample with an active player
        const sliceKey = `${instrumentId}-${note}`;
        const slicePlayer = this.slicePlayersMap.get(sliceKey);

        if (slicePlayer) {
          // Stop and dispose the slice player
          if (slicePlayer.state === 'started') {
            slicePlayer.stop(safeTime);
          }
          // Schedule disposal after a short delay to allow for envelope decay
          Tone.getTransport().scheduleOnce(() => {
            slicePlayer.dispose();
          }, safeTime + 0.1);
          this.slicePlayersMap.delete(sliceKey);
          return;
        }

        // Regular sampler release
        const sampler = instrument as Tone.Sampler;
        if (!sampler.loaded) return; // No sample loaded
        sampler.triggerRelease(note, safeTime);
        return;
      }

      if (config.synthType === 'Player' || config.synthType === 'GranularSynth') {
        // Player/GranularSynth use stop() instead of triggerRelease
        const player = instrument as Tone.Player | Tone.GrainPlayer;
        if (player.state === 'started') {
          player.stop(safeTime);
        }
        return;
      }

      // Some synths don't take a note parameter for release
      if (config.synthType === 'OPL3') {
        // OPL3: set channel before release for channel-addressed note-off
        if (instrument instanceof OPL3Synth && channelIndex !== undefined) {
          instrument.setChannel(channelIndex % 18);
        }
        (instrument as any).triggerRelease(undefined, safeTime);
        return;
      }
      if (
        config.synthType === 'NoiseSynth' ||
        config.synthType === 'MonoSynth' ||
        config.synthType === 'DuoSynth' ||
        config.synthType === 'MetalSynth' ||
        config.synthType === 'MembraneSynth' ||
        config.synthType === 'TR808' ||
        config.synthType === 'TR909' ||
        config.synthType === 'TB303' ||
        config.synthType === 'DubSiren' ||
        config.synthType === 'Synare' ||
        config.synthType === 'ReRebirth303' ||
        config.synthType === 'Furnace' ||
        // Buzzmachine generators (monophonic, no note parameter)
        config.synthType === 'BuzzKick' ||
        config.synthType === 'BuzzKickXP' ||
        config.synthType === 'BuzzNoise' ||
        config.synthType === 'BuzzTrilok' ||
        config.synthType === 'Buzz4FM2F' ||
        config.synthType === 'BuzzDynamite6' ||
        config.synthType === 'BuzzM3' ||
        config.synthType === 'Buzz3o3' ||
        config.synthType === 'SpaceLaser' ||
        // MAME chip synths and hardware WASM synths use triggerRelease(time) - no note
        config.synthType === 'Sam' ||
        config.synthType === 'Narrator' ||
        config.synthType === 'DECtalk' ||
        config.synthType === 'PinkTrombone' ||
        config.synthType === 'V2' ||
        config.synthType === 'V2Speech' ||
        config.synthType === 'MAMEVFX' ||
        config.synthType === 'MAMEDOC' ||
        config.synthType === 'MAMERSA' ||
        config.synthType === 'MAMESWP30' ||
        config.synthType === 'CZ101' ||
        config.synthType === 'CEM3394' ||
        config.synthType === 'SCSP' ||
        // MAME worklet synths (all use triggerRelease with no note)
        config.synthType.startsWith('MAME') ||
        config.synthType === 'SunVoxSynth' ||
        // WASM monosynths track current note internally
        config.synthType === 'Monique' ||
        config.synthType === 'Amsynth' ||
        config.synthType === 'RaffoSynth'
      ) {
        // These synths use triggerRelease(time) - no note parameter
        (instrument as any).triggerRelease(safeTime);
      } else {
        releaseToneNote(instrument, note, safeTime);
      }
    } catch (error) {
      console.error(`[ToneEngine] Error in triggerNoteRelease for ${config.synthType}:`, error);
    }
  }

  // Synth types that are natively polyphonic (PolySynth-based) and don't need voice allocation
  // These either ARE PolySynths or wrap a PolySynth internally
  private static readonly NATIVE_POLY_TYPES = new Set([
    'Synth', 'FMSynth', 'ToneAM', 'PluckSynth', 'Sampler',
    // InstrumentFactory types that use PolySynth internally
    'SuperSaw', 'PolySynth', 'Organ', 'ChipSynth', 'PWMSynth',
    'StringMachine', 'FormantSynth', 'Wavetable', 'WobbleBass',
    // Zynthian WASM synths (polyphony handled internally by WASM)
    'MdaEPiano', 'MdaJX10', 'MdaDX10', 'Braids', 'Plaits', 'Elements', 'Rings', 'Lace', 'VibeHost', 'Tulle', 'Bass303', 'DfdAcid', 'MiniTone303', 'Atek303', 'UpRoughTing', 'LemusMs20', 'Chordism', 'Monk', 'Fm1Amb', 'Fm1Dub', 'Dubplate', 'KWasub', 'LoafBreaker', 'ToneAM',
    'Amsynth', 'RaffoSynth', 'CalfMono', 'SetBfree', 'SynthV1',
    'TalNoizeMaker', 'Aeolus', 'FluidSynth', 'Sfizz',
    'ZynAddSubFX', 'Monique', 'VL1',
    'LemusSH101', 'LemusTB303',
    // Retromulator WASM synths (polyphony handled internally by emulated hardware)
    'DX7', 'OPL3', 'OpenWurli',
  ]);

  /**
   * Trigger a polyphonic note attack - allocates a voice channel automatically
   * Use this for keyboard and MIDI playback when polyphonic mode is enabled
   *
   * @param accent - TB-303 accent flag (boosts filter/volume)
   * @param slide - TB-303 slide flag (legato - pitch glides without retriggering envelopes)
   */
  public triggerPolyNoteAttack(
    instrumentId: number,
    note: string,
    velocity: number,
    config: InstrumentConfig,
    accent: boolean = false,
    slide: boolean = false
  ): void {
    config = keyVoiceConfig(config);
    recordNoteTrigger('triggerPolyNoteAttack', instrumentId, note);
    if (config.synthType === 'SuperCollider') {
      console.log('[SC:ToneEngine] triggerPolyNoteAttack called — id:', instrumentId, 'note:', note, 'synthType:', config.synthType, 'binary:', config.superCollider?.binary ? `${config.superCollider.binary.length}b` : 'EMPTY');
    }

    // Side-channel: record the attack time for this instrument so the
    // SampleEditor playhead can animate when notes are triggered via
    // the test keyboard / piano / external MIDI (not just the editor's
    // own Play button).
    notifyInstrumentAttack(instrumentId, Tone.getContext().rawContext.currentTime);

    // Fire-and-forget drum machines: trigger immediately, no voice tracking or release.
    // Drums create independent Web Audio nodes per hit — no gate/release cycle needed.
    if (config.synthType === 'TR808' || config.synthType === 'TR909' || config.synthType === 'DrumMachine') {
      const triggerTime = config.isLive ? this.getImmediateTime() : this.getImmediateTime();
      this.triggerNoteAttack(instrumentId, note, triggerTime, velocity, config, undefined, accent);
      return;
    }

    // Monophonic synths (enforced at runtime for safety, even if config.monophonic isn't set)
    // These synths are architecturally monophonic and will break with polyphonic note allocation
    const monoSynthTypes = new Set([
      // Speech synthesis (have speech sequencers that conflict with polyphony)
      'MAMEMEA8000', 'MAMETMS5220', 'MAMESP0250', 'MAMEVotrax', 'Sam', 'Narrator', 'DECtalk', 'PinkTrombone', 'V2Speech',
      // Single-voice generators
      'MAMECM3394', 'MAMETMS36XX', 'MAMESN76477', 'MAMEUPD931', 'MAMEUPD933',
      // Monophonic synths
      'MonoSynth', 'DuoSynth', 'TB303', 'Buzz3o3', 'DB303', 'DubSiren', 'SpaceLaser', 'Synare', 'ReRebirth303',
      // Zynthian mono synths (single-voice WASM engines)
      'RaffoSynth', 'CalfMono', 'VL1', // Monique keeps its own key stack
    ]);
    const isMonoSynth = config.synthType ? monoSynthTypes.has(config.synthType) : false;

    // Check if instrument is explicitly marked as monophonic or is an inherently mono synth
    if (config.monophonic === true || isMonoSynth) {
      // Force monophonic: Release any previous notes for this instrument first
      // IMPORTANT: For 303 slide, we DON'T release first - the slide maintains the gate
      if (!slide) {
        this.releaseAllPolyNotes(instrumentId, config);
      }
      // Fall through to monophonic triggering logic below
    }

    // For natively polyphonic synths (PolySynth-based), just use the shared instance
    // They already support multiple simultaneous notes
    // Also treat undefined synthType as polyphonic (default creates PolySynth)
    const synthType = config.synthType;
    const isNativePoly = !synthType || ToneEngine.NATIVE_POLY_TYPES.has(synthType) || SynthRegistry.packageOf(synthType) !== undefined;
    if (isNativePoly && config.monophonic !== true) {
      // Same note still held: release it first. Overwriting its map entry would orphan that
      // voice, so no later release (or releaseAllPolyNotes) could ever stop it.
      if (this.liveVoiceAllocation.has(note) && !slide) this.triggerPolyNoteRelease(instrumentId, note, config);
      // Track active notes for release
      this.liveVoiceAllocation.set(note, -1); // -1 = using shared instance
      // Use shared instance (channelIndex undefined)
      // Use immediate time if isLive
      const triggerTime = config.isLive ? this.getImmediateTime() : 0;
      this.triggerNoteAttack(instrumentId, note, triggerTime, velocity, config, undefined, accent, slide);
      return;
    }

    // WASM monophonic synths: Always use shared instance to avoid expensive per-note
    // WASM instantiation. These synths handle note transitions internally
    // (e.g., Open303 uses noteList for slide/trigger behavior per Classic-Naive MIDI).
    // Creating separate instances per note causes: orphaned audio, parameter updates
    // going to wrong instances, and unnecessary WASM init overhead.
    if (synthType === 'TB303' || synthType === 'Buzz3o3') {
      // Monophonic: release previous notes unless sliding
      if (!slide) {
        this.releaseAllPolyNotes(instrumentId, config);
      }
      // Use shared instance (channelIndex undefined → key = instrumentId--1)
      this.liveVoiceAllocation.set(note, -1);
      const triggerTime = config.isLive ? this.getImmediateTime() : 0;
      this.triggerNoteAttack(instrumentId, note, triggerTime, velocity, config, undefined, accent, slide);
      return;
    }

    // For other monophonic synths, allocate separate channel/instance
    // Check if this note is already playing
    if (this.liveVoiceAllocation.has(note)) {
      // For slide, we don't release - we glide to the new pitch
      if (!slide) {
        // Release the old voice first
        this.triggerPolyNoteRelease(instrumentId, note, config);
      }
    }

    // Allocate a voice channel (with stealing if all voices busy)
    const channelIndex = this.voiceAllocator.allocate(note, instrumentId, velocity);
    this.liveVoiceAllocation.set(note, channelIndex);

    // Get immediate time for lowest latency triggering
    const immediateTime = this.getImmediateTime();

    // Trigger the note on this channel (creates separate instance for monophonic synths)
    // Pass accent and slide flags for 303 behavior
    this.triggerNoteAttack(instrumentId, note, immediateTime, velocity, config, undefined, accent, slide, channelIndex);
  }

  /**
   * Release a polyphonic note - frees the voice channel
   */
  public triggerPolyNoteRelease(
    instrumentId: number,
    note: string,
    config: InstrumentConfig
  ): void {
    const channelIndex = this.liveVoiceAllocation.get(note);
    if (channelIndex === undefined) {
      return; // Note wasn't playing
    }

    this.liveVoiceAllocation.delete(note);

    if (channelIndex === -1 && keySampleRingsOut(mappedSampleConfig(keyVoiceConfig(config), note))) return;

    const immediateTime = config.isLive ? this.getImmediateTime() : 0;

    if (channelIndex === -1) {
      // Native polyphonic synth - release on shared instance
      this.triggerNoteRelease(instrumentId, note, immediateTime, config);
    } else {
      // Allocated voice channel - release on specific instance
      // Mark voice as releasing (lowers priority for stealing)
      this.voiceAllocator.markReleasing(channelIndex);
      this.triggerNoteRelease(instrumentId, note, immediateTime, config, channelIndex);
      // Free the voice after release envelope completes
      setTimeout(() => {
        this.voiceAllocator.free(channelIndex);
      }, 100);
    }
  }

  /**
   * Release all polyphonic voices
   */
  public releaseAllPolyNotes(instrumentId: number, config: InstrumentConfig): void {
    for (const [note, channelIndex] of this.liveVoiceAllocation.entries()) {
      if (channelIndex === -1) {
        // Native polyphonic synth
        this.triggerNoteRelease(instrumentId, note, 0, config);
      } else {
        // Allocated voice channel
        this.triggerNoteRelease(instrumentId, note, 0, config, channelIndex);
        this.voiceAllocator.free(channelIndex);
      }
    }
    this.liveVoiceAllocation.clear();
  }

  /**
   * Check if polyphonic mode has any active notes
   */
  public hasActivePolyNotes(): boolean {
    return this.liveVoiceAllocation.size > 0;
  }

  private getBridgeSlotForInstrument(instrumentId: number, channelIndex?: number): number {
    const key = this.getInstrumentKey(instrumentId, channelIndex);
    const legacyKey = this.getInstrumentKey(instrumentId, -1);
    return this.bridgeSlots.get(key)
      ?? this.bridgeSlots.get(legacyKey)
      ?? 0;
  }

  /** The bridge key still waiting for the store or the connection: a release follows it. */
  private bridgeAttack: Promise<void> | null = null;

  /** Send noteOn to the Kontakt AU bridge. A key waits for the bridge to connect; a song note does not, played late it would be wrong. */
  private sendKontaktNoteOn(midiNote: number, midiVel: number, slot: number, keyed: boolean): void {
    const send = (): boolean => {
      const state = this._kontaktStore?.getState();
      if (state?.bridgeStatus !== 'ready') return false;
      try { state.noteOn(midiNote, midiVel, 0, slot); } catch { /* */ }
      return true;
    };
    if (!this.bridgeAttack && send()) return;
    if (!keyed && this._kontaktStore) {
      if (send()) return;
      void this._kontaktStore.getState().connect().catch(() => { /* bridge not running */ });
      return;
    }
    const attack: Promise<void> = (this.bridgeAttack ?? Promise.resolve())
      .then(() => import('@stores/useKontaktStore'))
      .then(async ({ useKontaktStore }) => {
        this._kontaktStore = useKontaktStore;
        if (send()) return;
        const connected = useKontaktStore.getState().connect();
        if (!keyed) return void connected.catch(() => { /* bridge not running */ });
        await connected;
        send();
      })
      .catch(() => { /* bridge not running */ })
      .then(() => { if (this.bridgeAttack === attack) this.bridgeAttack = null; });
    this.bridgeAttack = attack;
  }

  /** Send noteOff to the Kontakt AU bridge, behind a key still waiting for it (synchronous when store is cached). */
  private sendKontaktNoteOff(note: string | number, slot?: number): void {
    releaseAfterAttack(this.bridgeAttack, () => {
      const release = () => {
        const state = this._kontaktStore?.getState();
        if (state?.bridgeStatus !== 'ready') return;
        const midiNote = typeof note === 'string' ? noteToMidi(note) : note;
        try { state.noteOff(midiNote, 0, slot); } catch { /* */ }
      };
      if (this._kontaktStore) { release(); return; }
      // First call — store not cached yet, fall back to async
      void import('@stores/useKontaktStore').then(({ useKontaktStore }) => {
        this._kontaktStore = useKontaktStore;
        release();
      });
    });
  }

  /** A key-up on a tracker sample whose note ends by its own envelope and fadeout. False: the release route stops it. */
  private releaseShapedKey(voice: unknown, note: string, time: number | undefined, config: InstrumentConfig, channelIndex?: number): boolean {
    if (channelIndex !== undefined && channelIndex !== -1) return false; // the replayer's
    if (config.synthType !== 'Sampler' || sampleFades(config)) return false;
    const at = config.isLive ? this.getImmediateTime() : this.getSafeTime(time);
    return at !== null && releaseKeyNote(voice, note, at);
  }

  /**
   * Release a note (simpler version without config)
   */
  public releaseNote(instrumentId: number, note: string, time?: number, channelIndex?: number, config?: InstrumentConfig): void {
    if (config) config = mappedSampleConfig(keyVoiceConfig(config), note);
    if (config && keySampleRingsOut(config)) return;
    // Kontakt — route noteOff to bridge (no Tone.js instrument exists for Kontakt)
    // Check instrumentSynthTypes first (fast), then fall back to instrument store
    const waitingKey = this.getInstrumentKey(instrumentId, channelIndex);
    // A mapped sample of an instrument (XM, IT) has a voice of its own.
    const key = config?.metadata?.mappedSample ? this.getInstrumentKey(instrumentId, sharedKeyChannel(config)) : waitingKey;
    const legacyKey = this.getInstrumentKey(instrumentId, -1);
    const storedSynthType = this.instrumentSynthTypes.get(key) || this.instrumentSynthTypes.get(legacyKey);

    if (isAUBridgeSynthType(storedSynthType)) {
      const slot = this.getBridgeSlotForInstrument(instrumentId, channelIndex);
      this.sendKontaktNoteOff(note, slot);
      return;
    }

    // AU bridge instruments never create Tone.js instances, so instrumentSynthTypes
    // won't have an entry on first call. Check the instrument store as fallback.
    if (!storedSynthType) {
      void import('@stores/useInstrumentStore').then(({ useInstrumentStore }) => {
        const inst = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
        if (inst && isAUBridgeSynthType(inst.synthType)) {
          this.instrumentSynthTypes.set(key, inst.synthType);
          this.sendKontaktNoteOff(note, inst.bridgeSlotId ?? 0);
        }
      });
      // Can't determine synthType synchronously — if it's a bridge type, the async path handles it
    }
    if (this.releaseAfterRetry(waitingKey, note, (at) => this.releaseNote(instrumentId, note, at, channelIndex, config))) return;

    let instrument = this.instruments.get(key);

    // Fallback to legacy key if not found
    if (!instrument) {
      instrument = this.instruments.get(this.getInstrumentKey(instrumentId, -1));
    }

    if (!instrument) return;
    if (config && this.releaseShapedKey(instrument, note, time, config, channelIndex)) return;

    // Ensure we have a valid time
    const safeTime = this.getSafeTime(time);
    if (safeTime === null) {
      return; // Audio context not ready, skip release
    }

    // Check the stored synth type to determine release method
    const synthType = this.instrumentSynthTypes.get(key) ||
                      this.instrumentSynthTypes.get(this.getInstrumentKey(instrumentId, -1));

    if (releaseOneKey(instrument, note, safeTime, channelIndex)) return;

    // Handle sample-based instruments
    if (synthType === 'Sampler') {
      const sampler = instrument as Tone.Sampler;
      if (sampler.loaded && sampler.triggerRelease) {
        try {
          sampler.triggerRelease(note, safeTime);
        } catch { /* Silently ignore */ }
      }
      return;
    }

    if (synthType === 'Player' || synthType === 'GranularSynth') {
      // Player/GranularSynth use stop() instead of triggerRelease
      const player = instrument as Tone.Player | Tone.GrainPlayer;
      if (player.state === 'started') {
        try {
          player.stop(safeTime);
        } catch { /* Silently ignore */ }
      }
      return;
    }

    if (!(instrument as any).triggerRelease) return;

    // Mono-style synths use triggerRelease(time) - no note parameter
    const isMonoStyle = synthType === 'MonoSynth' ||
                        synthType === 'DuoSynth' ||
                        synthType === 'MetalSynth' ||
                        synthType === 'MembraneSynth' ||
                        synthType === 'NoiseSynth' ||
                        synthType === 'TB303' ||
                        synthType === 'Buzz3o3' ||
                        synthType === 'BuzzKick' ||
                        synthType === 'BuzzKickXP' ||
                        synthType === 'BuzzNoise' ||
                        synthType === 'BuzzTrilok' ||
                        synthType === 'Buzz4FM2F' ||
                        synthType === 'BuzzDynamite6' ||
                        synthType === 'BuzzM3' ||
                        synthType === 'DubSiren' ||
                        synthType === 'ReRebirth303' ||
                        synthType === 'Synare';

    try {
      if (isMonoStyle) {
        (instrument as any).triggerRelease(safeTime);
      } else {
        releaseToneNote(instrument, note, safeTime);
      }
    } catch {
      // Fallback: try without note if with note fails
      try {
        (instrument as any).triggerRelease(safeTime);
      } catch {
        // Silently ignore - note may have already been released
      }
    }
  }

  /**
   * Trigger note attack and release (one-shot)
   */
  public triggerNote(
    instrumentId: number,
    note: string,
    duration: number,
    time: number,
    velocity: number = 1,
    config: InstrumentConfig,
    accent?: boolean,
    slide?: boolean,
    channelIndex?: number,
    period?: number,
    sampleOffset?: number, // 9xx effect: start sample at byte offset
    nnaAction: number = 0,  // IT New Note Action: 0=Cut, 1=Cont, 2=Off, 3=Fade
    hammer?: boolean,       // TT-303 hammer: legato without pitch glide
    keyPitch?: number       // Up Rough Ting effect K: the key of a pad note of the song
  ): void {
    config = mappedSampleConfig(keyVoiceConfig(config), note);
    recordNoteTrigger('triggerNote', instrumentId, note, channelIndex, time);
    velocity = keyboardVelocity(config.metadata?.modPlayback, velocity, this.amigaPeriodSong, period);
    period = keyboardPeriod(config.metadata?.modPlayback, note, this.amigaPeriodSong, period, config.sample?.detune);
    const safeTime = this.getSafeTime(time);
    if (safeTime === null) {
      if (ToneEngine.NOTE_DEBUG) {
        console.warn(`[NOTE] ✗ DROPPED (context not ready) id=${instrumentId} ${config.synthType} ${note} ch=${channelIndex}`);
      }
      return;
    }

    if (ToneEngine.NOTE_DEBUG) {
      console.log(`[NOTE] ▶ trigger id=${instrumentId} ${config.synthType} ${note} ch=${channelIndex} dur=${duration.toFixed(3)} vel=${velocity.toFixed(2)}`);
    }

    // AU bridge instruments — route MIDI via bridge WebSocket
    if (isAUBridgeSynthType(config.synthType)) {
      const instrumentKey = this.getInstrumentKey(instrumentId, channelIndex);
      this.instrumentSynthTypes.set(instrumentKey, config.synthType!);
      const slot = config.bridgeSlotId ?? 0;
      this.bridgeSlots.set(instrumentKey, slot);
      if (channelIndex !== undefined) {
        const prevNotesBySlot = this.kontaktChannelNotes?.get(channelIndex);
        const prevNotes = prevNotesBySlot?.get(slot);
        if (prevNotes && prevNotes.size > 0) {
          for (const prevNote of prevNotes) {
            this.sendKontaktNoteOff(prevNote, slot);
          }
          prevNotes.clear();
        }
      }
      const midiNote = typeof note === 'string' ? noteToMidi(note) : note;
      this.sendKontaktNoteOn(midiNote, Math.round(velocity * 127), slot, false);
      // Track active note per channel for proper release on next note
      if (channelIndex !== undefined) {
        if (!this.kontaktChannelNotes.has(channelIndex)) this.kontaktChannelNotes.set(channelIndex, new Map());
        const channelSlots = this.kontaktChannelNotes.get(channelIndex)!;
        if (!channelSlots.has(slot)) channelSlots.set(slot, new Set());
        channelSlots.get(slot)!.add(midiNote);
      }
      return;
    }

    if (isSynthTypeMissing(config.synthType)) return;
    const instrument = this.getInstrument(instrumentId, config, channelIndex);
    if (instrument && this.isSongNoteOfLateSynth(channelIndex, instrument)) return;
    if (!instrument) {
      if (ToneEngine.NOTE_DEBUG) {
        console.warn(`[NOTE] ✗ DROPPED (no instrument) id=${instrumentId} ${config.synthType} ${note} ch=${channelIndex}`);
      }
      return;
    }
    modulationNoteOn(instrumentId, instrument, safeTime);
    if (instrument instanceof MAMEBaseSynth) instrument.setSampleOffset(sampleOffset ?? 0);
    if (instrument instanceof D50Synth) instrument.setChannel(channelIndex);
    
    if (channelIndex !== undefined) {
      this.keepChannelKey(channelIndex, instrument, note, safeTime);
      // 1. Handle Past Note Actions (NNA)
      let voices = this.activeVoices.get(channelIndex) || [];

      if (nnaAction === 0) { // CUT (Standard MOD/XM/S3M behavior)
        // IMPORTANT: Don't stop voices that use the same instrument instance as the new note
        // This prevents mono synths (like FurnaceSynth) from having keyOff called right after keyOn
        // Stop non-matching voices and compact in-place (avoids filter() allocation)
        let writeIdx = 0;
        for (let i = 0; i < voices.length; i++) {
          if (voices[i].instrument === instrument) {
            voices[writeIdx++] = voices[i];
          } else {
            this.stopVoice(voices[i], safeTime);
          }
        }
        voices.length = writeIdx;
      } else {
        // IT NNA: Continue, Note Off, or Fade
        for (let i = 0; i < voices.length; i++) {
          if (nnaAction === 2) voices[i].volumeEnv.keyOff(); // Note Off
          if (nnaAction === 3) {
            voices[i].isKeyOff = true; // Start fadeout
            // Use instrument's fadeout rate if available
            if (voices[i].fadeoutStep === 0) voices[i].fadeoutStep = 1024; // Default approx 1/64
          }
        }
      }

      // 2. Create independent playback node for this voice
      // This is essential for IT NNA so overlapping notes have separate envelopes/filters
      let voiceNode: Tone.ToneAudioNode | DevilboxSynth;
      if (config.synthType === 'Sampler' || config.synthType === 'Player') {
        const playerInst = instrument as Tone.Player;
        voiceNode = new Tone.Player(playerInst.buffer);
        // FIX: Copy looping settings from parent instrument
        (voiceNode as Tone.Player).loop = playerInst.loop;
        (voiceNode as Tone.Player).loopStart = playerInst.loopStart;
        (voiceNode as Tone.Player).loopEnd = playerInst.loopEnd;
      } else {
        // Synth included: its per-channel instance owns the channel's effect chain
        // (a per-voice Tone.Synth clone would bypass it).
        voiceNode = instrument; // Fallback for specialized synths (mono synths like FurnaceSynth)
      }

      // 3. Create new voice state and routing chain
      // Enforce per-channel voice limit (stop oldest voices if over limit)
      const maxV = this.channelMaxVoices.get(channelIndex) || 0;
      if (maxV > 0) {
        while (voices.length >= maxV) {
          const oldest = voices.shift();
          if (oldest) this.stopVoice(oldest, safeTime);
        }
      }

      // For mono synths where voiceNode === instrument, check if voice already exists
      const existingVoiceIndex = voices.findIndex(v => v.instrument === voiceNode);
      if (existingVoiceIndex >= 0) {
        // Mono synth: reuse existing voice entry, just update the note
        voices[existingVoiceIndex].note = note;
      } else {
        // Create new voice entry
        try {
          const voice = this.createVoice(channelIndex, voiceNode, note, config);
          if (!isDevilboxSynth(voiceNode)) {
            attachVoiceSource(voice, this.voiceSource(instrumentId, channelIndex, voiceNode, instrument, config, voice));
            takeOverVoiceSource(voice, safeTime);
          }
          // DevilboxSynths: audio flows via buildInstrumentEffectChain → channel synth lane
          voices.push(voice);
        } catch (voiceErr) {
          console.error(`[ToneEngine] createVoice failed for ch=${channelIndex} type=${config.synthType}:`, voiceErr);
          // Still try to trigger the sound even without voice routing
        }
      }
      this.activeVoices.set(channelIndex, voices);

      // 4. Trigger the playback
      try {
        if (voiceNode instanceof Tone.Player) {
          // Apply velocity as volume
          setSampleNote(voiceNode, config, velocity);

          if (config.metadata?.modPlayback?.usePeriodPlayback && period) {
            const modPlayback = config.metadata.modPlayback;
            const frequency = modPlayback.periodMultiplier / period;
            const sampleRate = config.sample?.sampleRate || 8363;
            const playbackRate = frequency / sampleRate;
            // Apply global playback rate multiplier for pitch shifting
            (voiceNode as unknown as { playbackRate: number }).playbackRate = playbackRate * this.globalPlaybackRate;
          } else {
            // FIX: Handle non-period playback for voice nodes (matches triggerNoteAttack)
            const baseNote = config.sample?.baseNote || DEFAULT_SAMPLE_BASE_NOTE;
            const baseFreq = cachedFrequency(baseNote);
            const targetFreq = cachedFrequency(note);
            const playbackRate = (targetFreq / baseFreq) * centsRatio(config.sample?.detune);
            // Apply global playback rate multiplier for pitch shifting
            (voiceNode as unknown as { playbackRate: number }).playbackRate = playbackRate * this.globalPlaybackRate;
          }
          // sampleOffset is in frames at the ORIGINAL sample rate (8363 Hz for MOD/XM).
          // The decoded buffer runs at the AudioContext rate (44100 Hz) — do NOT use that.
          // pt2-clone bounds check: if sampleOffset >= total sample length, play from beginning.
          const origRate = config.sample?.sampleRate || 8363;
          const bufferDuration = voiceNode.buffer?.duration ?? 0;
          let offset = 0;
          if (sampleOffset && sampleOffset > 0 && bufferDuration > 0) {
            const bufferFrames = bufferDuration * origRate;
            if (sampleOffset < bufferFrames) {
              offset = Math.min(sampleOffset / origRate, bufferDuration - 0.001);
            }
            // else: offset >= sample length → play from beginning (pt2-clone behavior)
            console.log(`[9xx:voice] sampleOffset=${sampleOffset} origRate=${origRate} bufferDur=${bufferDuration.toFixed(4)}s bufferFrames=${Math.round(bufferFrames)} → timeOffset=${offset.toFixed(4)}s ${sampleOffset >= bufferFrames ? '(CLAMPED TO 0 — offset >= length!)' : ''}`);
          }
          voiceNode.start(safeTime, offset);
        } else if ((voiceNode as any).triggerAttack) {
          // Safety: ensure DevilboxSynth output gain isn't stuck at 0
          if (isDevilboxSynth(voiceNode)) {
            const gain = (voiceNode.output as GainNode).gain;
            if (gain.value === 0) restoreInstrumentOutputGain(voiceNode, gain);
          }
          // Set chip channel on FurnaceSynth before triggering (for multi-channel tracker playback)
          if (voiceNode instanceof FurnaceSynth && channelIndex !== undefined) {
            const maxCh = FurnaceSynth.getMaxChannels(voiceNode.getChipType());
            voiceNode.setChannelIndex(chipChannelFor(channelIndex, maxCh, config.furnace));
          }
          // Set chip channel on FurnaceDispatchSynth (for C64/GB/NES multi-channel tracker playback)
          if (voiceNode instanceof FurnaceDispatchSynth && channelIndex !== undefined) {
            voiceNode.setSongChannel(channelIndex, config.furnace);
          }
          // Set chip channel on OPL3Synth (for multi-timbral AdLib tracker playback)
          if (voiceNode instanceof OPL3Synth && channelIndex !== undefined) {
            voiceNode.setChannel(channelIndex % 18);
          }
          // NoiseSynth and MetalSynth don't take note parameter: triggerAttack(time, velocity)
          if (config.synthType === 'NoiseSynth' || config.synthType === 'MetalSynth') {
            const finalVelocity = accent ? Math.min(1, velocity * ToneEngine.ACCENT_BOOST) : velocity;
            (voiceNode as any).triggerAttack(safeTime, finalVelocity);
          } else if (voiceNode instanceof DB303Synth) {
            // DB303 / JC303 WASM engine (JC303Synth is DB303Synth): TD-3 accent, slide and hammer
            this.recordChannelNote(cachedFrequency(note), safeTime, channelIndex, instrumentId);
            voiceNode.triggerAttack(note, safeTime, velocity, accent, slide, hammer);
          } else if (isTd3Voice(voiceNode)) {
            this.recordChannelNote(cachedFrequency(note), safeTime, channelIndex, instrumentId);
            voiceNode.triggerAttack(note, safeTime, velocity, accent, slide, hammer);
          } else {
            // Standard synths - apply slide/accent for 303-style effects
            const targetFreq = cachedFrequency(note);
            const finalVelocity = this.applySlideAndAccent(
              voiceNode, targetFreq, safeTime, velocity,
              accent, slide, channelIndex, instrumentId
            );
            if ((voiceNode as any).songAttack) (voiceNode as any).songAttack(note, safeTime, finalVelocity, keyPitch, channelIndex);
            else (voiceNode as any).triggerAttack(note, safeTime, finalVelocity);
          }
        }
      } catch (e) {
        console.error(`[ToneEngine] Voice trigger error:`, e);
      }

      // Apply global detune to newly triggered synth voices (Wxx pitch slide)
      if (this.globalDetuneCents !== 0 && !isDevilboxSynth(voiceNode)) {
        if ((voiceNode as any).detune?.value !== undefined) {
          (voiceNode as any).detune.value = this.globalDetuneCents;
        } else if ((voiceNode as any).set) {
          try { (voiceNode as any).set({ detune: this.globalDetuneCents }); } catch { /* */ }
        }
      }

      return; // Handled via voice system
    }

    // Safety: ensure DevilboxSynth output gain hasn't been stuck at 0
    // (can happen if releaseAll gain-restore races with instrument disposal/recreation)
    if (isDevilboxSynth(instrument)) {
      const gain = (instrument.output as GainNode).gain;
      if (gain.value === 0) restoreInstrumentOutputGain(instrument, gain);
    }

    try {
      // Fallback for non-channel triggers (like pre-listening)
      if (instrument instanceof DB303Synth) {
        // JC303Synth is DB303Synth: one branch, so hammer (TT-303 legato without glide) reaches both
        instrument.triggerAttackRelease(note, duration, safeTime, velocity, accent, slide, hammer);
      } else if (config.synthType === 'NoiseSynth') {
        // NoiseSynth doesn't take note parameter: triggerAttackRelease(duration, time, velocity)
        (instrument as Tone.NoiseSynth).triggerAttackRelease(duration, safeTime, velocity);
      } else if (config.synthType === 'MetalSynth') {
        // MetalSynth replaced with NoiseSynth - doesn't take note parameter
        (instrument as Tone.NoiseSynth).triggerAttackRelease(duration, safeTime, velocity);
      } else if (config.synthType === 'MembraneSynth') {
        // MembraneSynth replaced with regular Synth for performance
        (instrument as Tone.Synth).triggerAttackRelease(note, duration, safeTime, velocity);
      } else if (config.synthType === 'GranularSynth') {
        // GrainPlayer uses start/stop instead of triggerAttackRelease
        const grainPlayer = instrument as Tone.GrainPlayer;
        if (grainPlayer.buffer && grainPlayer.buffer.loaded) {
          // Apply velocity as volume
          setSampleNote(grainPlayer, config, velocity);

          // Check if this is a MOD/XM sample with period-based playback
          if (config.metadata?.modPlayback?.usePeriodPlayback && period) {
            // Calculate playback rate from Amiga period
            const modPlayback = config.metadata.modPlayback;
            let finetunedPeriod = period;

            if (modPlayback.finetune !== 0) {
              // Use ProTracker period table lookup for 100% accuracy
              // PERFORMANCE FIX: Use static import instead of dynamic require()
              const noteIndex = periodToNoteIndex(period, 0);
              if (noteIndex >= 0) {
                // Look up finetuned period from table
                finetunedPeriod = getPeriodExtended(noteIndex, modPlayback.finetune);
              }
            }

            const frequency = modPlayback.periodMultiplier / finetunedPeriod;
            // Use the sample's original rate (8363 Hz for MOD), NOT the audio context rate
            const sampleRate = config.sample?.sampleRate || 8363;
            const playbackRate = frequency / sampleRate;
            // Apply global playback rate multiplier for pitch shifting
            (grainPlayer as unknown as { playbackRate: number }).playbackRate = playbackRate * (config.granular?.playbackRate || 1) * this.globalPlaybackRate;
          } else {
            // Calculate pitch shift from note (C4 = base pitch)
            const baseNote = cachedFrequency('C4');
            const targetFreq = cachedFrequency(note);
            const playbackRate = targetFreq / baseNote;
            // Apply global playback rate multiplier for pitch shifting
            (grainPlayer as unknown as { playbackRate: number }).playbackRate = playbackRate * (config.granular?.playbackRate || 1) * this.globalPlaybackRate;
          }
          grainPlayer.start(safeTime);
          grainPlayer.stop(safeTime + duration);
        }
      } else if (config.synthType === 'Player' ||
                 (config.synthType === 'Sampler' && config.sample?.loop) ||
                 (config.synthType === 'Sampler' && config.metadata?.modPlayback?.usePeriodPlayback)) {
        // Player uses start instead of triggerAttackRelease
        // Also handle looping Samplers and MOD/XM samples which are converted to Players at creation time
        const player = instrument as Tone.Player;
        if (player.buffer && player.buffer.loaded) {
          // Apply accent: boost velocity for louder/punchier sound
          const finalVelocity = accent ? Math.min(1, velocity * ToneEngine.ACCENT_BOOST) : velocity;
          // Apply velocity as volume (Player doesn't have velocity parameter like Sampler)
          setSampleNote(player, config, finalVelocity);

          // Check if this is a MOD/XM sample with period-based playback
          if (config.metadata?.modPlayback?.usePeriodPlayback && period) {
            // Calculate playback rate from Amiga period
            const modPlayback = config.metadata.modPlayback;
            let finetunedPeriod = period;

            if (modPlayback.finetune !== 0) {
              // Use ProTracker period table lookup for 100% accuracy
              // PERFORMANCE FIX: Use static import instead of dynamic require()
              const noteIndex = periodToNoteIndex(period, 0);
              if (noteIndex >= 0) {
                // Look up finetuned period from table
                finetunedPeriod = getPeriodExtended(noteIndex, modPlayback.finetune);
              }
            }

            const frequency = modPlayback.periodMultiplier / finetunedPeriod;
            // Use the sample's original rate (8363 Hz for MOD), NOT the audio context rate
            const sampleRate = config.sample?.sampleRate || 8363;
            const playbackRate = frequency / sampleRate;
            // Apply global playback rate multiplier for pitch shifting
            const finalRate = playbackRate * this.globalPlaybackRate;
            (player as unknown as { playbackRate: number }).playbackRate = finalRate;
          } else if (config.metadata?.modPlayback?.usePeriodPlayback && !period) {
            // No period provided for period-based instrument — play at natural rate (1.0x).
            // This resets any stale playbackRate from previous playback, so the sample
            // always sounds at its recorded pitch during instrument preview.
            (player as unknown as { playbackRate: number }).playbackRate = this.globalPlaybackRate;
          } else {
            // Normal (non-period) playback - calculate pitch from note
            const baseNote = cachedFrequency('C4');
            const targetFreq = cachedFrequency(note);
            const playbackRate = targetFreq / baseNote;
            // Apply global playback rate multiplier for pitch shifting
            (player as unknown as { playbackRate: number }).playbackRate = playbackRate * this.globalPlaybackRate;
          }

          // Apply sample offset (9xx command) if present.
          // sampleOffset is in frames at the ORIGINAL sample rate (8363 Hz for MOD/XM).
          // The decoded buffer runs at the AudioContext rate — do NOT use player.buffer.sampleRate.
          // pt2-clone bounds check: if sampleOffset >= total sample length, play from beginning.
          const origSampleRate = config.sample?.sampleRate || 8363;
          let startOffset = 0;
          if (sampleOffset && sampleOffset > 0 && player.buffer) {
            const bufferFrames = player.buffer.duration * origSampleRate;
            if (sampleOffset < bufferFrames) {
              startOffset = Math.min(sampleOffset / origSampleRate, player.buffer.duration - 0.001);
            }
            // else: offset >= sample length → play from beginning (pt2-clone behavior)
            console.log(`[9xx:player] sampleOffset=${sampleOffset} origRate=${origSampleRate} bufferDur=${player.buffer.duration.toFixed(4)}s bufferFrames=${Math.round(bufferFrames)} → startOffset=${startOffset.toFixed(4)}s loop=${player.loop} ${sampleOffset >= bufferFrames ? '(CLAMPED TO 0 — offset >= length!)' : ''}`);
          }

          // For looping samples: DON'T schedule a stop - let them loop until new note or stop button
          // For non-looping samples: Stop after duration
          if (player.loop) {
            // Stop any previously playing looping sample on this channel
            if (channelIndex !== undefined) {
              const prevPlayer = this.channelActivePlayer.get(channelIndex);
              if (prevPlayer && prevPlayer.state === 'started') {
                prevPlayer.stop(safeTime); // Stop at the same time new note starts
              }
              this.channelActivePlayer.set(channelIndex, player);
            }
            player.start(safeTime, startOffset);
            // Looping samples play until replaced by a new note or explicit stop
          } else {
            player.start(safeTime, startOffset);
            player.stop(safeTime + duration);
          }
        }
      } else if (config.synthType === 'Sampler' && !config.sample?.loop) {
        // Non-looping Sampler needs loaded samples
        // (Looping samples are handled as Players above)
        const sampler = instrument as Tone.Sampler;

        if (sampler.loaded) {

          // Reference-based slicing: Check if this is a sliced instrument
          const isSlicedSample = config.sample?.sliceStart !== undefined && config.sample?.sliceEnd !== undefined;

          if (isSlicedSample) {
            // Play only the slice range using Tone.Player
            const baseNote = config.sample?.baseNote || DEFAULT_SAMPLE_BASE_NOTE;
            const samplerInternal = sampler as unknown as { _buffers?: { get?: (note: string) => Tone.ToneAudioBuffer | undefined; _buffers?: Record<string, Tone.ToneAudioBuffer> } };
            const buffer = samplerInternal._buffers?.get?.(baseNote) ||
                           samplerInternal._buffers?._buffers?.[baseNote];

            // A slice that holds its own audio (sliceWav) is the whole buffer: no range to play.
            // A slice in seconds of the whole break; seconds survive the decoder's resample to the context rate.
            const range = buffer ? sliceSeconds(config.sample, buffer.duration, buffer.sampleRate) : null;
            if (buffer && range) {
              // A reversed slice is its own buffer, from its start.
              const reversed = config.sample!.reverse ? reversedSlice(buffer, range) : null;
              const startTime = reversed ? 0 : range.start;
              const sliceDuration = range.end - range.start;

              try {
                // Create a one-shot Player for this slice
                const slicePlayer = new Tone.Player({
                  url: reversed ?? buffer,
                  volume: Tone.gainToDb(velocity) + getNormalizedVolume('Sampler', config.volume),
                });
                slicePlayer.connect(this.getInstrumentOutputDestination(instrumentId, false));

                // Calculate pitch adjustment for the note (relative to base note)
                const baseFreq = cachedFrequency(baseNote);
                const targetFreq = cachedFrequency(note);
                const playbackRate = (targetFreq / baseFreq) * centsRatio(config.sample?.detune);

                // Apply global playback rate multiplier for pitch shifting
                (slicePlayer as unknown as { playbackRate: number }).playbackRate = playbackRate * this.globalPlaybackRate;

                // Start at slice start, stop at slice end
                slicePlayer.start(safeTime, startTime);
                slicePlayer.stop(safeTime + Math.min(duration, sliceDuration));

                // Dispose after playback completes
                Tone.getTransport().scheduleOnce(() => {
                  slicePlayer.dispose();
                }, safeTime + duration + 0.1);

              } catch (e) {
                console.warn('[ToneEngine] Slice playback failed, falling back:', e);
                sampler.triggerAttackRelease(detunedNote(note, config.sample?.detune), duration, safeTime, velocity);
              }
            } else {
              sampler.triggerAttackRelease(detunedNote(note, config.sample?.detune), duration, safeTime, velocity);
            }
          } else if (sampleOffset && sampleOffset > 0) {
            // 9xx Sample offset: Use Player for offset support
            // Tone.Sampler doesn't support sample offset, so we create a one-shot Player
            const baseNote = config.sample?.baseNote || DEFAULT_SAMPLE_BASE_NOTE;
            const samplerInternal = sampler as unknown as { _buffers?: { get?: (note: string) => Tone.ToneAudioBuffer | undefined; _buffers?: Record<string, Tone.ToneAudioBuffer> } };
            const buffer = samplerInternal._buffers?.get?.(baseNote) ||
                           samplerInternal._buffers?._buffers?.[baseNote];

            if (buffer && buffer.duration) {
              // sampleOffset is in frames at the ORIGINAL sample rate (8363 Hz for MOD/XM).
              // buffer.sampleRate is the decoded AudioContext rate — do NOT use it here.
              const origRate = config.sample?.sampleRate || 8363;
              const timeOffset = sampleOffset / origRate;
              console.log(`[9xx:sampler] sampleOffset=${sampleOffset} origRate=${origRate} bufferDur=${buffer.duration.toFixed(4)}s → timeOffset=${timeOffset.toFixed(4)}s baseNote=${baseNote} note=${note}`);

              // Clamp offset to buffer duration
              const clampedOffset = Math.min(timeOffset, buffer.duration - 0.001);

              // Create a one-shot Player for this offset playback
              try {
                const offsetPlayer = new Tone.Player({
                  url: buffer,
                  volume: Tone.gainToDb(velocity) + getNormalizedVolume('Sampler', config.volume),
                });
                offsetPlayer.connect(this.getInstrumentOutputDestination(instrumentId, false));

                // Calculate pitch adjustment for the note (relative to base note)
                const baseFreq = cachedFrequency(baseNote);
                const targetFreq = cachedFrequency(note);
                const playbackRate = (targetFreq / baseFreq) * centsRatio(config.sample?.detune);

                // Apply global playback rate multiplier for pitch shifting
                (offsetPlayer as unknown as { playbackRate: number }).playbackRate = playbackRate * this.globalPlaybackRate;

                // Start at offset, stop after duration
                offsetPlayer.start(safeTime, clampedOffset);
                offsetPlayer.stop(safeTime + duration);

                // Dispose after playback completes
                Tone.getTransport().scheduleOnce(() => {
                  offsetPlayer.dispose();
                }, safeTime + duration + 0.1);

              } catch (e) {
                console.warn('[ToneEngine] Sample offset Player creation failed, falling back:', e);
                sampler.triggerAttackRelease(detunedNote(note, config.sample?.detune), duration, safeTime, velocity);
              }
            } else {
              console.warn('[ToneEngine] Cannot apply sample offset - no buffer found');
              sampler.triggerAttackRelease(detunedNote(note, config.sample?.detune), duration, safeTime, velocity);
            }
          } else {
            // Normal playback without offset
            sampler.triggerAttackRelease(detunedNote(note, config.sample?.detune), duration, safeTime, velocity);
          }
        } else {
          console.warn('[ToneEngine] Sampler not loaded yet');
        }
      } else if (
        config.synthType === 'SuperSaw' ||
        config.synthType === 'PolySynth' ||
        config.synthType === 'Organ' ||
        config.synthType === 'ChipSynth' ||
        config.synthType === 'PWMSynth' ||
        config.synthType === 'StringMachine' ||
        config.synthType === 'FormantSynth'
      ) {
        // New synths with triggerAttackRelease interface
        // Apply slide/accent for mono synths (PolySynth can't slide between notes)
        if ((instrument as any).triggerAttackRelease) {
          const targetFreq = cachedFrequency(note);
          const finalVelocity = this.applySlideAndAccent(
            instrument, targetFreq, safeTime, velocity,
            accent, slide, channelIndex, instrumentId
          );
          (instrument as any).triggerAttackRelease(note, duration, safeTime, finalVelocity);
        }
      } else if (instrument instanceof WAMSynth) {
        (instrument as any).triggerAttackRelease(note, duration, safeTime, velocity);
      } else if (config.synthType === 'DrumMachine' || config.synthType === 'TR808' || config.synthType === 'TR909') {
        // DrumMachine - some drum types don't take note parameter
        // Apply accent (velocity boost) but not slide (drums don't pitch slide)
        if (config.synthType === 'TR808') {
          // The 808 has an ACCENT level knob: it gets the accent itself, not a velocity boost.
          (instrument as any).triggerAttackRelease(note, duration, safeTime, velocity, accent);
        } else if ((instrument as any).triggerAttackRelease) {
          const finalVelocity = accent ? Math.min(1, velocity * ToneEngine.ACCENT_BOOST) : velocity;
          (instrument as any).triggerAttackRelease(note, duration, safeTime, finalVelocity);
        }
      } else if ((instrument as any).triggerAttackRelease) {
        // Standard synths (Synth, MonoSynth, FMSynth, AMSynth, PluckSynth, DuoSynth, PolySynth)
        // Apply slide/accent for 303-style effects on all synths
        const targetFreq = cachedFrequency(note);
        const finalVelocity = this.applySlideAndAccent(
          instrument, targetFreq, safeTime, velocity,
          accent, slide, channelIndex, instrumentId
        );
        (instrument as any).triggerAttackRelease(note, duration, safeTime, finalVelocity);
      }
    } catch (error) {
      console.error(`[ToneEngine] Error triggering note for ${config.synthType}:`, error);
    }
  }

  /**
   * Schedule pattern events
   */
  public schedulePatternEvents(events: Array<{ instrumentId: number; note: string; duration: number; time: string; velocity: number; config: InstrumentConfig }>): void {
    // Clear any existing events for this pattern
    Tone.getTransport().cancel();

    // Schedule new events
    events.forEach((event) => {
      Tone.getTransport().schedule((time) => {
        this.triggerNote(
          event.instrumentId,
          event.note,
          event.duration,
          time,
          event.velocity,
          event.config
        );
      }, event.time);
    });
  }

  /**
   * Clear all scheduled events
   */
  public clearSchedule(): void {
    Tone.getTransport().cancel();
  }

  /**
   * Release all notes and stop all players - IMMEDIATELY silences everything
   */
  public releaseAll(): void {
    const now = Tone.now();

    this.instruments.forEach((instrument, key) => {
      try {
        // Handle Player/GrainPlayer - they use stop() not releaseAll()
        if (instrument instanceof Tone.Player || instrument instanceof Tone.GrainPlayer) {
          stopPlayerKeepLoop(instrument, now);
        } else if (instrument instanceof Tone.Sampler) {
          // Sampler: releaseAll() only triggers envelope release, looped samples keep playing
          // Force-stop all voices by accessing internal _activeSources
          (instrument as any).releaseAll(now);
          // Also try to stop all active buffer sources (internal Tone.js implementation detail)
          const activeSources = (instrument as any)._activeSources;
          if (activeSources && activeSources instanceof Map) {
            activeSources.forEach((sources: any[]) => {
              if (Array.isArray(sources)) {
                sources.forEach((source: any) => {
                  try {
                    if (source && typeof source.stop === 'function') {
                      source.stop(now + 0.05); // Stop after short fade
                    }
                  } catch { /* ignore */ }
                });
              }
            });
          }
        } else if (instrument instanceof JC303Synth) {
          // TB303 has its own release method
          instrument.releaseAll();
        } else if ((instrument as any).releaseAll) {
          // Synths use releaseAll()
          (instrument as any).releaseAll(now);
        } else if (isDevilboxSynth(instrument) && instrument.triggerRelease) {
          // DevilboxSynths don't have releaseAll(), use triggerRelease()
          instrument.triggerRelease!(undefined, now);
          // Also stop any active speech synthesis
          if (typeof (instrument as any).stopSpeaking === 'function') {
            (instrument as any).stopSpeaking();
          }
        }

        // CRITICAL: Force immediate silence by ramping volume to -Infinity
        // This prevents long release tails from continuing to sound
        const instAny = instrument as any;
        if (instAny.volume && typeof instAny.volume.rampTo === 'function') {
          // A second release inside the 100 ms restore window would read the
          // half-faded value and restore to it, losing level on every call.
          const pendingLevel = this.releaseRestoreVolumeDb.get(key);
          const currentVolume = pendingLevel !== undefined && this.releaseRestoreTimeouts.has(key)
            ? pendingLevel
            : instAny.volume.value;
          // Guard against null volume value (can happen if instrument is in bad state)
          if (currentVolume === null || currentVolume === undefined) {
            return; // Skip this instrument in forEach
          }
          // Cancel any scheduled automation before ramping to prevent conflicts
          if (typeof instAny.volume.cancelScheduledValues === 'function') {
            instAny.volume.cancelScheduledValues(now);
          }
          instAny.volume.rampTo(-Infinity, 0.05, now); // 50ms fade out
          // Cancel any pending restore for this key to prevent race conditions
          const prevTimeout = this.releaseRestoreTimeouts.get(key);
          if (prevTimeout) clearTimeout(prevTimeout);
          // Restore volume after fade for next playback
          this.releaseRestoreVolumeDb.set(key, currentVolume);
          const restore = () => {
            clearTimeout(this.releaseRestoreTimeouts.get(key));
            this.releaseRestoreTimeouts.delete(key);
            this.releaseRestoreVolumeDb.delete(key);
            this.releaseRestores.delete(key);
            try {
              if (instAny.volume) {
                restoreToneVolume(instAny.volume, currentVolume);
              }
            } catch {
              // Instrument may be disposed
            }
          };
          this.releaseRestoreTimeouts.set(key, setTimeout(restore, 100));
          this.releaseRestores.set(key, restore);
        } else if (isDevilboxSynth(instrument)) {
          // DevilboxSynths without .volume: ramp native GainNode to silence
          const outputGain = (instrument.output as GainNode).gain;
          // Cancel any pending restore to prevent race condition where
          // double-releaseAll captures gain=0 and permanently silences the instrument
          const prevTimeout = this.releaseRestoreTimeouts.get(key);
          if (prevTimeout) clearTimeout(prevTimeout);
          // The output gain carries the instrument's volume (instrumentOutputLevel.ts):
          // the restore goes back to that level, never to unity.
          const timeout = fadeOutThenRestoreInstrumentOutput(instrument, outputGain, now, () => {
            this.releaseRestoreTimeouts.delete(key);
            this.releaseRestores.delete(key);
          });
          this.releaseRestoreTimeouts.set(key, timeout);
          this.releaseRestores.set(key, () => {
            clearTimeout(timeout);
            this.releaseRestoreTimeouts.delete(key);
            this.releaseRestores.delete(key);
            try {
              restoreInstrumentOutputGain(instrument, outputGain);
            } catch {
              // Instrument may be disposed
            }
          });
        }
      } catch (e) {
        console.warn(`[ToneEngine] Error releasing instrument ${key}:`, e);
      }
    });

    this.endVoicesAndSlices(now);

    // Silence Furnace chip engine outputs — their audio flows through the shared
    // engine outputGain, not through individual synth .output GainNodes
    this.muteChipEngineOutputs(now);

    // Stop all active looping players before clearing the map
    // This is critical for samples with loops - they continue playing until explicitly stopped
    this.channelActivePlayer.forEach((player) => {
      try {
        stopPlayerKeepLoop(player, now);
      } catch { /* ignored */ }
    });
    this.channelPitchState.clear();
    this.channelActivePlayer.clear();
  }

  /** Stop and dispose every voice and slice player: their nodes belong to no instrument, so nothing else would. */
  private endVoicesAndSlices(now: number): void {
    // Stop all active voice clones (critical for 'Synth' type which creates per-note clones
    // that aren't in this.instruments — without this, cloned voices keep playing forever)
    // A mono voice IS a registered instrument, already released by the loop above: only its
    // routing nodes are torn down here, so Stop sends that instrument one all-notes-off, not two.
    const registered = new Set<unknown>(this.instruments.values());
    this.activeVoices.forEach((voices) => {
      for (const voice of voices) {
        try {
          if (registered.has(voice.instrument)) disposeVoiceNodes(voice);
          else this.stopVoice(voice, now);
        } catch { /* ignored */ }
      }
    });
    this.activeVoices.clear();

    // Stop and dispose all active slice players
    this.slicePlayersMap.forEach((player) => {
      try {
        if (player.state === 'started') {
          player.stop();
        }
        player.dispose();
      } catch {
        // Ignore errors during cleanup
      }
    });
    this.slicePlayersMap.clear();
  }

  private readonly chipEngineDuck = new EngineGainDuck();

  /**
   * Mute Furnace chip engine outputs for immediate silence on stop.
   * Chip engines share a single outputGain that isn't the individual synth's .output,
   * so releaseAll()'s per-instrument GainNode ramp doesn't affect them.
   * The restores live in `chipEngineDuck`, out of reach of
   * disposeAllInstruments() — see engineGainDuck.ts.
   */
  private muteChipEngineOutputs(now: number): void {
    if (this.nativeEngineRouting.has('FurnaceChipEngine')) {
      const gain = FurnaceChipEngine.getInstance().getNativeOutput();
      if (gain) this.chipEngineDuck.duck('FurnaceChipEngine', gain, now);
    }
    if (this.nativeEngineRouting.has('FurnaceDispatchEngine')) {
      const gain = FurnaceDispatchEngine.getInstance().getOrCreateSharedGain();
      if (gain) this.chipEngineDuck.duck('FurnaceDispatchEngine', gain, now);
    }
  }

  /**
   * Internal helper to dispose an instrument by its internal Map key
   */
  private disposeInstrumentByKey(key: number): void {
    // End this key's pending release fade before the key is reused: a release on the next instrument at
    // this key cancels the timer without running it, which left a shared WASM engine output at gain 0.
    this.releaseRestores.get(key)?.();
    const instrument = this.instruments.get(key);
    if (instrument) {
      // Remove from maps IMMEDIATELY so future triggers don't find it
      untrackToneVoices(instrument);
      this.instruments.delete(key);
      this.instrumentSynthTypes.delete(key);
      this.instrumentLoadingPromises.delete(key);
      this.pendingEffectChains.delete(key);

      // Release all notes on this synth before disposal
      try {
        if (!(instrument as any).disposed) {
          if ((instrument as any).releaseAll) (instrument as any).releaseAll();
          else if ((instrument as any).triggerRelease) (instrument as any).triggerRelease();
        }
      } catch {
        // Ignore release errors
      }

      // Re-route and dispose effects chain
      this.disposeInstrumentEffectChain(key);

      // Dispose the synth itself
      try {
        if (!(instrument as any).disposed) {
          instrument.dispose();
        }
      } catch {
        // Already disposed
      }
    }
  }

  /**
   * Dispose instrument by ID
   */
  public disposeInstrument(instrumentId: number): void {
    const keysToRemove: number[] = [];
    this.instruments.forEach((_instrument, key) => {
      if (instrumentIdFromKey(key) === instrumentId) {
        keysToRemove.push(key);
      }
    });

    keysToRemove.forEach((key) => {
      this.disposeInstrumentByKey(key);
    });
  }

  /**
   * Dispose ALL instruments in the engine (for clean module import).
   * Removes all audio nodes, effect chains, analysers, and type mappings.
   */
  public disposeAllInstruments(): void {
    // DIAGNOSTIC: trace who's calling disposeAllInstruments (debug MIDI silence on loop)
    console.warn(`[ToneEngine] disposeAllInstruments called, ${this.instruments.size} instruments`);
    console.trace('[ToneEngine] disposeAllInstruments caller');

    // End every pending release fade now, then drop the timers so none fires on a new instrument.
    // Only clearing them left a fade at 0 for good: the WASM engine singletons share one output
    // GainNode with every instrument synth of that engine, so the next instance (a standalone
    // SoundMon key after a page load) rendered into gain 0 until something else reopened it.
    this.endReleaseFades();
    this.releaseRestoreTimeouts.forEach((timeout) => clearTimeout(timeout));
    this.releaseRestoreTimeouts.clear();
    this.releaseRestoreVolumeDb.clear();
    this.releaseRestores.clear();
    this.instrumentOutputOverrides.clear();
    this._sunvoxOutputConnected = false;
    clearConnectedNativeOutputs();

    this.endVoicesAndSlices(Tone.now());
    const allKeys = Array.from(this.instruments.keys());
    allKeys.forEach((key) => {
      this.disposeInstrumentByKey(key);
    });
    this.instrumentSynthTypes.clear();
    this.instrumentLoadingPromises.clear();
    this.pendingEffectChains.clear();
    this.decodedAudioBuffers.clear();
    this.channelLastNote.clear();
    this.channelMuteStates.clear();
    this.channelPitchState.clear();
    // Stop all active looping players before clearing
    this.channelActivePlayer.forEach((player) => {
      try {
        stopPlayerKeepLoop(player);
      } catch { /* ignored */ }
    });
    this.channelActivePlayer.clear();
    this.lastTriggerTime = 0;
  }

  /**
   * Invalidate instrument (force recreation on next use)
   * Call this when instrument config changes
   */
  public invalidateInstrument(instrumentId: number): void {
    this.disposeInstrument(instrumentId);
  }

  /**
   * A sample's loop changed: put it on the sample Players that exist for this
   * instrument and on the voices still sounding from them, so a held note loops at
   * the new points at once (Tone forwards a Player's loop to its running sources).
   *
   * Returns false when the live Players cannot take it - a Tone.Sampler has no loop,
   * so turning a loop on needs the Player the next build makes - and the caller
   * invalidates instead. An instrument not built yet reads the config when it is.
   */
  public applySampleLoop(instrumentId: number, config: InstrumentConfig): boolean {
    const sample = config.sample;
    const loops = sampleLoops(sample);
    const players: Tone.Player[] = [];
    for (const [key, inst] of this.instruments) {
      if (instrumentIdFromKey(key) !== instrumentId || isMappedSampleKey(key)) continue;
      const type = this.instrumentSynthTypes.get(key);
      if (type === 'Player' && inst instanceof Tone.Player) { players.push(inst); continue; }
      if (type === 'Sampler' && !loops) continue; // a Sampler never looped; still does not
      return false;
    }
    for (const player of players) {
      const audio = player.buffer.get();
      if (!player.buffer.loaded || !audio) return false; // still decoding: rebuild reads the new loop
      // A ping-pong loop (before or after the edit) plays an unrolled buffer built from the decoded sample: rebuild.
      if (sample?.loopType === 'pingpong' || playsPingPong(player)) return false;
      applyLoopToPlayer(player, sample, audio);
      // Voices copy their Player's loop when a note starts (see triggerNote); those still sounding follow too.
      for (const voices of this.activeVoices.values()) {
        for (const voice of voices) {
          const v = voice.instrument;
          if (v instanceof Tone.Player && v !== player && v.buffer.get() === audio) applyLoopToPlayer(v, sample, audio);
        }
      }
    }
    return true;
  }

  /**
   * Update instrument with new config (dispose old, create new)
   */
  public updateInstrument(instrumentId: number, config: InstrumentConfig): void {
    // Dispose old instrument
    this.disposeInstrument(instrumentId);
    // Create new instrument with updated config
    this.getInstrument(instrumentId, config);
  }

  /**
   * Preview a slice of an audio sample
   * Creates a one-shot player for the specified frame range and plays it
   */
  public async previewSlice(
    instrumentId: number,
    startFrame: number,
    endFrame: number,
    /** The decoded sample when the caller has it (the editor does); skips the store lookup and decode. */
    buffer?: AudioBuffer,
  ): Promise<void> {
    // Ensure audio context is started
    await Tone.start();
    if (buffer) return this.playSliceBuffer(buffer, startFrame, endFrame);

    // Get the instrument config
    const instrumentStore = await import('../stores/useInstrumentStore').then(m => m.useInstrumentStore.getState());
    const instrument = instrumentStore.instruments.find(i => i.id === instrumentId);

    // Check for stored edited buffer first, then URL
    const storedBuffer = instrument?.sample?.audioBuffer;
    const sampleUrl = instrument?.sample?.url;

    if (!storedBuffer && !sampleUrl) {
      console.warn('[ToneEngine] Cannot preview slice: no sample buffer or URL');
      return;
    }

    try {
      let audioBuffer: AudioBuffer;

      if (storedBuffer) {
        // Use stored edited buffer
        audioBuffer = await this.decodeAudioData(storedBuffer);
      } else {
        // Fetch and decode from URL
        const response = await fetch(sampleUrl!);
        const arrayBuffer = await response.arrayBuffer();
        audioBuffer = await this.decodeAudioData(arrayBuffer);
      }

      await this.playSliceBuffer(audioBuffer, startFrame, endFrame);
    } catch (error) {
      console.error('[ToneEngine] Failed to preview slice:', error);
    }
  }

  /** One-shot of frames [startFrame, endFrame) of a buffer; a new slice cuts the one still playing. */
  private slicePreviewPlayer: Tone.Player | null = null;
  private async playSliceBuffer(audioBuffer: AudioBuffer, startFrame: number, endFrame: number): Promise<void> {
    try {
      const sampleRate = audioBuffer.sampleRate;
      const sliceLength = endFrame - startFrame;

      if (sliceLength <= 0) {
        console.warn('[ToneEngine] Invalid slice range');
        return;
      }

      // Create a buffer for just the slice
      const sliceBuffer = Tone.getContext().createBuffer(
        audioBuffer.numberOfChannels,
        sliceLength,
        sampleRate
      );

      // Copy the slice data
      for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
        const sourceData = audioBuffer.getChannelData(ch);
        const destData = sliceBuffer.getChannelData(ch);
        for (let i = 0; i < sliceLength; i++) {
          destData[i] = sourceData[startFrame + i];
        }
      }

      // Create a one-shot player
      try { this.slicePreviewPlayer?.stop(); } catch { /* already stopped */ }
      const player = new Tone.Player(sliceBuffer).toDestination();
      this.slicePreviewPlayer = player;
      player.start();

      // Auto-dispose after playback
      const durationMs = (sliceLength / sampleRate) * 1000 + 100;
      setTimeout(() => {
        try {
          player.stop();
          player.dispose();
        } catch {
          // May already be disposed
        }
      }, durationMs);

    } catch (error) {
      console.error('[ToneEngine] Failed to preview slice:', error);
    }
  }

  /**
   * Render one note of a Tone synth, dry: the baked sampler keeps the instrument's effects live,
   * so printing them too played them twice.
   */
  public async bakeInstrument(config: InstrumentConfig, duration: number = 2, note: string = "C4"): Promise<AudioBuffer> {
    // We use Tone.Offline to render the sound
    // Note: We create a fresh factory instance inside the offline context
    const result = await Tone.Offline(() => {
      // Create the instrument in the offline context
      const instrument = InstrumentFactory.createInstrument(config) as Tone.ToneAudioNode | DevilboxSynth;

      if (isDevilboxSynth(instrument)) {
        const bridge = new Tone.Gain(1);
        const nativeBridge = getNativeAudioNode(bridge as any);
        if (nativeBridge) instrument.output.connect(nativeBridge);
        bridge.toDestination();
      } else {
        // Most Tone synths are wrappers with connect() and no toDestination()
        (instrument as Tone.ToneAudioNode).connect(Tone.getDestination());
      }

      // Trigger the specific note
      if ((instrument as any).triggerAttack) {
        // Noise has no note: its triggerAttack takes the time first
        if (instrument instanceof Tone.NoiseSynth) instrument.triggerAttack(0);
        else (instrument as any).triggerAttack(note, 0);
        // Release after 1 second to allow for decay/release
        releaseToneNote(instrument, note, 1);
      }

      // Wait for the duration
    }, duration);

    return result as unknown as AudioBuffer;
  }

  /**
   * Live-bake a WASM/AudioWorklet synth by recording its output in real-time.
   * Unlike bakeInstrument() which uses Tone.Offline, this works with AudioWorklet synths
   * that require a real-time audio context.
   */
  public async liveBakeInstrument(
    instrumentId: number,
    config: InstrumentConfig,
    duration: number = 4,
    note: string = 'C4',
  ): Promise<AudioBuffer> {
    // Ensure synth is loaded and initialized
    await this.ensureInstrumentReady(config);

    const instrument = this.getInstrument(instrumentId, config);
    if (!instrument || !isDevilboxSynth(instrument)) {
      throw new Error(`[ToneEngine] liveBakeInstrument: instrument ${instrumentId} is not a DevilboxSynth`);
    }

    const synthOutput = instrument.output;

    // Disconnect synth output from normal signal chain (silent bake)
    // We disconnect ALL destinations — the effect chain bridge, synthBus, etc.
    try {
      synthOutput.disconnect();
    } catch {
      // May not be connected to anything yet
    }

    try {
      const buffer = await captureLiveAudio(
        synthOutput,
        () => {
          // Trigger note attack
          if (instrument.triggerAttack) {
            instrument.triggerAttack(note, undefined, 0.8);
          }
        },
        () => {
          // Release note
          if (!releaseOneKey(instrument, note) && instrument.triggerRelease) {
            instrument.triggerRelease(note);
          }
        },
        duration,
      );
      return buffer;
    } finally {
      // Reconnect synth to its normal signal chain by rebuilding the effect chain
      // This is the safest way to restore all connections (bridge, effects, analyser, bus)
      const key = this.getInstrumentKey(instrumentId, -1);
      const effectConfigs = config.effects || [];
      await this.buildInstrumentEffectChain(key, effectConfigs, instrument);
    }
  }

  /**
   * Live-bake a chord from a WASM synth.
   * Polyphonic synths: trigger all notes simultaneously, single capture.
   * Monophonic synths: capture each note sequentially, mix and normalize.
   */
  public async liveBakeChord(
    instrumentId: number,
    config: InstrumentConfig,
    notes: string[],
  ): Promise<AudioBuffer> {
    const isMono = MONO_WASM_SYNTHS.has(config.synthType || '');

    if (isMono) {
      // Sequential capture + mix for mono synths
      const buffers: AudioBuffer[] = [];
      for (const note of notes) {
        buffers.push(await this.liveBakeInstrument(instrumentId, config, 4, note));
      }
      return mixAndNormalize(buffers);
    }

    // Polyphonic: simultaneous capture
    await this.ensureInstrumentReady(config);

    const instrument = this.getInstrument(instrumentId, config);
    if (!instrument || !isDevilboxSynth(instrument)) {
      throw new Error(`[ToneEngine] liveBakeChord: instrument ${instrumentId} is not a DevilboxSynth`);
    }

    const synthOutput = instrument.output;

    try {
      synthOutput.disconnect();
    } catch {
      // May not be connected
    }

    try {
      const buffer = await captureLiveAudio(
        synthOutput,
        () => {
          // Trigger ALL chord notes simultaneously
          for (const note of notes) {
            if (instrument.triggerAttack) {
              instrument.triggerAttack(note, undefined, 0.8);
            }
          }
        },
        () => {
          // Release ALL notes
          for (const note of notes) {
            if (!releaseOneKey(instrument, note) && instrument.triggerRelease) {
              instrument.triggerRelease(note);
            }
          }
        },
        4,
      );
      return buffer;
    } finally {
      const key = this.getInstrumentKey(instrumentId, -1);
      const effectConfigs = config.effects || [];
      await this.buildInstrumentEffectChain(key, effectConfigs, instrument);
    }
  }

  /**
   * Update WAM parameters in real-time
   */
  // Extracted synth update context
  private get _synthCtx(): SynthUpdateContext {
    return {
      instruments: this.instruments,
      instrumentIdFromKey,
      getInstrumentKey: (id: number, ch: number) => this.getInstrumentKey(id, ch),
      invalidateInstrument: (id: number) => this.invalidateInstrument(id),
      getInstrument: (id: number, config: InstrumentConfig) => this.getInstrument(id, config),
      awaitEffectChain: (key: number) => this.pendingEffectChains.get(key) ?? Promise.resolve(),
    };
  }

  public updateWAMParameters(instrumentId: number, wamConfig: NonNullable<InstrumentConfig['wam']>): void { _updateWAMParameters(this._synthCtx, instrumentId, wamConfig); }
  public updateTB303Parameters(instrumentId: number, tb303Config: NonNullable<InstrumentConfig['tb303']>): void { _updateTB303Parameters(this._synthCtx, instrumentId, tb303Config); }
  public updateFurnaceInstrument(instrumentId: number, config: InstrumentConfig): void { _updateFurnaceInstrument(this._synthCtx, instrumentId, config); }
  public updateUpRoughSoftsynthParameters(instrumentId: number, cfg: NonNullable<InstrumentConfig['upRoughSoftsynth']>): void { _updateUpRoughSoftsynthParameters(this._synthCtx, instrumentId, cfg); }
  public updateHarmonicSynthParameters(instrumentId: number, harmonicConfig: NonNullable<InstrumentConfig['harmonicSynth']>): void { _updateHarmonicSynthParameters(this._synthCtx, instrumentId, harmonicConfig); }
  public getMAMESynthHandle(instrumentId: number): number { return _getMAMESynthHandle(this._synthCtx, instrumentId); }
  public setMAMEChipMacro(instrumentId: number, macro: MAMEMacroConfig): void { _setMAMEChipMacro(this._synthCtx, instrumentId, macro); }
  public getMAMEChipSynth(instrumentId: number): MAMEBaseSynth | null { return _getMAMEChipSynth(this._synthCtx, instrumentId); }
  public updateMAMEParameters(instrumentId: number, config: Partial<import('@typedefs/instrument').MAMEConfig>): void { _updateMAMEParameters(this._synthCtx, instrumentId, config); }
  public updateMAMEChipParam(instrumentId: number, key: string, value: number): void { _updateMAMEChipParam(this._synthCtx, instrumentId, key, value); }
  public loadMAMEChipPreset(instrumentId: number, program: number): void { _loadMAMEChipPreset(this._synthCtx, instrumentId, program); }
  public async updateMAMEChipTextParam(instrumentId: number, key: string, value: string): Promise<void> { return _updateMAMEChipTextParam(this._synthCtx, instrumentId, key, value); }
  public async speakMAMEChipText(instrumentId: number, text: string): Promise<void> { return _speakMAMEChipText(this._synthCtx, instrumentId, text); }
  public loadSynthROM(instrumentId: number, synthType: string, bank: number, data: Uint8Array): void { _loadSynthROM(this._synthCtx, instrumentId, synthType, bank, data); }
  public updateDubSirenParameters(instrumentId: number, config: NonNullable<InstrumentConfig['dubSiren']>): void { _updateDubSirenParameters(this._synthCtx, instrumentId, config); }
  public updateSpaceLaserParameters(instrumentId: number, config: NonNullable<InstrumentConfig['spaceLaser']>): void { _updateSpaceLaserParameters(this._synthCtx, instrumentId, config); }
  public updateV2Parameters(instrumentId: number, config: NonNullable<InstrumentConfig['v2']>): void { _updateV2Parameters(this._synthCtx, instrumentId, config); }
  public updateSynareParameters(instrumentId: number, config: NonNullable<InstrumentConfig['synare']>): void { _updateSynareParameters(this._synthCtx, instrumentId, config); }
  public updateFurnaceParameters(instrumentId: number, config: NonNullable<InstrumentConfig['furnace']>): void { _updateFurnaceParameters(this._synthCtx, instrumentId, config); }

  /**
   * The Furnace chip synth that plays a song channel of an instrument, with the chip channel
   * that song channel maps to (the same mapping the note trigger uses). Null for any other synth.
   */
  private furnaceDispatchSynthFor(instrumentId: number, channelIndex: number, config: InstrumentConfig): { synth: FurnaceDispatchSynth; chipChannel: number } | null {
    const synth = this.instruments.get(this.getInstrumentKey(instrumentId, channelIndex))
      ?? this.instruments.get(this.getInstrumentKey(instrumentId, -1));
    if (!(synth instanceof FurnaceDispatchSynth)) return null;
    // Also points the synth at the chip that owns this song channel (a second same-type chip).
    const chipChannel = synth.setSongChannel(channelIndex, config.furnace);
    return { synth, chipChannel };
  }

  /**
   * A cell effect of a tracker-made song, sent to the chip channel of the song channel through
   * FurnaceEffectRouter. Returns false when the instrument is not a Furnace chip synth.
   */
  public applyFurnaceCellEffect(instrumentId: number, channelIndex: number, config: InstrumentConfig, effect: number, param: number): boolean {
    const target = this.furnaceDispatchSynthFor(instrumentId, channelIndex, config);
    if (!target) return false;
    target.synth.applyEffect(effect, param, target.chipChannel);
    return true;
  }

  /** A raw dispatch command (the per-tick effect stepper's LEGATO) on a song channel's chip channel at an audio time. */
  public applyFurnaceChipCommand(instrumentId: number, channelIndex: number, config: InstrumentConfig, cmd: number, val1: number, val2: number, time?: number): boolean {
    const target = this.furnaceDispatchSynthFor(instrumentId, channelIndex, config);
    if (!target) return false;
    target.synth.sendCommand(cmd, target.chipChannel, val1, val2, time);
    return true;
  }

  /** Volume maximum of a song channel's chip channel (0 when it has no Furnace dispatch synth). */
  public furnaceChipVolumeMax(instrumentId: number, channelIndex: number, config: InstrumentConfig): number {
    const target = this.furnaceDispatchSynthFor(instrumentId, channelIndex, config);
    return target ? target.synth.chipVolumeMax(target.chipChannel) : 0;
  }

  /** The chip volume a 0-1 level gives on a song channel's chip channel (0 when it has no Furnace dispatch synth). */
  public furnaceChipVolumeOfLevel(instrumentId: number, channelIndex: number, config: InstrumentConfig, level: number): number {
    const target = this.furnaceDispatchSynthFor(instrumentId, channelIndex, config);
    return target ? target.synth.chipVolumeOfLevel(target.chipChannel, level) : 0;
  }

  /** A cell volume (0-1 level) on a song channel's chip channel, as a volume command. */
  public applyFurnaceCellVolume(instrumentId: number, channelIndex: number, config: InstrumentConfig, level: number): boolean {
    const target = this.furnaceDispatchSynthFor(instrumentId, channelIndex, config);
    if (!target) return false;
    target.synth.applyVolumeLevel(level, target.chipChannel);
    return true;
  }

  /**
   * Apply a tracker effect to a Furnace instrument.
   * Routes effect through FurnaceEffectRouter → FurnaceDispatchEngine.
   * @param instrumentId The instrument ID
   * @param effect Effect code (0x00-0xFF)
   * @param param Effect parameter (0x00-0xFF)
   * @param channel Optional channel (defaults to 0)
   * @returns true if effect was applied, false if instrument is not Furnace-based
   */
  public applyFurnaceEffect(instrumentId: number, effect: number, param: number, channel: number = 0): boolean {
    // Get the synth type for this instrument
    const synthType = this.instrumentSynthTypes.get(this.getInstrumentKey(instrumentId, -1));
    if (!synthType || !synthType.startsWith('Furnace')) {
      return false;
    }

    // Find the synth instance(s) for this instrument
    for (const [key, instrument] of this.instruments) {
      if (instrumentIdFromKey(key) !== instrumentId) continue;

      // Handle FurnaceDispatchSynth (has full effect routing via FurnaceEffectRouter)
      if (instrument instanceof FurnaceDispatchSynth) {
        instrument.applyEffect(effect, param, channel);
        return true;
      }

      // Handle FurnaceSynth (register-based, needs direct register writes)
      // For now, handle common effects that FurnaceSynth can process
      if (instrument instanceof FurnaceSynth) {
        this.applyFurnaceSynthEffect(instrument, effect, param);
        return true;
      }
    }

    return false;
  }

  /**
   * Apply an OPL-native effect (0x30-0x3F range) to an OPL3 instrument.
   * These are AdLib/HSC effects that control OPL registers directly:
   *   0x30 = set feedback (param 0-7)
   *   0x31 = carrier volume (param 0-15, scaled to 0-63)
   *   0x32 = modulator volume (param 0-15, scaled to 0-63)
   *   0x33 = instrument volume (param 0-15, sets both operators)
   */
  public applyOPLEffect(instrumentId: number, effect: number, param: number, _channel: number = 0): boolean {
    for (const [key, instrument] of this.instruments) {
      if (instrumentIdFromKey(key) !== instrumentId) continue;
      if (!(instrument instanceof OPL3Synth)) continue;

      switch (effect) {
        case 0x30: // set feedback
          instrument.set('feedback', param & 0x7);
          return true;
        case 0x31: // carrier volume (param << 2 to get 0-63 range)
          instrument.set('op2Level', (param & 0xF) << 2);
          return true;
        case 0x32: // modulator volume (param << 2 to get 0-63 range)
          instrument.set('op1Level', (param & 0xF) << 2);
          return true;
        case 0x33: // instrument volume (both operators)
          instrument.set('op1Level', (param & 0xF) << 2);
          instrument.set('op2Level', (param & 0xF) << 2);
          return true;
      }
      return false;
    }
    return false;
  }

  /**
   * Apply effect to FurnaceSynth (register-based).
   * Translates effects to register writes based on chip type.
   * Effect codes match FurnaceEffectRouter mappings.
   */
  private applyFurnaceSynthEffect(synth: FurnaceSynth, effect: number, param: number): void {
    _applyFurnaceSynthEffect(synth, effect, param);
  }

  /**
   * Update Dexed (DX7) parameters in real-time
   */
  public updateDexedParameters(_instrumentId: number, _config: unknown): void { /* Dexed removed — DX7 replaces it */ }
  public updateOBXdParameters(_instrumentId: number, _config: unknown): void { /* OBXd removed — OBXf replaces it */ }
  public updateComplexSynthParameters(instrumentId: number, config: unknown): void { _updateComplexSynthParameters(this._synthCtx, instrumentId, config); }
  public updateToneJsSynthInPlace(instrumentId: number, config: InstrumentConfig): void { _updateToneJsSynthInPlace(this._synthCtx, instrumentId, config); }
  public updateBuzzmachineParameters(instrumentId: number, buzzmachine: NonNullable<InstrumentConfig['buzzmachine']>): void { _updateBuzzmachineParameters(this._synthCtx, instrumentId, buzzmachine); }
  public updateSonicArrangerParameters(instrumentId: number, config: NonNullable<InstrumentConfig['sonicArranger']>): void { _updateSonicArrangerParameters(this._synthCtx, instrumentId, config); }
  public updateNativeSynthConfig(instrumentId: number, config: unknown): void { _updateNativeSynthConfig(this._synthCtx, instrumentId, config); }
  public async updateTB303Pedalboard(instrumentId: number, pedalboard: NonNullable<InstrumentConfig['tb303']>['pedalboard']): Promise<void> { return _updateTB303Pedalboard(this._synthCtx, instrumentId, pedalboard); }
  public getChipSynthArpeggioStep(instrumentId: number): number { return _getChipSynthArpeggioStep(this._synthCtx, instrumentId); }
  public isChipSynthArpeggioPlaying(instrumentId: number): boolean { return _isChipSynthArpeggioPlaying(this._synthCtx, instrumentId); }

  // ============================================================================
  // METRONOME (delegated to MetronomeManager)
  // ============================================================================

  private ensureMetronome(): MetronomeManager {
    if (!this.metronome) {
      this.metronome = new MetronomeManager(this.masterChannel);
    }
    return this.metronome;
  }

  public setMetronomeEnabled(enabled: boolean): void { this.ensureMetronome().setMetronomeEnabled(enabled); }
  public isMetronomeEnabled(): boolean { return this.metronome?.isMetronomeEnabled() ?? false; }
  public setMetronomeVolume(volume: number): void { this.ensureMetronome().setMetronomeVolume(volume); }
  public triggerMetronomeClick(time: number, isDownbeat: boolean = false): void { this.metronome?.triggerMetronomeClick(time, isDownbeat); }
  public startCountIn(beats: number, bpm: number, volume: number): number { return this.ensureMetronome().startCountIn(beats, bpm, volume); }
  public cancelCountIn(): void { this.metronome?.cancelCountIn(); }
  public stopMetronome(): void { this.metronome?.stopMetronome(); }
  private disposeMetronome(): void { this.metronome?.dispose(); this.metronome = null; }

  /**
   * Dispose of all resources
   */
  public dispose(): void {
    this.stop();
    this.clearSchedule();

    // Dispose metronome
    this.disposeMetronome();

    // Dispose all instrument analysers
    this.disposeAllInstrumentAnalysers();

    // Dispose all instrument effect chains
    this.instrumentEffectChains.forEach((chain, instrumentId) => {
      chain.effects.forEach((fx) => {
        try {
          fx.dispose();
        } catch (e) {
          console.warn(`[ToneEngine] Failed to dispose effect for instrument ${instrumentId}:`, e);
        }
      });
      try {
        chain.output.dispose();
      } catch (e) {
        console.warn(`[ToneEngine] Failed to dispose effect chain output for instrument ${instrumentId}:`, e);
      }
    });
    this.instrumentEffectChains.clear();
    this.instrumentEffectNodes.clear();

    // Dispose all instruments
    this.instruments.forEach((instrument, key) => {
      try {
        instrument.dispose();
      } catch (e) {
        console.warn(`[ToneEngine] Failed to dispose instrument ${key}:`, e);
      }
    });
    this.instruments.clear();

    // Dispose channel outputs
    disposeChannelSynthLanes(this._laneCtx);
    this.disposeChannelOutputs();

    // Dispose master effects
    this.masterEffectsNodes.forEach((node) => {
      try {
        node.dispose();
      } catch {
        // Node may already be disposed
      }
    });
    this.masterEffectsNodes = [];
    this.masterEffectConfigs.clear();
    // Disconnect and clear analyser taps
    this.masterEffectAnalysers.forEach(({ pre, post, untap }) => {
      untap?.();
      try { pre.disconnect(); } catch { /* */ }
      try { post.disconnect(); } catch { /* */ }
    });
    this.masterEffectAnalysers.clear();

    // Dispose master channel and analyzers
    this.analyser.dispose();
    this.fft.dispose();
    this.amigaFilter.dispose();
    this.paulaFilter?.dispose();
    this.synthBusMeter.dispose();
    this.masterMeter.dispose();
    this.groupBuses.dispose();
    this.synthBusAlign.dispose();
    this.directAlign?.dispose();
    this.pannedDirectAlign?.dispose();
    this.pannedStripInput.dispose();
    this.songMix.dispose();
    this.synthBusPitchShift.dispose();
    this.synthBus.dispose();
    this.masterEffectsInput.dispose();
    this.masterSeparation.dispose();
    this.scratchLiveGate.dispose();
    this.masterChainInput.dispose();
    this.blepInput.dispose();
    this.safetyLimiter.dispose();
    this.safetyLimiterMakeupCancel.dispose();
    this.exportTap.dispose();
    this.nativeInput.dispose();
    this.nativeVoiceDelay.dispose();
    this.masterInput.dispose();
    this.masterChannel.dispose();

    ToneEngine.instance = null;
    clearGlobalSingleton(TONE_ENGINE_SINGLETON);
  }

  // ============================================================================
  // INSTRUMENT EFFECTS CHAIN MANAGEMENT (delegated to InstrumentEffectsChain)
  // ============================================================================

  private get _instrFxCtx(): InstrumentEffectsContext {
    return {
      instrumentEffectChains: this.instrumentEffectChains,
      instrumentEffectNodes: this.instrumentEffectNodes,
      instrumentAnalysers: this.instrumentAnalysers,
      instrumentOutputOverrides: this.instrumentOutputOverrides,
      instruments: this.instruments,
      activeVoices: this.activeVoices,
      masterInput: this.masterInput,
      synthBus: this.synthBus,
      connectNativeSynth: (o, d) => this.connectNativeSynth(o, d),
      getInstrumentOutputDestination: (id, n, ch) => this.getInstrumentOutputDestination(id, n, ch),
      getInstrumentKey: (id, ch) => this.getInstrumentKey(id, ch),
      channelFromKey: (key) => this.channelFromKey(key),
    };
  }

  private async buildInstrumentEffectChain(key: number, effects: EffectConfig[], instrument: Tone.ToneAudioNode | DevilboxSynth): Promise<void> {
    return _buildInstrumentEffectChain(this._instrFxCtx, key, effects, instrument);
  }

  public async rebuildInstrumentEffects(instrumentId: number, effects: EffectConfig[]): Promise<void> {
    // In a song a module instrument's notes come from the song's engine: its chain there runs in an isolation slot.
    // A synth ToneEngine plays has no slot; a rebuild for it can recreate the routed master effects for nothing.
    const { useInstrumentStore } = await import('../stores/useInstrumentStore');
    const { useFormatStore } = await import('../stores/useFormatStore');
    const { enginePlaysInstrument } = await import('./replayer/hybridInstruments');
    const instrument = useInstrumentStore.getState().instruments.find(i => i.id === instrumentId);
    if (instrument && enginePlaysInstrument(instrument, useFormatStore.getState())) scheduleWasmEffectRebuild();
    return _rebuildInstrumentEffects(this._instrFxCtx, instrumentId, effects);
  }

  public setInstrumentOutputOverride(instrumentId: number, destination: Tone.ToneAudioNode): void {
    _setInstrumentOutputOverride(this._instrFxCtx, instrumentId, destination);
  }

  public removeInstrumentOutputOverride(instrumentId: number): void {
    _removeInstrumentOutputOverride(this._instrFxCtx, instrumentId);
  }

  public throwInstrumentToEffect(instrumentId: number, effectType: string, wetAmount: number = 1.0, durationMs: number = 0): void {
    _throwInstrumentToEffect(this._instrFxCtx, instrumentId, effectType, wetAmount, durationMs);
  }

  private disposeInstrumentEffectChain(key: number): void {
    _disposeInstrumentEffectChain(this._instrFxCtx, key);
  }

  // ============================================================================
  // ============================================================================
  // MASTER EFFECTS CHAIN MANAGEMENT (delegated to MasterEffectsChain)
  // ============================================================================

  private get _masterFxCtx(): MasterEffectsContext {
    const self = this;
    const ctx = {
      // The chain is built from the post-gate node: masterEffectsInput (song merge) -> scratch gate -> here.
      masterEffectsInput: this.masterChainInput,
      blepInput: this.blepInput,
      masterEffectConfigs: this.masterEffectConfigs,
      masterEffectAnalysers: this.masterEffectAnalysers,
      _notifyNoiseEffectsPlaying: (p: boolean) => this._notifyNoiseEffectsPlaying(p),
      applyEffectParametersDiff: (n: Tone.ToneAudioNode, t: string, c: Record<string, number | string>) => this.applyEffectParametersDiff(n, t, c),
      updateBpmSyncedEffects: (bpm: number) => this.updateBpmSyncedEffects(bpm),
    } as MasterEffectsContext;
    // Mutable fields need property proxies so writes flow back to ToneEngine
    Object.defineProperty(ctx, 'masterEffectsRebuildVersion', {
      get: () => self.masterEffectsRebuildVersion,
      set: (v: number) => { self.masterEffectsRebuildVersion = v; },
    });
    Object.defineProperty(ctx, 'masterEffectsNodes', {
      get: () => self.masterEffectsNodes,
      set: (v: Tone.ToneAudioNode[]) => { self.masterEffectsNodes = v; },
    });
    Object.defineProperty(ctx, 'masterEffectConfigs', {
      get: () => self.masterEffectConfigs,
      set: (v: Map<string, { node: Tone.ToneAudioNode; config: EffectConfig }>) => { self.masterEffectConfigs = v; },
    });
    Object.defineProperty(ctx, '_isPlaying', {
      get: () => self._isPlaying,
    });
    return ctx;
  }

  public async rebuildMasterEffects(effects: EffectConfig[]): Promise<void> {
    // Channel-targeted effects (those with selectedChannels) are routed via
    // WASM isolation in scheduleWasmEffectRebuild, NOT the master serial chain.
    // Don't tear down isolation here — it's managed by ChannelRoutedEffects.
    await _rebuildMasterEffects(this._masterFxCtx, effects);
  }

  public getMasterEffectNode(effectId: string): Tone.ToneAudioNode | null {
    return _getMasterEffectNode(this._masterFxCtx, effectId);
  }

  /** Every live node of an effect: master, isolation slots, mixer chains, and one per instance of its instrument. */
  public getEffectNodes(effectId: string): Tone.ToneAudioNode[] {
    const master = this.masterEffectConfigs.get(effectId)?.node;
    return getLiveEffectNodes(effectId, master, getInstrumentEffectNodes(this.instrumentEffectNodes, effectId));
  }

  public getMasterEffectAnalysers(id: string): { pre: AnalyserNode; post: AnalyserNode } | null {
    return _getMasterEffectAnalysers(this._masterFxCtx, id)
      ?? getRoutedEffectAnalysers(id, getInstrumentEffectNodes(this.instrumentEffectNodes, id))
      ?? getInstrumentEffectAnalysers(this.instrumentEffectNodes, id);
  }

  public updateMasterEffectParams(effectId: string, config: EffectConfig): void {
    _updateMasterEffectParams(this._masterFxCtx, effectId, config);
    getDJEngineIfActive()?.mixer.updateEffectParams(config);
  }

  /** Lane playback ramp on one master effect parameter (see MasterEffectsChain). */
  public rampMasterEffectParam(
    effectId: string, key: string, v0: number, v1: number, t0: number, dur: number, exponential: boolean,
  ): number | null {
    return _rampMasterEffectParam(this._masterFxCtx, effectId, key, v0, v1, t0, dur, exponential);
  }

  public updateInstrumentEffectParams(effectId: string, config: EffectConfig): void {
    _updateInstrumentEffectParams(this.instrumentEffectNodes, this._masterFxCtx.applyEffectParametersDiff, effectId, config);
    getChannelRoutedEffectsManager()?.updateInstrumentSlotEffect(config);
  }

  private applyEffectParametersDiff(node: Tone.ToneAudioNode, type: string, changed: Record<string, number | string>): void {
    _applyEffectParamsDiff(node, type, changed);
  }

  /** `bpm`: the tempo of the transport. The DJ mixer is not here: it follows the deck that is heard, by itself. */
  public async updateBpmSyncedEffects(bpm: number): Promise<void> {
    const beatBpm = songBeatBpm(bpm);
    const follow = (node: Tone.ToneAudioNode, config: EffectConfig): void => followTempo(node, config, beatBpm);
    this.masterEffectConfigs.forEach(({ node, config }) => follow(node, config));
    // The settings the nodes hold, not the instrument store's: the store is written a frame after a knob moves.
    this.instrumentEffectNodes.forEach(({ node, config }) => follow(node, config));
    for (const holder of [getChannelRoutedEffectsManager(), getChannelEffectsManager(), getDrumPadEngine()]) {
      holder?.forEachEffect(follow);
    }
  }

  // ============================================================================
  // PER-CHANNEL ROUTING — delegated to ChannelRouting module
  // ============================================================================

  private get _channelCtx(): ChannelRoutingContext {
    return {
      masterInput: this.masterInput,
      pannedInput: this.pannedStripInput,
      sampleDelaySec: () => this.synthBusPitchShift.latencySec(),
      channelOutputs: this.channelOutputs,
      activeVoices: this.activeVoices,
      channelPitchState: this.channelPitchState,
      channelMuteStates: this.channelMuteStates,
      instruments: this.instruments,
      instrumentSynthTypes: this.instrumentSynthTypes,
      instrumentOutputOverrides: this.instrumentOutputOverrides,
      itFilterWorkletLoaded: ToneEngine.itFilterWorkletLoaded,
      nativeContext: this._nativeContext,
      FILTER_CUTOFF_LUT: ToneEngine.FILTER_CUTOFF_LUT,
    };
  }

  public getChannelOutput(channelIndex: number): Tone.Gain { return _getChannelOutput(this._channelCtx, channelIndex); }
  private createVoice(channelIndex: number, instrument: Tone.ToneAudioNode | DevilboxSynth, note: string, config: InstrumentConfig): VoiceState { return _createVoice(this._channelCtx, channelIndex, instrument, note, config); }
  private stopVoice(voice: VoiceState, time: number): void { _stopVoice(voice, time); }
  /**
   * The tracker channel volume (volume column, Cxx, Axx, tremolo) for one channel: the
   * live voices on the channel and, when the channel has a per-channel native synth,
   * that channel's lane level. It never touches an instrument's own output level, so
   * two channels playing the same instrument keep separate volumes.
   */
  public setChannelVolume(channelIndex: number, volumeDb: number, time?: number): void {
    const t = this.getSafeTime(time) ?? Tone.now();
    _setChannelVolume(this._channelCtx, channelIndex, volumeDb, t);
    setChannelSynthLaneLevel(this._laneCtx, channelIndex, channelVolumeDbToGain(volumeDb), t);
    // A shared native synth plays past both. The note already carries the volume of its own row in its velocity.
    const key = this.channelKeys?.get(channelIndex);
    if (key && t > key.time) key.synth.setKeyLevel?.(key.key, channelVolumeDbToGain(volumeDb), t);
  }
  /** Remember the key a channel plays on a synth that can set the level of one key (setKeyLevel). */
  private keepChannelKey(channelIndex: number, instrument: Tone.ToneAudioNode | DevilboxSynth, note: string, time: number): void {
    this.channelKeys?.delete(channelIndex);
    if (!isDevilboxSynth(instrument) || !instrument.setKeyLevel) return;
    const keys = this.channelKeys ??= new Map();
    // OPL3 plays each tracker channel on its own chip channel; the others know a voice by its note
    const key = instrument instanceof OPL3Synth ? channelIndex % 18 : noteToMidi(note);
    // The synth has one voice per key: the newest note took it, so the older channel must not set its level any more.
    for (const [channel, held] of keys) if (held.synth === instrument && held.key === key) keys.delete(channel);
    keys.set(channelIndex, { synth: instrument, key, time });
  }
  /**
   * Whether setChannelVolume sets the level of this instrument's notes on the channel: a Tone-built synth plays
   * through the gain of its voice. A native synth without a channel lane does not, its note velocity is all it gets.
   */
  public voiceGainCarriesVolume(config: InstrumentConfig, channelIndex: number): boolean {
    if (config.synthType === 'Sampler' || config.synthType === 'Player') return false;
    const instrument = this.getInstrument(config.id, config, channelIndex);
    return !!instrument && !isDevilboxSynth(instrument);
  }
  /** Every per-channel synth lane back to unity: playback stopped, nothing carries into the next song. */
  public resetChannelVolumes(): void { resetChannelSynthLaneLevels(this._laneCtx); this.channelKeys?.clear(); }
  public setChannelFilterCutoff(channelIndex: number, cutoff: number): void { _setChannelFilterCutoff(this._channelCtx, channelIndex, cutoff); }
  public setChannelFilterResonance(channelIndex: number, resonance: number): void { _setChannelFilterResonance(this._channelCtx, channelIndex, resonance); }
  public setChannelPan(channelIndex: number, pan: number | null | undefined): void { _setChannelPan(this._channelCtx, channelIndex, pan); }
  public setChannelFunkRepeat(channelIndex: number, position: number): void { _setChannelFunkRepeat(this._channelCtx, channelIndex, position); }
  public handlePastNoteAction(channelIndex: number, action: number): void { _handlePastNoteAction(this._channelCtx, channelIndex, action); }
  public setChannelPitch(channelIndex: number, pitchMultiplier: number): void { _setChannelPitch(this._channelCtx, channelIndex, pitchMultiplier); }
  public setChannelFrequency(channelIndex: number, frequency: number): void { _setChannelFrequency(this._channelCtx, channelIndex, frequency); }
  /** Get the last note frequency triggered on a channel (for SynthEffectProcessor) */
  public getChannelLastNoteFrequency(channelIndex: number): number {
    return this.channelLastNote.get(channelIndex)?.frequency ?? 0;
  }
  public initChannelPitch(channelIndex: number, instrumentKey: number, baseFrequency: number, basePlaybackRate: number = 1): void { _initChannelPitch(this._channelCtx, channelIndex, instrumentKey, baseFrequency, basePlaybackRate); }
  public clearChannelPitch(channelIndex: number): void { _clearChannelPitch(this._channelCtx, channelIndex); }
  public setChannelMute(channelIndex: number, muted: boolean): void { _setChannelMute(this._channelCtx, channelIndex, muted); }
  /**
   * Mute the song's silenced channels inside every Furnace chip instrument. A chip's audio bypasses the
   * channel strips (shared native synth on the synth bus), so the strip mute above never reaches it.
   */
  public applySongChannelMutesToChipSynths(songChannelMutes: readonly boolean[]): void {
    this.instruments.forEach((instrument) => {
      if (instrument instanceof FurnaceDispatchSynth) instrument.applySongChannelMutes(songChannelMutes);
    });
  }
  public setChannelStripDestination(channelIndex: number, destination: Tone.InputNode | null): void { _setChannelStripDestination(this._channelCtx, channelIndex, destination); }
  public setChannelStripDubTap(channelIndex: number, tap: Tone.InputNode | null): void { _setChannelStripDubTap(this._channelCtx, channelIndex, tap); }
  public setChannelStripInsert(channelIndex: number, insert: StripInsert | null): void { _setChannelStripInsert(this._channelCtx, channelIndex, insert); }
  public setMixerChannelVolume(channelIndex: number, volumeDb: number): void { _setMixerChannelVolume(this._channelCtx, channelIndex, volumeDb); }
  /** The channel's pan as its knob shows it: on its strip, and on its slot when a player engine renders the channel. */
  public setMixerChannelPan(channelIndex: number, pan: number): void {
    _setMixerChannelPan(this._channelCtx, channelIndex, pan);
    getChannelRoutedEffectsManager(this.masterEffectsInput).setSlotPan(channelIndex, pan);
  }
  public updateMuteStates(channels: { muted: boolean; solo: boolean }[]): void { _updateMuteStates(this._channelCtx, channels); }
  public isChannelMuted(channelIndex: number): boolean { return _isChannelMuted(this._channelCtx, channelIndex); }
  public setChannelMaxVoices(channelIndex: number, maxVoices: number): void { this.channelMaxVoices.set(channelIndex, maxVoices); }
  public getChannelMaxVoices(channelIndex: number): number { return this.channelMaxVoices.get(channelIndex) || 0; }
  private disposeChannelOutputs(): void { _disposeChannelOutputs(this._channelCtx); }
  public getChannelLevels(numChannels: number): number[] {
    // Per-channel meter data from TypeScript synths (each channel has its own Tone.Meter)
    const perChannelLevels = _getChannelLevels(this._channelCtx, numChannels);

    // Check for realtime per-channel levels from WASM engines (libopenmpt, etc.)
    const wasmLevels = _getRealtimeChannelLevels(this.channelMeter, numChannels);

    // Merge: use per-channel Tone.Meter data, overlay WASM levels where available
    const result = perChannelLevels;
    if (wasmLevels) {
      for (let i = 0; i < numChannels; i++) {
        if (wasmLevels[i] > result[i]) result[i] = wasmLevels[i];
      }
    }
    return result;
  }
  /** Per-channel levels an engine reported itself in the last 100 ms (libopenmpt, AdPlug), else null. */
  public getEngineChannelLevels(numChannels: number): number[] | null { return _getRealtimeChannelLevels(this.channelMeter, numChannels); }
  /** Update realtime per-channel levels from WASM engines */
  public updateRealtimeChannelLevels(levels: number[]): void { _updateRealtimeChannelLevels(this.channelMeter, levels); }
  /**
   * Open or close the live-song gate (tracker scratch). Closed, nothing that merges at
   * masterEffectsInput reaches the master; scratch playback and live input join after it.
   */
  /** Stereo separation of the whole song mix, 0-200 (100 = identity); see masterSeparation. */
  setMasterStereoSeparation(percent: number): void {
    this.masterSeparation.setSeparation(percent);
    setSongSeparation(percent);
  }

  setScratchLiveGate(open: boolean, rampSec = 0.005): void {
    const g = this.scratchLiveGate.gain;
    const now = Tone.getContext().rawContext.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(open ? 1 : 0, now + rampSec);
  }

  /** Where scratch playback joins the master: after the live-song gate, before the master FX. */
  getScratchPlaybackInput(): Tone.Gain {
    return this.masterChainInput;
  }

  /** Get the master level (0-1) from masterEffectsInput where all audio converges */
  public getMasterLevel(): number { return this.masterMeter.getValue() as number; }
  /** Get the synthBus level (0-1) for WASM engines that bypass per-channel routing */
  public getSynthBusLevel(): number { return this.synthBusMeter.getValue() as number; }

  /** A channel's post-fader waveform (Tone.js voices and synth lanes), null when its strip is unbuilt. */
  public getChannelWaveform(channelIndex: number): Float32Array | null {
    return _getChannelWaveform(this._channelCtx, channelIndex);
  }

  /** Get channel output by index (for send bus wiring) */
  public getChannelOutputByIndex(channelIndex: number): ChannelOutput | null {
    return this.channelOutputs.get(channelIndex) ?? null;
  }

  // Channel metering — delegated to ChannelMeterState
  public triggerChannelMeter(channelIndex: number, velocity: number): void { _triggerChannelMeter(this.channelMeter, channelIndex, velocity); }
  public clearChannelTriggerLevels(): void { _clearChannelTriggerLevels(this.channelMeter); }
  public getChannelTriggerLevels(numChannels: number): number[] { return _getChannelTriggerLevels(this.channelMeter, numChannels); }
  public getChannelTriggerGenerations(numChannels: number): number[] { return _getChannelTriggerGenerations(this.channelMeter, numChannels); }

  /**
   * Get waveform data for oscilloscope
   */
  public getWaveform(): Float32Array {
    return this.analyser.getValue() as Float32Array;
  }

  /**
   * Get FFT data for spectrum analyzer
   */
  public getFFT(): Float32Array {
    return this.fft.getValue() as Float32Array;
  }

  /**
   * Enable analysers for visualization (connects them to the audio graph)
   */
  public enableAnalysers(owner: object | string = 'default'): void {
    this.analyserHolds.acquire(owner);
    this.syncAnalysers();
  }

  /**
   * Release `owner`'s hold on the analysers; they disconnect (saving CPU)
   * only when no visualizer holds them. One visualizer's unmount used to
   * disconnect them for every other one: opening the dub bus mounts and
   * unmounts strip visualizers and the scope view went flat (2026-10-05).
   */
  public disableAnalysers(owner: object | string = 'default'): void {
    this.analyserHolds.release(owner);
    this.syncAnalysers();
  }

  /**
   * The master analysers are connected while a visualizer holds them AND the
   * app sounds. Chrome processes an AnalyserNode every quantum with the whole
   * graph upstream of it - the tracker's scope strip holds them for as long
   * as it is mounted, which kept every instrument chain running in a silent
   * app (measured 2026-10-12). Silent, they would read silence anyway.
   */
  private syncAnalysers(): void {
    if (!this.unsubAnalyserSounding) {
      this.unsubAnalyserSounding = subscribeSounding(() => this.syncAnalysers());
    }
    const want = this.analyserHolds.held && isSounding();
    if (want === this.analysersConnected) return;
    if (want) {
      this.masterChannel.connect(this.analyser);
      this.masterChannel.connect(this.fft);
    } else {
      this.masterChannel.disconnect(this.analyser);
      this.masterChannel.disconnect(this.fft);
    }
    this.analysersConnected = want;
  }
  private unsubAnalyserSounding: (() => void) | null = null;

  // ── Level meter connect/disconnect (idle CPU savings) ─────────────────
  private metersConnected = false;

  /** Connect level meters — call when playback starts or UI needs levels */
  public connectMeters(): void {
    if (this.metersConnected) return;
    this.synthBus.connect(this.synthBusMeter);
    this.songMix.connect(this.masterMeter);
    this.metersConnected = true;
  }

  /** Disconnect level meters — call when playback stops to save CPU */
  public disconnectMeters(): void {
    if (!this.metersConnected) return;
    try { this.synthBus.disconnect(this.synthBusMeter); } catch { /* already disconnected */ }
    try { this.songMix.disconnect(this.masterMeter); } catch { /* already disconnected */ }
    this.metersConnected = false;
  }

  // ============================================
  // PERFORMANCE QUALITY MANAGEMENT
  // ============================================

  private currentPerformanceQuality: 'high' | 'medium' | 'low' = 'high';

  /**
   * Set performance quality for all synth engines
   * Dynamically reconfigures demanding synths (TB-303, etc.) to reduce CPU usage
   * while maintaining characteristic sound
   *
   * Quality levels:
   * - High: Full processing (cascaded filters, all effects), max polyphony
   * - Medium: Simplified processing (~40-50% CPU reduction), reduced polyphony
   * - Low: Minimal processing (~70% CPU reduction), minimal polyphony
   */
  public setPerformanceQuality(quality: 'high' | 'medium' | 'low'): void {
    if (this.currentPerformanceQuality === quality) return;

    this.currentPerformanceQuality = quality;

    // Update all TB-303 synths (can reconfigure dynamically)
    this.instruments.forEach((instrument) => {
      if (instrument instanceof JC303Synth) {
        instrument.setQuality(quality);
      }
    });

    // For PolySynths, we need to track which ones need recreation
    // Store configs so we can recreate them with new polyphony settings
    const polySynthsToRecreate: Array<{
      key: number;
      instrumentId: number;
      channelIndex: number | undefined;
      config: { synthType: string };
    }> = [];

    this.instruments.forEach((instrument, key) => {
      // Check if it's a PolySynth (has maxPolyphony property)
      if (instrument && typeof instrument === 'object' && 'maxPolyphony' in instrument) {
        // Parse key to get instrumentId and channelIndex
        const instrumentId = instrumentIdFromKey(key);
        const rawChannel = key & 0xFFFF;
        const channelIndex = rawChannel === 0xFFFF ? undefined : rawChannel;

        // Get synth type from instrumentSynthTypes map
        const synthType = this.instrumentSynthTypes.get(key);

        if (synthType && ['Synth', 'FMSynth', 'ToneAM', 'PluckSynth'].includes(synthType)) {
          polySynthsToRecreate.push({
            key,
            instrumentId,
            channelIndex,
            config: { synthType } // We'll need to recreate with full config
          });
        }
      }
    });

    // Dispose PolySynths that need recreation
    // They'll be recreated with new polyphony settings the next time they're used
    if (polySynthsToRecreate.length > 0) {
      polySynthsToRecreate.forEach(({ key }) => {
        const instrument = this.instruments.get(key);
        if (instrument && typeof instrument.dispose === 'function') {
          try {
            instrument.dispose();
          } catch (error) {
            console.warn(`[ToneEngine] Error disposing instrument ${key}:`, error);
          }
        }
        this.instruments.delete(key);
        this.instrumentSynthTypes.delete(key);
      });
    }

  }

  // ============================================================================
  // TRACKER ENVELOPE PROCESSING (XM/IT)
  // ============================================================================

  /**
   * Process tracker envelopes for a channel (Sub-tick processing)
   */
  public updateChannelEnvelopes(channelIndex: number): void { _updateChannelEnvelopes(this._channelCtx, channelIndex); }
  public setChannelKeyOff(channelIndex: number): void { _setChannelKeyOff(this._channelCtx, channelIndex); }

  // ============================================
  // END TRACKER ENVELOPE PROCESSING
  // ============================================

  /**
   * Get current performance quality level
   */
  public getPerformanceQuality(): 'high' | 'medium' | 'low' {
    return this.currentPerformanceQuality;
  }

  // ============================================
  // EFFECT COMMAND SUPPORT FOR SYNTHS
  // ============================================

  /**
   * Apply panning to a synth instrument (for 8xx, Pxy effects)
   * @param instrumentId - Instrument ID
   * @param pan - Pan -1 (left) to 1 (right)
   * @param time - Audio time
   * @param channelIndex - Channel index for per-channel synths
   */
  public applySynthPan(instrumentId: number, pan: number, time: number, channelIndex?: number): void {
    const key = this.getInstrumentKey(instrumentId, channelIndex);
    const instrument = this.instruments.get(key);
    if (!instrument) return;

    const safeTime = this.getSafeTime(time) ?? Tone.now();
    
    // Check if synth has internal panner
    if ('pan' in instrument && instrument.pan) {
      const panParam = instrument.pan as unknown as Tone.Param<'audioRange'>;
      if (typeof panParam.setValueAtTime === 'function') {
        panParam.setValueAtTime(pan, safeTime);
      }
    } else {
      // TODO: Create external panner if synth doesn't have one
      // For now, synths without .pan won't respond to pan effects
    }
  }

  /**
   * Apply pitch offset to a synth instrument (for portamento, vibrato, arpeggio)
   * @param instrumentId - Instrument ID
   * @param semitones - Pitch offset in semitones (can be fractional)
   * @param time - Audio time
   * @param channelIndex - Channel index for per-channel synths
   * @param rampTime - If provided, ramp to the pitch over this duration
   */
  public applySynthPitch(instrumentId: number, semitones: number, time: number, channelIndex?: number, rampTime?: number): void {
    const key = this.getInstrumentKey(instrumentId, channelIndex);
    let instrument = this.instruments.get(key);

    if (!instrument && channelIndex !== undefined) {
      const legacyKey = this.getInstrumentKey(instrumentId, -1);
      instrument = this.instruments.get(legacyKey);
    }
    
    if (!instrument || this.isSongNoteOfLateSynth(channelIndex, instrument)) return;

    // DevilboxSynth (WASM): convert semitone offset to frequency and use setFrequency
    if (isDevilboxSynth(instrument)) {
      if (instrument.setFrequency && channelIndex !== undefined) {
        const baseFreq = this.getChannelLastNoteFrequency(channelIndex);
        if (baseFreq > 0) {
          const targetFreq = baseFreq * Math.pow(2, semitones / 12);
          instrument.setFrequency(targetFreq, rampTime, baseFreq);
        }
      }
      return;
    }

    const safeTime = this.getSafeTime(time) ?? Tone.now();
    const cents = semitones * 100;

    // PolySynth: detune all active voices AND the base instrument
    if (instrument instanceof Tone.PolySynth || (instrument instanceof SleepingSynth && instrument.kind === 'poly')) {
      // Detune active voices
      const activeVoices = (instrument as any)._activeVoices;
      if (activeVoices && activeVoices.length > 0) {
        activeVoices.forEach((voice: any) => {
          if (voice.detune) {
            voice.detune.setValueAtTime(cents, safeTime);
          }
        });
      }
      
      // ALSO detune the PolySynth itself (for future notes)
      if ('detune' in instrument && instrument.detune) {
        const detune = instrument.detune as any;
        if (typeof detune.setValueAtTime === 'function') {
          if (rampTime) {
            detune.linearRampToValueAtTime(cents, safeTime + rampTime);
          } else {
            detune.setValueAtTime(cents, safeTime);
          }
        } else if ('value' in detune) {
          detune.value = cents;
        }
      }
      return;
    }

    // Regular synths with .detune parameter
    if ('detune' in instrument && instrument.detune) {
      const detune = instrument.detune as any;
      
      if (typeof detune.setValueAtTime === 'function') {
        // Param-based detune
        if (rampTime && typeof detune.linearRampToValueAtTime === 'function') {
          detune.linearRampToValueAtTime(cents, safeTime + rampTime);
        } else {
          detune.setValueAtTime(cents, safeTime);
        }
      } else if ('value' in detune) {
        // Signal-based detune (MonoSynth, DuoSynth)
        detune.value = cents;
      }
    }
  }

  /**
   * Apply frequency modulation to a synth (FT2-style effects: arpeggio, vibrato, etc.)
   * Modulates the oscillator frequency directly without retriggering notes.
   * This is how FastTracker 2 implements pitch effects - updates playback frequency, not note.
   * 
   * @param instrumentId - Instrument ID
   * @param frequency - Target frequency in Hz
   * @param channelIndex - Channel index for per-channel synths
   * @param rampTime - If provided, ramp to the frequency over this duration
   * @param time - Audio time the pitch takes effect; the tracker reports rows ahead of their sound. Omitted: now.
   */
  public applySynthFrequency(instrumentId: number, frequency: number, channelIndex?: number, rampTime?: number, time?: number): void {
    const key = this.getInstrumentKey(instrumentId, channelIndex);
    let instrument = this.instruments.get(key);
    
    // Fallback: try legacy shared key if per-channel not found
    if (!instrument && channelIndex !== undefined) {
      const legacyKey = this.getInstrumentKey(instrumentId, -1);
      instrument = this.instruments.get(legacyKey);
    }
    
    if (!instrument || this.isSongNoteOfLateSynth(channelIndex, instrument)) return;

    // Read now: by the time a waiting bend runs, the next row's note may be recorded already.
    const noteHz = channelIndex === undefined ? 0 : this.getChannelLastNoteFrequency(channelIndex);

    // DevilboxSynth (WASM synths): use setFrequency if available
    // shortcut: setFrequency takes no time, so the bend acts now; give it one when a WASM synth's bends must meet a row.
    if (isDevilboxSynth(instrument)) {
      if (instrument.setFrequency) {
        instrument.setFrequency(frequency, rampTime, noteHz || undefined);
      }
      return;
    }

    const hz = frequency * masterTuningRatio(); // a DevilboxSynth above is tuned on the synth bus instead
    const ahead = time === undefined ? 0 : time - Tone.now();
    const at = time !== undefined && ahead > 0 ? time : this.getSafeTime() ?? Tone.now();
    const sounding: object = instrument;
    const bent = new Set<object>();
    // Tone synths: the sounding voices behind any factory wrapper (each held PolySynth voice, or the mono synth).
    const bend = () => {
      for (const { voice, midi } of soundingToneVoices(sounding)) {
        if (bent.has(voice)) continue;
        bent.add(voice);
        const v = voice as { frequency?: unknown; oscillator?: { frequency?: unknown }; voice0?: { oscillator?: { frequency?: unknown } } };
        const freqParam = (v.frequency ?? v.oscillator?.frequency ?? v.voice0?.oscillator?.frequency) as Tone.Param<'frequency'> | undefined;
        if (!freqParam || typeof freqParam.setValueAtTime !== 'function') continue;
        // A voice of the synth's own arpeggio plays away from the channel's note: it bends by the same interval.
        const voiceHz = midi !== undefined && noteHz > 0 ? hz * (440 * Math.pow(2, (midi - 69) / 12)) / noteHz : hz;
        if (rampTime && typeof freqParam.exponentialRampToValueAtTime === 'function') {
          // A ramp starts at the event before it: hold the pitch up to `at`, or it would glide there from now on.
          if (ahead > 0) freqParam.setValueAtTime(freqParam.getValueAtTime(at), at);
          freqParam.exponentialRampToValueAtTime(Math.max(0.01, voiceHz), at + rampTime);
        } else {
          freqParam.setValueAtTime(voiceHz, at);
        }
      }
    };

    const poly = voiceSourceOf(instrument) as { _activeVoices?: unknown; context?: Tone.BaseContext };
    if (ahead <= 0 || !Array.isArray(poly._activeVoices)) {
      bend();
      return;
    }
    // A PolySynth voice exists only from its own start time on. The first pass runs early enough that a late ticker
    // still meets `at`; the second takes the voices that started in between.
    const context = poly.context ?? Tone.getContext();
    context.setTimeout(bend, Math.max(0, ahead - POLY_BEND_LEAD_SECONDS));
    context.setTimeout(bend, ahead);
  }


  // ============================================
  // END EFFECT COMMAND SUPPORT
  // ============================================

  // ============================================
  // END PERFORMANCE QUALITY MANAGEMENT
  // ============================================
}

// Export singleton instance getter
export const getToneEngine = () => ToneEngine.getInstance();

// Register engine ref for PeriodTables (breaks circular dependency)
_registerToneEngineRef(getToneEngine);
