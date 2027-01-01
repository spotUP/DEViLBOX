/**
 * AutomationPlayer - Real-time automation value reader and applier
 * Reads automation from tracker columns or curve data and applies to Tone.js parameters
 * Respects manual overrides from TB-303 knob panel
 */

import * as Tone from 'tone';
import { instrumentIdFromKey } from './instrumentKey';
import { getToneEngine } from './ToneEngine';
import { useAudioStore } from '@/stores/useAudioStore';
import { DB303Synth as JC303Synth } from './db303/DB303Synth';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { holdToneParameter, holdToneParameters, releaseToneParameters } from './tone/SynthParameterUpdates';
import { holdDrumParameters, releaseDrumParameters } from './modulation/drumModulation';
import { configInForce, endAllLanes, endLane, overLane, setMacroLane } from './modulation/modulationState';
import { refreshModulation, startModulationAt } from './modulation/modulationRuntime';
import type { InstrumentConfig } from '@typedefs/instrument';
import { MACRO_PREFIX } from '@typedefs/instrument/modulators';
import { getManualOverrideManager } from './ManualOverrideManager';
import { getChannelFilterManager } from './ChannelFilterManager';
import { isDevilboxSynth } from '@typedefs/synth';
import type { TrackerCell, Pattern } from '@typedefs';
import { SONG_LANE_PATTERN_ID, blendLane, interpolateAutomationValue, isBlended } from '@typedefs/automation';
import type { AutomationCurve } from '@typedefs/automation';
import { fireParamLiveSubscribers, knobValue, withLaneValue, routeParameterToEngine, rampMasterFxParameter, showLaneOnKnobs, engineSettingOfLane, DUB_MOVE_KINDS } from '@/midi/performance/parameterRouter';
import { parseMasterFxParam } from './automation/MasterFxAutomationParams';
import { isWholeSongSynth } from './wholeSongSynths';
import { applyWholeSongAutomation } from './wholeSongAutomation';
import { readLaneBase } from './automation/laneBase';
import { applyAftertouch, applyPitchWheel } from './pitchWheel';
import { AFTERTOUCH_LANE, PITCH_BEND_LANE, performanceRest } from '@/lib/automation/performanceLanes';
import { isPadLane } from '@/lib/automation/padLanes';
import { KNOB_LANE_PREFIX } from '@/lib/automation/layoutLanes';
import { holdKnobLane, releaseKnobLanes } from './automation/knobLanePlayback';
import { holdInstrumentFxLane, releaseInstrumentFxLanes } from './automation/instrumentFxLanePlayback';
import { INSTRUMENT_FX_PREFIX, findInstrumentFx, parseInstrumentFxParam } from './automation/InstrumentFxAutomationParams';

/** Synths whose set() takes the stored setting in engine units (Hz, 0-63, ...), where the others take the 0-1 lane value. */
const ENGINE_UNIT_SYNTHS: ReadonlySet<string> = new Set(['CalfMono', 'FCSynth', 'FutureComposerWasmSynth', 'SidMon1Synth', 'HippelCoSoSynth']);

/** Lanes of the 303 panel whose last word is not the name set() knows, with the size of a full turn where it is not 1. */
const SETTER_OF_303_LANE: Readonly<Record<string, readonly [key: string, fullTurn?: number]>> = {
  'tb303.distortion': ['overdrive'],
  'tb303.delay.time': ['delayTime', 16],
  'tb303.delay.feedback': ['delayFeedback'],
  'tb303.delay.mix': ['delayMix'],
  'buzz3o3.accent.amount': ['accent'],
  'buzz3o3.overdrive.amount': ['overdrive'],
  'buzz3o3.slide.time': ['slideTime'],
  'buzz3o3.oscillator.waveformBlend': ['waveform'],
};

/**
 * Is a live performer already driving the dub bus?
 *
 * A recorded dub curve is a RECORDING; AutoDub is a performer improvising now.
 * Nothing stopped them both running, and the consequences were audible.
 *
 * Measured 2026-09-22 on jennipha.ahx, whose curves hold AutoDub takes
 * captured in earlier sessions: `transportTapeStop` fired from the curve as a
 * HOLD with nothing to release it, and the song stayed in slow motion. The
 * same rule already guards `DubLanePlayer`; this is the second path into the
 * router and it needs the rule for the same reason.
 *
 * Read through a global rather than an import: this module is on the audio
 * tick path and the dub store pulls the whole dub engine behind it.
 */
function liveDubPerformerActive(): boolean {
  try {
    const store = (globalThis as {
      __devilboxDubStore?: { getState: () => { autoDubEnabled?: boolean } };
    }).__devilboxDubStore;
    return store?.getState().autoDubEnabled === true;
  } catch {
    return false;
  }
}

interface AutomationData {
  [patternId: string]: {
    [channelIndex: number]: {
      [parameter: string]: AutomationCurve;
    };
  };
}

/**
 * Tracker hex columns that drive an instrument parameter directly.
 *
 * `volume` is NOT in this list on purpose. See `getColumnValue`: the volume
 * column is a channel-level row value applied by the replayer, never a write
 * into an instrument's persistent volume.
 */
export const TRACKER_COLUMN_PARAMS = ['cutoff', 'resonance', 'envMod', 'pan'] as const;

/** A target a blended or performance lane moved away from its knob: `base` goes back when the lane lets go. */
interface HeldTarget {
  parameter: string;
  channelIndex: number;
  instrumentId: number | null;
  base: number;
  /** Values this player sent, newest last. */
  sent: number[];
}

/** How many of our own values can still be on their way into the store `parameter` is read from. */
function ownEchoes(parameter: string): number {
  if (parameter.startsWith('dub.')) return 32; // written in batches, some frames late
  return parameter.startsWith('global.') || parseMasterFxParam(parameter) ? 1 : 0;
}

type LiveInstrument = ReturnType<ReturnType<typeof getToneEngine>['instancesOf']>[number];

export class AutomationPlayer {
  private currentPattern: Pattern | null = null;
  private automationData: AutomationData = {};
  private held = new Map<string, HeldTarget>();
  /** Keys of `held` the current row still drives. */
  private heldThisRow = new Set<string>();
  /** Tone.js instances a lane holds away from their stored config, with their instrument id. */
  private heldInstances = new Map<object, number>();
  /** What lanes sent by name to the other synths: these keep no stored config of their own to go back to. */
  private sentByName = new Map<LiveInstrument, { instrumentId: number; parameters: Set<string> }>();
  /** Lanes the knobs on screen follow, all of the instrument selected then. */
  private shown = { instrumentId: null as number | null, lanes: new Set<string>() };
  /** Channels whose mixer pan a lane moved. */
  private pannedChannels = new Set<number>();
  /** The instrument last named on each channel since playback started: a held note sounds on it through the empty rows. */
  private heardInstrument = new Map<number, number>();
  /** False until the first row after a stop or jump: that row sets the modulators to their place in the song. */
  private running = false;

  /** Give an instance the sums of its macros and modulators. */
  public sendModulation(instance: object, stored: InstrumentConfig, values: Array<[string, number]>): void {
    const config = configInForce(instance, stored);
    if (holdToneParameters(instance, config, values)) return;
    for (const [parameter, value] of holdDrumParameters(instance, config, values, { knobValue, withLaneValue })) this.sendByName(instance as LiveInstrument, parameter, value, stored);
  }

  /**
   * Set automation curve data
   */
  public setAutomationData(data: AutomationData): void {
    this.automationData = data;
  }

  /**
   * Set current pattern
   */
  public setPattern(pattern: Pattern): void {
    this.currentPattern = pattern;
  }

  /**
   * Get automation value from tracker column
   * Returns 0-1 normalized value
   */
  private getColumnValue(cell: TrackerCell, parameter: string): number | null {
    // Map NKS param id suffix to TrackerCell field
    // e.g. 'tb303.cutoff' → 'cutoff', 'obxd.filterCutoff' → no match (curve-only)
    const shortName = parameter.includes('.') ? parameter.split('.').pop()! : parameter;
    let rawValue: number | undefined;

    switch (shortName) {
      case 'cutoff':
        rawValue = cell.cutoff;
        break;
      case 'resonance':
        rawValue = cell.resonance;
        break;
      case 'envMod':
        rawValue = cell.envMod;
        break;
      case 'pan':
        rawValue = cell.pan;
        break;
      default:
        // The volume column is deliberately absent. It is a per-channel,
        // per-row level that the replayer channel path owns (velocity and
        // channel gain, see SynthEffectProcessor). Sending it through
        // applyParameter writes an instrument's PERSISTENT volume (DX7
        // firmware volume, DB303 setVolume, Tone `.volume`), which nothing
        // restores on stop: an XM volume byte of 0x10 ("set volume 0") on
        // every row made the whole rig song go silent after the first row.
        return null;
    }

    if (rawValue === undefined) return null;

    // All tracker columns read here are 0x00-0xFF.
    return rawValue / 0xff;
  }

  /**
   * Get automation value from curve data at specific row
   * Uses interpolation between keyframes
   */
  private getCurveValue(
    patternId: string,
    channelIndex: number,
    parameter: string,
    row: number
  ): number | null {
    const curve = this.automationData[patternId]?.[channelIndex]?.[parameter];
    if (!curve || !curve.enabled || curve.points.length === 0) return null;
    return interpolateAutomationValue(curve.points, row, curve.interpolation, curve.mode);
  }

  /**
   * Get combined automation value (column takes precedence over curve)
   */
  private getAutomationValue(
    cell: TrackerCell,
    patternId: string,
    channelIndex: number,
    parameter: string,
    row: number
  ): number | null {
    // Check column value first (takes precedence)
    const columnValue = this.getColumnValue(cell, parameter);
    if (columnValue !== null) return columnValue;

    // Fall back to curve value
    return this.getCurveValue(patternId, channelIndex, parameter, row);
  }

  /**
   * Apply automation parameter to instrument
   * Skips application if parameter has a manual override active
   */
  private applyParameter(
    instrumentId: number,
    parameter: string,
    value: number, // 0-1 normalized
    channelIndex?: number,
    /** An add or multiply lane moves with the knob, so a hand on the knob does not silence it. */
    followsKnob = false,
  ): void {
    // Check for manual override - if user is controlling this via knobs, skip automation
    const shortName = parameter.includes('.') ? parameter.split('.').pop()! : parameter;
    const overrideManager = getManualOverrideManager();
    if (parameter.startsWith(INSTRUMENT_FX_PREFIX)) {
      // The effect's id names its instrument: the channel may be sounding another one on this row.
      const { instruments } = useInstrumentStore.getState();
      const owner = findInstrumentFx(instruments, parseInstrumentFxParam(parameter)?.effectId ?? '')?.instrument.id;
      if (owner === undefined || overrideManager.isOverridden(parameter, owner, followsKnob)) return;
      holdInstrumentFxLane(getToneEngine(), instruments, parameter, value);
      return;
    }
    if (overrideManager.isOverridden(parameter, instrumentId, followsKnob)) {
      return; // Manual control takes precedence
    }
    if (parameter.startsWith(MACRO_PREFIX)) {
      setMacroLane(instrumentId, parameter, value, followsKnob);
      this.showOnKnobs(instrumentId, parameter, value);
      return;
    }

    const engine = getToneEngine();

    // ── Mixer targets (channel-level, applies at ToneEngine mixer) ──
    if (parameter.startsWith('mixer.')) {
      if (channelIndex === undefined) return;
      // The knob names the channel it turns; the filter knobs turn every channel at once.
      const knob = shortName === 'pan' ? `mixer.pan.ch${channelIndex}` : parameter;
      if (overrideManager.isOverridden(knob, undefined, followsKnob)) return;
      try {
        switch (shortName) {
          case 'volume': {
            // 0-1 → -40..0 dB (same mapping as generic Tone.js volume)
            const volumeDb = -40 + value * 40;
            engine.setChannelVolume(channelIndex, volumeDb);
            break;
          }
          case 'pan':
            engine.setMixerChannelPan(channelIndex, value * 2 - 1); // 0-1 → -1 to 1
            this.pannedChannels.add(channelIndex);
            fireParamLiveSubscribers(knob, value);
            break;
          case 'mute':
            engine.setChannelMute(channelIndex, value >= 0.5);
            break;
          case 'filterPosition':
            getChannelFilterManager().setPosition(channelIndex, value * 2 - 1); // 0.5 is off, as on the MIDI route
            break;
          case 'filterResonance':
            getChannelFilterManager().setResonance(channelIndex, value);
            break;
        }
      } catch (error) {
        console.error(`Failed to apply mixer automation for ${parameter}:`, error);
      }
      return;
    }

    // ── Dub bus targets (task #35) — routed through the same dispatcher
    //    MIDI CC + knob writes use (routeDubParameter in parameterRouter).
    //    Covers every dub.* move trigger/hold and bus continuous param:
    //    dub.echoThrow, dub.echoWet, dub.hpfCutoff, dub.enabled, … — any
    //    string that DEFAULT_CC_MAPPINGS can target, an automation curve
    //    can target. Trigger moves fire on upward 0.5-crossing (router
    //    handles edge detection); continuous params transform 0-1 per
    //    DUB_BUS_PARAMS. No per-channel handling here — fractional
    //    channelId addressing uses `dub.<move>.ch<N>` in the parameter
    //    string itself (also router-parsed).
    if (parameter.startsWith('dub.')) {
      // A recording does not play over a live performer.
      if (liveDubPerformerActive()) return;
      try {
        // Carry the curve's channel through to the move.
        //
        // DubRecorder stores a per-channel move's target in the curve's
        // `channelIndex` (that is also which lane it is drawn in) and names the
        // parameter plainly as `dub.<moveId>`. The router addresses per-channel
        // moves through the parameter STRING — `dub.<moveId>.ch<N>` — so
        // dispatching the plain name dropped the channel and the move fired
        // with channelId undefined. Channel-scoped moves bail immediately on
        // that, so a recorded lane full of skank throws replayed as nothing at
        // all: no audio, no fader movement. Reported 2026-09-17.
        //
        // Only MOVES take a channel suffix. The continuous bus params
        // (dub.echoWet, dub.hpfCutoff, …) are bus-wide, and appending a
        // channel to those would break their lookup — so this is gated on
        // DUB_MOVE_KINDS, and on the parameter not already carrying its own
        // explicit `.chN`.
        //
        // `dub.channelSend` is addressed the same way for the same reason: it
        // is per-channel and continuous, so it is neither a move nor a bus
        // param, and without the suffix a recorded fader ride would replay on
        // whichever channel the router guessed (X5).
        const shortDubName = parameter.slice('dub.'.length);
        const perChannel =
          DUB_MOVE_KINDS?.[shortDubName] !== undefined || shortDubName === 'channelSend' || shortDubName === 'shapeSlot';
        const addressed =
          channelIndex !== undefined
          && channelIndex >= 0
          && !/\.ch\d+$/.test(parameter)
          && perChannel
            ? `${parameter}.ch${channelIndex}`
            : parameter;
        // Tagged as playback, like the global curves below already were.
        // Without it a per-channel dub curve replayed as a LIVE gesture, and
        // the recorder — which only skips 'lane' — captured it again on every
        // pass, so one take grew a copy of itself each time round the pattern.
        routeParameterToEngine(addressed, value, undefined, 'lane');
      } catch (error) {
        console.error(`Failed to apply dub automation for ${parameter}:`, error);
      }
      return;
    }

    // ── Global targets (transport/master level) ──
    if (parameter.startsWith('global.')) {
      try {
        switch (shortName) {
          case 'masterVolume': {
            // 0-1 → -40..0 dB. Through the store, never the engine
            // directly: a direct write left the engine's master at the
            // automated level while useAudioStore.masterVolume, and so the
            // fader, still showed the old one (same class as the
            // parameterRouter masterFx.masterVolume fix of 2026-09-22).
            const masterDb = -40 + value * 40;
            useAudioStore.getState().setMasterVolume(masterDb);
            break;
          }
          case 'bpm': {
            // Map 0-1 to 20-999 BPM range
            const bpm = 20 + value * (999 - 20);
            Tone.getTransport().bpm.value = bpm;
            break;
          }
        }
      } catch (error) {
        console.error(`Failed to apply global automation for ${parameter}:`, error);
      }
      return;
    }

    if (parameter === PITCH_BEND_LANE) {
      applyPitchWheel(engine.instancesOf(instrumentId), value * 2 - 1);
      return;
    }
    if (parameter === AFTERTOUCH_LANE) {
      applyAftertouch(engine.instancesOf(instrumentId), value);
      return;
    }

    // Keys a whole-song replayer declares go to that replayer, not to a synth.
    if (applyWholeSongAutomation(instrumentId, parameter, value)) {
      this.showOnKnobs(instrumentId, parameter, value);
      return;
    }

    // Try composite key first (instrumentId<<16 | channelIndex), then fall back to instrumentId<<16 | 0xFFFF (-1)
    let instrument = null;
    if (channelIndex !== undefined) {
      instrument = engine.instruments.get((instrumentId << 16) | (channelIndex & 0xFFFF));
    }
    if (!instrument) {
      instrument = engine.instruments.get((instrumentId << 16) | 0xFFFF);
    }
    // Also try iterating to find any matching TB303/Buzz3o3 for this instrumentId
    if (!instrument) {
      for (const [key, inst] of engine.instruments.entries()) {
        if (instrumentIdFromKey(key) === instrumentId &&
            (inst instanceof JC303Synth || inst.constructor.name === 'BuzzmachineGenerator')) {
          instrument = inst;
          break;
        }
      }
    }
    if (!instrument) return;

    // A native replayer plays the whole song through ONE shared instance, and
    // its `output` gain carries the entire mix. A value derived from a single
    // channel's cell must not reach it. The volume column no longer reaches
    // any instrument (see `getColumnValue`), but a curve or another column
    // still would, and those replayers apply their own per-channel values
    // internally, so there is nothing to add.
    // FutureComposerWasmSynth as an instrument is a keyboard voice of its own (InstrumentFactory), not the replayer.
    const synthType = engine.getInstrumentSynthType(instrumentId, channelIndex);
    if (isWholeSongSynth(synthType) && synthType !== 'FutureComposerWasmSynth') return;

    try {
      // Tone.js synths: their own set() takes an options object and ignores a name and a value.
      const stored = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
      const config = stored && configInForce(instrument, stored);
      const sum = overLane(instrument, parameter, value, followsKnob);
      if (config && holdToneParameter(instrument, config, parameter, sum)) {
        this.heldInstances.set(instrument, instrumentId);
        this.showOnKnobs(instrumentId, parameter, value);
        return;
      }
      // A drum with modulators holds its lanes and its sums in one block; one without them plays its lanes as it always did.
      if (config?.modulators?.routes.length && holdDrumParameters(instrument, config, [[parameter, sum]], { knobValue, withLaneValue }).length === 0) {
        this.heldInstances.set(instrument, instrumentId);
        this.showOnKnobs(instrumentId, parameter, value);
        return;
      }
      if (parameter.startsWith(KNOB_LANE_PREFIX)) {
        if (stored) holdKnobLane(engine, stored, parameter, value);
        this.showOnKnobs(instrumentId, parameter, value);
        return;
      }
      this.sendByName(instrument, parameter, sum, stored);
      const sent = this.sentByName.get(instrument) ?? { instrumentId, parameters: new Set<string>() };
      sent.parameters.add(parameter);
      this.sentByName.set(instrument, sent);
      // A Tone.js sampler ignores a value sent by name: nothing is heard, so no knob turns.
      if (stored?.synthType !== 'Sampler' && stored?.synthType !== 'Player') this.showOnKnobs(instrumentId, parameter, value);
    } catch (error) {
      console.error(`Failed to apply automation for ${parameter}:`, error);
    }
  }

  /** Tell the knobs of the selected instrument where a lane stands. Another instrument's lane has no knob on screen. */
  private showOnKnobs(instrumentId: number, parameter: string, value: number): void {
    const { instruments, currentInstrumentId } = useInstrumentStore.getState();
    if (instrumentId !== currentInstrumentId) return;
    const instrument = instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    this.shown.instrumentId = instrumentId;
    this.shown.lanes.add(parameter);
    showLaneOnKnobs(parameter, instrument, value);
  }

  /** The knobs that followed a lane stand at the stored settings of the instrument selected now. */
  private restKnobs(): void {
    if (this.shown.lanes.size === 0) return;
    const { instruments, currentInstrumentId } = useInstrumentStore.getState();
    const instrument = instruments.find((i) => i.id === currentInstrumentId);
    if (instrument) for (const lane of this.shown.lanes) showLaneOnKnobs(lane, instrument, null);
    this.shown = { instrumentId: null, lanes: new Set() };
  }

  /** Every synth that is not a Tone.js one takes a parameter by its short name. */
  private sendByName(instrument: LiveInstrument, parameter: string, turn: number, config?: InstrumentConfig): void {
    // A synth can say so itself (storedUnitLanes), so that a new one needs no name here
    const storedUnits = config && (ENGINE_UNIT_SYNTHS.has(config.synthType) || (isDevilboxSynth(instrument) && instrument.storedUnitLanes === true));
    const setting = config && storedUnits ? engineSettingOfLane(parameter, config, turn) : null;
    const [setter, fullTurn = 1] = SETTER_OF_303_LANE[parameter] ?? [];
    const shortName = setting?.key ?? setter ?? parameter.split('.').pop()!;
    const value = setting?.value ?? turn * fullTurn;
    try {

      // Any instrument with a set() method — delegate directly
      if (isDevilboxSynth(instrument) && instrument.set) {
        instrument.set(shortName, value);
        return;
      }

      // TB303-style synths
      const isTB303 = instrument instanceof JC303Synth || instrument.constructor.name === 'BuzzmachineGenerator';
      if (isTB303 && 'set' in instrument) {
        (instrument as unknown as { set: (p: string, v: number) => void }).set(shortName, value);
        return;
      }

      // Also check if instrument has set() via duck-typing (covers non-DevilboxSynth wrappers)
      if (typeof (instrument as unknown as Record<string, unknown>).set === 'function') {
        (instrument as unknown as { set: (p: string, v: number) => void }).set(shortName, value);
        return;
      }

      // Generic Tone.js fallback for common params
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const inst = instrument as any;
      const now = Tone.now();
      switch (shortName) {
        // Filter
        case 'cutoff':
          if (inst.filter?.frequency) {
            inst.filter.frequency.setValueAtTime(200 * Math.pow(5000 / 200, value), now);
          }
          break;
        case 'resonance':
          if (inst.filter?.Q) {
            inst.filter.Q.setValueAtTime(value * 30, now);
          }
          break;

        // Amp envelope
        case 'attack':
          if (inst.envelope) inst.envelope.attack = value * 2;
          break;
        case 'decay':
          if (inst.envelope) inst.envelope.decay = value * 2;
          break;
        case 'sustain':
          if (inst.envelope) inst.envelope.sustain = value;
          break;
        case 'release':
          if (inst.envelope) inst.envelope.release = value * 5;
          break;

        // Filter envelope
        case 'filterAttack':
          if (inst.filterEnvelope) inst.filterEnvelope.attack = value * 2;
          break;
        case 'filterDecay':
          if (inst.filterEnvelope) inst.filterEnvelope.decay = value * 2;
          break;
        case 'filterSustain':
          if (inst.filterEnvelope) inst.filterEnvelope.sustain = value;
          break;
        case 'filterRelease':
          if (inst.filterEnvelope) inst.filterEnvelope.release = value * 5;
          break;

        // Oscillator
        case 'detune':
          if (inst.detune) inst.detune.setValueAtTime((value * 2 - 1) * 100, now);
          break;
        case 'portamento':
          if (inst.portamento !== undefined) inst.portamento = value * 0.5;
          break;

        // FM synth params
        case 'modulationIndex':
          if (inst.modulationIndex) inst.modulationIndex.setValueAtTime(value * 100, now);
          break;
        case 'harmonicity':
          if (inst.harmonicity) inst.harmonicity.setValueAtTime(0.5 + value * 15.5, now);
          break;

        // Volume & pan
        case 'volume': {
          const volumeDb = -40 + value * 40;
          if (inst.volume) {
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

        // Effects
        case 'distortion':
          if (inst.distortion) inst.distortion.setValueAtTime(value, now);
          break;
        case 'delay':
          if (inst.delayWet) inst.delayWet.setValueAtTime(value, now);
          break;
        case 'reverb':
          if (inst.reverbWet) inst.reverbWet.setValueAtTime(value, now);
          break;
      }
    } catch (error) {
      console.error(`Failed to apply automation for ${parameter}:`, error);
    }
  }

  /**
   * Process automation for a specific row during playback
   */
  public processRow(
    patternId: string,
    channelIndex: number,
    row: number,
    cell: TrackerCell,
    instrumentId: number | null
  ): void {
    if (instrumentId === null) return;

    // Column-based params (always checked — these come from TrackerCell hex columns)
    for (const param of TRACKER_COLUMN_PARAMS) {
      const colValue = this.getColumnValue(cell, param);
      if (colValue !== null) {
        this.applyParameter(instrumentId, param, colValue, channelIndex);
      }
    }

    // Curve-based params — iterate over whatever curves exist for this channel
    const channelCurves = this.automationData[patternId]?.[channelIndex];
    if (channelCurves) {
      for (const parameter of Object.keys(channelCurves)) {
        const curveValue = this.getCurveValue(patternId, channelIndex, parameter, row);
        if (curveValue !== null) {
          this.applyParameter(instrumentId, parameter, curveValue, channelIndex);
        }
      }
    }
  }

  /**
   * Apply automation values for all channels at a specific row.
   * Accepts fractional rows for sub-row (tick-level) automation resolution.
   * Column values are read from the integer row; curve interpolation uses the exact fractional position.
   *
   * `timing` (row start on the audio clock, row length in seconds) lets
   * master effect curves ramp on the node across the row instead of stepping
   * once per row.
   *
   * `songRow` is the same place counted from the start of the song: song lanes are read there.
   */
  public processPatternRow(row: number, timing?: { time: number; duration: number }, songRow?: number): void {
    if (!this.currentPattern) return;
    this.heldThisRow.clear();
    if (this.shown.lanes.size > 0 && this.shown.instrumentId !== useInstrumentStore.getState().currentInstrumentId) this.restKnobs();
    if (timing && !this.running) {
      this.running = true;
      startModulationAt((songRow ?? row) * timing.duration, timing.time);
    }

    const intRow = Math.floor(row);

    this.currentPattern.channels.forEach((channel, channelIndex) => {
      if (intRow < 0 || intRow >= channel.rows.length) return;
      const cell = channel.rows[intRow];
      // an empty cell carries instrument 0: its lanes go to the channel's own instrument, not to none
      const instrumentId = cell.instrument || (channel.instrumentId ?? cell.instrument);

      if (instrumentId === null) return;

      // Column-based params (always checked at integer row)
      for (const param of TRACKER_COLUMN_PARAMS) {
        const colValue = this.getColumnValue(cell, param);
        if (colValue !== null) {
          this.applyParameter(instrumentId, param, colValue, channelIndex);
        }
      }

      // A tracker channel has no instrument of its own: on an empty row its lanes move the one still sounding there.
      if (cell.instrument) this.heardInstrument.set(channelIndex, cell.instrument);
      const laneInstrumentId = this.heardInstrument.get(channelIndex) ?? instrumentId;

      // Curve-based params — interpolate at the exact fractional row position
      for (const parameter of this.laneParameters(channelIndex, songRow)) {
        const lane = this.laneValue(parameter, channelIndex, laneInstrumentId, row, songRow);
        if (lane === null) continue;
        this.applyParameter(laneInstrumentId, parameter, lane.value, channelIndex, lane.blended);
      }
    });

    // Global curves — pattern-level automation not tied to any channel
    // (channelIndex = -1 sentinel). Dispatched with source='lane' so any
    // dub move triggers fired from these curves are tagged as playback
    // (not live) — DubRecorder ignores 'lane' fires, preventing an
    // infinite capture loop when REC is armed during curve replay.
    // Same rule as the per-channel curves above: a recording stands down for
    // a live performer. `transportTapeStop` recorded into a global curve was
    // what kept jennipha.ahx in slow motion with nothing to release it.
    // Master effect lanes (EQ sweeps) are song content, not dub moves: they
    // keep playing while AutoDub performs.
    const dubPerforming = liveDubPerformerActive();
    for (const parameter of this.laneParameters(-1, songRow)) {
      if (dubPerforming && !parseMasterFxParam(parameter)) continue;
      const lane = this.laneValue(parameter, -1, null, row, songRow);
      if (lane === null) continue;
      // Last row holds its value: the next pattern's curve is not known here.
      const next = timing && parseMasterFxParam(parameter) && row + 1 < this.currentPattern.length
        ? this.laneValue(parameter, -1, null, row + 1, songRow === undefined ? undefined : songRow + 1, true)
        : null;
      this.applyGlobal(parameter, lane.value, next?.value ?? lane.value, timing, lane.blended);
    }

    for (const [key, target] of this.held) {
      if (!this.heldThisRow.has(key)) this.letGo(key, target, timing?.time);
    }
  }

  /** Send one Global lane value: ramped over the row for a master effect, stepped for anything else. */
  private applyGlobal(
    parameter: string, value: number, next: number, timing?: { time: number; duration: number }, followsKnob = false,
  ): void {
    if (getManualOverrideManager().isOverridden(parameter, undefined, followsKnob)) return;
    try {
      if (parameter.startsWith('global.')) this.applyParameter(0, parameter, value, -1);
      else if (timing && parseMasterFxParam(parameter)) rampMasterFxParameter(parameter, value, next, timing.time, timing.duration);
      else routeParameterToEngine(parameter, value, undefined, 'lane');
    } catch (err) {
      console.warn('[AutomationPlayer] global route failed for', parameter, err);
    }
  }

  /** Parameters with a lane on this channel, in the playing pattern or over the whole song. Pad lanes play in padLanePlayback. */
  private laneParameters(channelIndex: number, songRow?: number): string[] {
    const pattern = this.automationData[this.currentPattern!.id]?.[channelIndex];
    const song = songRow === undefined ? undefined : this.automationData[SONG_LANE_PATTERN_ID]?.[channelIndex];
    return [...new Set([...Object.keys(song ?? {}), ...Object.keys(pattern ?? {})])].filter((p) => !isPadLane(p));
  }

  /**
   * What the lanes of one target give at this row: the song lane over the knob, then the pattern lane over that,
   * each with its own blend mode. `peek` only looks ahead and takes hold of nothing.
   */
  private laneValue(
    parameter: string, channelIndex: number, instrumentId: number | null, row: number, songRow?: number, peek = false,
  ): { value: number; blended: boolean } | null {
    const rest = performanceRest(parameter);
    let value: number | null = null;
    let base: number | null = null;
    let blended = false;
    for (const [patternId, at] of [[SONG_LANE_PATTERN_ID, songRow], [this.currentPattern!.id, row]] as const) {
      if (at === undefined) continue;
      const lane = this.getCurveValue(patternId, channelIndex, parameter, at);
      if (lane === null) continue;
      const curve = this.automationData[patternId][channelIndex][parameter];
      if (!isBlended(curve)) {
        value = lane;
        blended = false;
        continue;
      }
      if (value === null) base = this.baseOf(parameter, channelIndex, instrumentId);
      const under: number | null = value ?? base;
      // No readable knob: the lane can only set the value (the lane list offers no other mode there).
      value = under === null ? lane : blendLane(curve.blend, under, lane);
      blended = under !== null;
    }
    if (value === null) return null;
    if (!peek && (base !== null || rest !== null)) {
      const key = `${parameter}|${channelIndex}|${instrumentId}`;
      const held = this.held.get(key) ?? { parameter, channelIndex, instrumentId, base: 0, sent: [] };
      held.base = base ?? rest!;
      this.held.set(key, held);
      this.heldThisRow.add(key);
      held.sent.push(value);
      if (held.sent.length > 32) held.sent.shift();
    }
    // The wheel and the pressure are the player's own: a hand on them wins over any lane.
    return { value, blended: blended && rest === null };
  }

  /** The knob under a blended lane. A store this player writes shows its own last values: those are not the knob. */
  private baseOf(parameter: string, channelIndex: number, instrumentId: number | null): number | null {
    const now = readLaneBase(parameter, channelIndex, instrumentId);
    const held = this.held.get(`${parameter}|${channelIndex}|${instrumentId}`);
    const echoes = ownEchoes(parameter);
    if (now === null || !held || echoes === 0) return now;
    return held.sent.slice(-echoes).some((v) => Math.abs(v - now) < 0.005) ? held.base : now;
  }

  /** A lane that ended gives its target back to the knob (the wheel to its centre). */
  private letGo(key: string, target: HeldTarget, time: number = Tone.now()): void {
    this.held.delete(key);
    const { parameter, channelIndex, instrumentId, base } = target;
    if (channelIndex >= 0) {
      this.applyParameter(instrumentId ?? 0, parameter, base, channelIndex);
      endLane(instrumentId, parameter);
    } else if (parseMasterFxParam(parameter) || !liveDubPerformerActive()) {
      this.applyGlobal(parameter, base, base, { time, duration: 0.01 });
    }
  }

  /** Playback stopped or jumped: every knob, fader and wheel gets back what its lanes moved. */
  public releaseLanes(): void {
    getManualOverrideManager().clearAll();
    for (const [key, target] of [...this.held]) this.letGo(key, target);
    for (const ch of this.pannedChannels) {
      const pan = readLaneBase('mixer.pan', ch, null) ?? 0.5;
      getToneEngine().setMixerChannelPan(ch, pan * 2 - 1);
      fireParamLiveSubscribers(`mixer.pan.ch${ch}`, pan);
    }
    this.pannedChannels.clear();
    endAllLanes();
    this.running = false;
    for (const [instance, id] of this.heldInstances) {
      const config = useInstrumentStore.getState().instruments.find((i) => i.id === id);
      try {
        if (config) {
          releaseToneParameters(instance, config);
          releaseDrumParameters(instance, config);
        }
      } catch { /* the instance was replaced and disposed while it played */ }
    }
    this.heldInstances.clear();
    for (const [instance, { instrumentId, parameters }] of this.sentByName) {
      for (const parameter of parameters) {
        const stored = readLaneBase(parameter, -1, instrumentId);
        if (stored !== null) this.sendByName(instance, parameter, stored, useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId));
      }
    }
    this.sentByName.clear();
    this.restKnobs();
    releaseKnobLanes();
    releaseInstrumentFxLanes(useInstrumentStore.getState().instruments);
    this.heardInstrument.clear();
    refreshModulation();
  }

  /**
   * Clear all automation states
   */
  public clear(): void {
    this.currentPattern = null;
    this.automationData = {};
  }

  /**
   * Get current automation value for display/debugging
   */
  public getCurrentValue(
    patternId: string,
    channelIndex: number,
    parameter: string,
    row: number
  ): number | null {
    if (!this.currentPattern) return null;

    const cell = this.currentPattern.channels[channelIndex]?.rows[row];
    if (!cell) return null;

    return this.getAutomationValue(cell, patternId, channelIndex, parameter, row);
  }

  /**
   * Export automation data for a specific pattern and channel
   * Exports all curve-based parameters that have data
   */
  public exportAutomation(patternId: string, channelIndex: number): Record<string, number[]> {
    if (!this.currentPattern) return {};

    const result: Record<string, number[]> = {};
    const channelCurves = this.automationData[patternId]?.[channelIndex];
    if (!channelCurves) return result;

    for (const parameter of Object.keys(channelCurves)) {
      const values: number[] = [];
      for (let row = 0; row < this.currentPattern.length; row++) {
        const cell = this.currentPattern.channels[channelIndex].rows[row];
        const value = this.getAutomationValue(cell, patternId, channelIndex, parameter, row);
        values.push(value !== null ? value : 0);
      }
      result[parameter] = values;
    }

    return result;
  }
}

// Singleton instance
let automationPlayerInstance: AutomationPlayer | null = null;

export const getAutomationPlayer = (): AutomationPlayer => {
  if (!automationPlayerInstance) {
    automationPlayerInstance = new AutomationPlayer();
  }
  return automationPlayerInstance;
};
