/**
 * NKS2 Parameter Router
 *
 * Generic parameter routing that replaces the hardcoded `updateBankParameter()` switch
 * in useMIDIStore.ts. Routes any NKS2 parameter change to the correct synth engine
 * via useInstrumentStore, VSTBridge WASM, WAM, or Tone.js.
 *
 * All incoming values are 0-1 normalized. The router handles denormalization
 * per-parameter as needed.
 */

import { vfxEffectDefaults, vfxEffectFromUnit, vfxKnownEffect } from '@/engine/vfx/vfxEffectTable';
import type { TingKeysControl } from '@/engine/upRoughTing/upRoughTingKit';
import type { UpRoughTingSynth } from '@/engine/upRoughTing/UpRoughTingSynth';
import type { UpRoughTingBlock, UpRoughTingConfig } from '@/engine/upRoughTing/upRoughTingParams';
import { HYBRID_LANE, hybridKnobLimits, hybridLaneValue } from '@/lib/automation/hybridKnobLane';
import { HYBRID_PARAMS, hybridFreezeParam, hybridFreezeStart, hybridParam, hybridSongParam, hybridWaveParam, withHybridFreezeValue, withHybridValue } from '@/engine/amigahybrid/amigaHybridParams';
import { instrumentIdFromKey } from '@engine/instrumentKey';
import { useInstrumentStore } from '../../stores/useInstrumentStore';
import { getTrackerStoreRef } from '../../stores/storeAccess';
import type { Pattern } from '../../types/tracker';
import { modulatorsOf, turnMacroParameter } from '../../stores/instrumentModulators';
import { MACRO_PREFIX, macroParameter, type MacroSource } from '../../types/instrument/modulators';
import { useAudioStore } from '../../stores/useAudioStore';
import { getToneEngine } from '../../engine/ToneEngine';
import { fcFieldUpdate, writeFCReplayerParam } from '../../engine/futurecomposer/fcReplayerParams';
import { markInstrumentEdited } from '../../lib/song/gridBaseline';
import { parseMasterFxParam, findMasterFxParamDef, denormalizeMasterFx, masterFxLaneFlush } from '../../engine/automation/MasterFxAutomationParams';
import type { EffectConfig, FCConfig, InstrumentConfig } from '../../types/instrument';
import { getManualOverrideManager } from '../../engine/ManualOverrideManager';
import { isToneParameterSynth, normalizedFor, toneKnobLanes, toneParameterEdit, toneParameterMoves, toneParameterValue } from '../../engine/tone/toneParameterPath';
import { knobLane, knobLanes, panelControl, readAt, replacedAt, type KnobLane } from '../../lib/automation/layoutLanes';
import { holdToneParameter, releaseToneParameters } from '../../engine/tone/SynthParameterUpdates';
import { SynthRegistry } from '../../engine/registry/SynthRegistry';
import { LEMUS_CONFIG_KEY, lemusTableOf } from '../../engine/lemus/lemusMachines';
import { getEngineParam, getNKSParametersForSynth, knobPageOf } from './synthParameterMaps';
import { STANDALONE_ROUTES } from './standalonePages';
import { waveSabreVariantOf } from '../../engine/wavesabre/waveSabreVariant';
import { EMPTY_BLOCK_START, FALCON_KNOB_ROUTES, STORED_KNOB_ROUTES, fmOperatorRoute, furnaceChipRoute, type StoredKnobRoute } from './storedKnobRoutes';
import { getChannelFilterManager } from '../../engine/ChannelFilterManager';
import { useDJStore } from '../../stores/useDJStore';
type DJEngineModule = typeof import('../../engine/dj/DJEngine');
type DJActionsModule = typeof import('../../engine/dj/DJActions');
// Loaded on demand, not statically: a static import pulls the whole DJ graph into the
// useInstrumentStore import cycle (TrackerReplayer -> DubBus -> this file).
let djEngineModule: DJEngineModule | null = null;
let djActionsModule: DJActionsModule | null = null;
// Kept, not left unhandled: a failed load (or a test worker closing mid-load) is reported on first use.
let djLoadError: unknown = null;
void Promise.all([import('../../engine/dj/DJEngine'), import('../../engine/dj/DJActions')]).then(([e, a]) => {
  djEngineModule = e;
  djActionsModule = a;
}, (err: unknown) => { djLoadError = err; });
const getDJEngine = () => {
  if (!djEngineModule) throw new Error('DJ engine module not loaded yet', { cause: djLoadError });
  return djEngineModule.getDJEngine();
};
const DJActions = new Proxy({} as DJActionsModule, {
  get(_t, name: keyof DJActionsModule) {
    if (!djActionsModule) throw new Error('DJ actions module not loaded yet', { cause: djLoadError });
    return djActionsModule[name];
  },
});
import type { MappableParameter } from '../types';
import { CLOUDS_PARAMS, WARPS_PARAMS, fromNormalized, type MutableParam } from '../../constants/cloudsWarps';
import { BBE362_PARAMS, RAT_PARAMS } from '../../engine/lemus/lemusEffects';
import { HOSTED_AMPS, HOSTED_AMP_TYPES } from '@/constants/hostedAmps';
import { PEDALS, PEDAL_TYPES } from '@engine/effects/pedals';
import { PITCH_FORMANT } from '@engine/effects/pitchFormant';
import { A3630_PARAMS } from '../../engine/lemus/a3630';
import { LATCHING_MOVES } from '../../engine/dub/latchingMoves';
import { DUB_RETURN_GAIN_MAX } from '../../types/dub';
import { encodeChannelShapeLane, type ChannelShapeKind } from '../../lib/dub/channelShape';
import { CHANNEL_OP_MOVE_IDS } from '../../components/dub/channelOps';
import { liveDubChannelCount, resolveLiveDubTargetChannels } from '../../components/dub/dubTarget';
import { MASTER_ALL_PARAM, masterAllSends } from '../../engine/dub/chooseRide';
import { dubSendBaselines } from '../../lib/dub/channelSendBaseline';

// ============================================================================
// Route Table Types
// ============================================================================

interface ConfigRoute {
  type: 'config';
  /** Dot-path into instrument config (e.g., 'tb303.filter.cutoff') */
  path: string;
  /** Transform normalized 0-1 value to engine value */
  transform?: (normalized: number) => number;
  /** The synth's set() has no such 0-1 key: only the store's live path carries the value, in engine units. */
  storeOnly?: true;
  /** The synth's set() takes the value of `valueAt`, in engine units. */
  setsUnits?: true;
  /** In place of `transform` for a panel control, whose value can be a switch state or a choice by name. */
  valueAt?: StoredKnobRoute['valueAt'];
  /** Other panel keys of `parameters` that this value sets with it, as the panel control does. */
  alongside?: (from: number, to: number) => Record<string, number>;
}

interface EffectRoute {
  type: 'effect';
  /** Effect type to find on the instrument */
  effectType: string;
  /** Parameter name within the effect */
  param: string;
  /** Transform normalized 0-1 value */
  transform?: (normalized: number) => number;
}

interface ChannelFilterRoute {
  type: 'channelFilter';
  /** Which filter parameter to control */
  filterParam: 'position' | 'resonance';
  /** Transform normalized 0-1 value */
  transform?: (normalized: number) => number;
}

type ParameterRoute = ConfigRoute | EffectRoute | ChannelFilterRoute;

// ============================================================================
// Dub Studio routing
// ============================================================================

/**
 * Move-kind metadata for every dub move. Triggers fire once on a value
 * crossing 0.5 upward; holds fire on upward crossing and dispose on
 * downward crossing (matching momentary-pad CC semantics: 127 = press,
 * 0 = release).
 *
 * Per-channel moves are addressed via `dub.<moveId>.ch<N>` — the `.chN`
 * suffix (0-indexed) gets parsed into a channelId. Global moves use the
 * plain `dub.<moveId>` form.
 */
export const DUB_MOVE_KINDS: Record<string, 'trigger' | 'hold'> = {
  // ── Phase 1 moves (original set) ──
  echoThrow:         'trigger',
  dubStab:           'trigger',
  channelThrow:      'trigger',
  channelMute:       'hold',
  springSlam:        'trigger',
  filterDrop:        'hold',
  dubSiren:          'hold',
  tapeWobble:        'hold',
  snareCrack:        'trigger',
  delayTimeThrow:    'trigger',
  backwardReverb:    'trigger',
  masterDrop:        'hold',
  tapeStop:          'hold',
  transportTapeStop: 'hold',
  toast:             'hold',
  // ── PR #42 moves — kind matches move file (hold = startXxx returns a disposer) ──
  tubbyScream:       'hold',   // bus.startTubbyScream(...)
  stereoDoubler:     'hold',   // bus.startStereoDoubler(...)
  reverseEcho:       'trigger', // bus.reverseEcho(durationSec, amount)
  sonarPing:         'trigger', // bus.firePing(...)
  radioRiser:        'trigger', // bus.fireRadioRiser(...)
  subSwell:          'trigger', // bus.fireSubSwell(...)
  oscBass:           'hold',   // bus.startOscBass(...)
  crushBass:         'hold',   // bus.startCrushBass(...)
  subHarmonic:       'hold',   // bus.startSubHarmonic(...)
  echoBuildUp:       'trigger', // mixer dubSend envelope (no dispose)
  delayPreset380:    'hold',
  delayPresetDotted: 'hold',
  eqSweep:           'hold',   // bus.startEQSweep(...)
  springKick:        'trigger', // bus.kickSpring(...)
  delayPresetQuarter:  'hold',
  delayPreset8th:      'hold',
  delayPresetTriplet:  'hold',
  delayPreset16th:     'hold',
  delayPresetDoubler:  'hold',
  ghostReverb:         'hold',   // mute dry + full dub send
  voltageStarve:       'hold',   // ramp bit depth down (lo-fi)
  ringMod:             'hold',   // ring modulator activation
  hpfRise:             'hold',   // Altec Big Knob HPF sweep up + back
  madProfPingPong:     'hold',   // Ariwa SDE-3000 asymmetric L/R ping-pong
  combSweep:           'hold',   // bus.startCombSweep(...)
  versionDrop:         'hold',   // mute melodic channels, keep riddim
  skankEchoThrow:      'trigger', // dotted-eighth capture of one skank stab
  skankFloatThrow:     'trigger', // dotted-quarter 3:2 floating variant
  riddimSection:       'hold',   // bass+drums breakdown with skank echo return
  bassEmphasis:        'hold',   // dry low-shelf lift on the bass, eased in and out
  channelShape:        'hold',   // borrow a channel's sound-shaping slot (High Pass … Saturation)
};

/**
 * Continuous bus parameters — each maps to a field on useDrumPadStore.dubBus.
 * Value transforms normalize 0..1 → the expected setting range.
 */
/**
 * A continuous dub bus parameter: which setting it writes, and over what
 * range.
 *
 * The range used to be an opaque `transform` closure, which was enough to
 * WRITE a value from a controller but told a UI nothing — so the deck could
 * not draw a knob for one without restating its range beside this table, and
 * the two would drift. Every one of these is linear, so min and max say the
 * same thing the closure did and a reader can use them in both directions.
 */
export interface DubBusParamDef {
  field: string;
  min: number;
  max: number;
  /** Full words, as every DEViLBOX control label is. */
  label: string;
  unit?: string;
}

export const DUB_BUS_PARAMS: Record<string, DubBusParamDef> = {
  'dub.echoIntensity':   { field: 'echoIntensity',   min: 0,   max: 1,    label: 'Echo Intensity' },
  'dub.echoWet':         { field: 'echoWet',         min: 0,   max: 1,    label: 'Echo Wet' },
  'dub.echoRateMs':      { field: 'echoRateMs',      min: 40,  max: 1000, label: 'Echo Rate', unit: 'ms' },
  'dub.springWet':       { field: 'springWet',       min: 0,   max: 1,    label: 'Spring Wet' },
  'dub.returnGain':      { field: 'returnGain',      min: 0,   max: DUB_RETURN_GAIN_MAX, label: 'Return Gain' },
  'dub.hpfCutoff':       { field: 'hpfCutoff',       min: 20,  max: 1000, label: 'High Pass', unit: 'Hz' },
  'dub.sidechainAmount': { field: 'sidechainAmount', min: 0,   max: 1,    label: 'Sidechain' },
  // The BUS tab's own controls. They were not routable at all, so a
  // controller could drive the echo and the spring but not the tone — and the
  // X-Touch's encoder row had nothing worth assigning past the seventh knob
  // (2026-09-23). Ranges match the faders in the deck's BUS tab.
  'dub.bassShelfGainDb': { field: 'bassShelfGainDb', min: -12, max: 12,   label: 'Echo Bass Shelf', unit: 'dB' },
  'dub.masterBassDb':    { field: 'masterBassDb',    min: -12, max: 12,   label: 'Master Bass', unit: 'dB' },
  'dub.midScoopGainDb':  { field: 'midScoopGainDb',  min: -12, max: 6,    label: 'Mid Scoop', unit: 'dB' },
  'dub.stereoWidth':     { field: 'stereoWidth',     min: 0,   max: 2,    label: 'Stereo Width' },
  'dub.sweepAmount':     { field: 'sweepAmount',     min: 0,   max: 1,    label: 'Sweep Amount' },
  'dub.sweepRateHz':     { field: 'sweepRateHz',     min: 0.05, max: 3,   label: 'Sweep Rate', unit: 'Hz' },
  'dub.plateStageMix':   { field: 'plateStageMix',   min: 0,   max: 1,    label: 'Plate Mix' },
};
// Hold-disposer map. Key = full param name (including optional `.chN`).
const dubHoldDisposers = new Map<string, { dispose(): void }>();

/**
 * Last-resort bound on a hold opened from automation.
 *
 * A hold fired from a curve releases when the curve falls back below 0.5. A
 * curve holding a RISE with no matching FALL — which is what a take captured
 * across a stop, a pattern change or a reload leaves behind — therefore never
 * releases at all.
 *
 * Measured 2026-09-22 on jennipha.ahx: `transportTapeStop` fired from a
 * recorded curve and the song stayed in slow motion indefinitely.
 *
 * Deliberately generous. Sixteen bars at 125 BPM is about 31 seconds, so
 * anything tighter would cut a legitimate musical hold; this exists only so a
 * broken curve cannot hold the transport for ever.
 */
const DUB_CURVE_HOLD_CEILING_MS = 60_000;
const dubHoldWatchdogs = new Map<string, ReturnType<typeof setTimeout>>();

/** Drop a hold's disposer and its watchdog together, so neither outlives the other. */
function releaseDubHold(param: string): void {
  const timer = dubHoldWatchdogs.get(param);
  if (timer) { clearTimeout(timer); dubHoldWatchdogs.delete(param); }
  const disp = dubHoldDisposers.get(param);
  if (!disp) return;
  dubHoldDisposers.delete(param);
  try { disp.dispose(); } catch { /* already gone */ }
}
// Last-seen CC value per param — crossings drive press/release semantics.
const dubLastValues = new Map<string, number>();

function parseDubMoveParam(param: string): { moveId: string; channelId?: number } | null {
  if (!param.startsWith('dub.')) return null;
  const rest = param.slice(4);
  const parts = rest.split('.');
  const moveId = parts[0];
  if (!(moveId in DUB_MOVE_KINDS)) return null;
  if (parts.length === 1) return { moveId };
  const chMatch = parts[1].match(/^ch(\d+)$/);
  if (chMatch) return { moveId, channelId: parseInt(chMatch[1], 10) };
  return { moveId };
}

/**
 * Fire a dub move from the router, aiming a per-channel op that names no channel.
 *
 * A Layer B press (`dub.channelThrow`, no `.chN`) used to reach the move with
 * channelId undefined, and every per-channel op returns null on that — the
 * buttons did nothing (T23, 2026-11-27). A live press now aims where the deck's
 * op panel aims: the touched channel, else every visible channel. Lane events
 * carry their own `.chN` and are never re-aimed.
 */
async function fireDubMove(
  moveId: string,
  channelId: number | undefined,
  source: 'live' | 'lane',
): Promise<{ dispose(): void } | null> {
  // Aim is decided synchronously and resolved beside the DubRouter import, so a
  // global move (or a .chN press) takes exactly the one-import path it always did.
  const aim = channelId === undefined && source === 'live' && CHANNEL_OP_MOVE_IDS.has(moveId);
  const [{ fire }, channels] = await Promise.all([
    import('../../engine/dub/DubRouter'),
    aim ? resolveLiveDubTargetChannels() : null,
  ]);
  if (!channels) return fire(moveId, channelId, {}, source);
  const handles = channels
    .map(ch => fire(moveId, ch, {}, source))
    .filter((h): h is NonNullable<typeof h> => h !== null);
  if (handles.length === 0) return null;
  return { dispose: () => { for (const h of handles) { try { h.dispose(); } catch { /* already gone */ } } } };
}

/**
 * `dub.channelSend.ch<N>` — a channel's dub send as an automatable parameter.
 *
 * X5: riding the send is a dub gesture, and until this existed it was the one
 * gesture that could be performed but not recorded or replayed. It is
 * per-channel and continuous, so it matches neither the bus-wide continuous
 * params nor the move table, and gets its own branch.
 */
const CHANNEL_SEND_PREFIX = 'dub.channelSend.ch';

/**
 * `dub.shapeSlot.ch<N>` — a channel's sound-shaping slot as one lane value
 * (`encodeChannelShapeLane`): what DubRecorder writes when the slot is chosen
 * by hand or a live channelShape move holds it, and what a lane replays.
 */
const SHAPE_SLOT_PREFIX = 'dub.shapeSlot.ch';

/**
 * `dub.channelTouch.ch<N>` — a hand landing on a channel's fader.
 *
 * Touch-sensitive faders send this the instant you make contact, before the
 * fader has moved at all, and that is exactly the moment a desk decides which
 * channel you mean. It aims the deck's shared op panel: Skank, Float, Build
 * and Emph name a channel, and the channel they name is the one under your
 * hand.
 *
 * Distinct from the send CC on the same fader. Touching and riding are two
 * different gestures, and touching alone must be able to aim without moving
 * the send by a hair.
 *
 * Design: thoughts/shared/plans/2026-09-23-dub-deck-channel-section.md
 */
const CHANNEL_TOUCH_PREFIX = 'dub.channelTouch.ch';

/**
 * `dub.masterSend` — the master fader, which scales EVERY channel send.
 *
 * The X-Touch's ninth fader pointed at `dj.masterVolume`, a DJ parameter that
 * does nothing in the dub deck, so the one fader sitting under the performer's
 * right hand was dead (2026-09-23). On the deck's own master card that fader
 * writes every channel at once, and the hardware master must mean the same
 * thing — a master that moves a different mix from the one on screen is worse
 * than no master at all.
 */
const MASTER_SEND_PARAM = 'dub.masterSend';

/**
 * The transport row.
 *
 * A button press arrives as 1 and its release as 0; only the press acts, so a
 * transport button does not fire twice per tap.
 */
function routeSid303Parameter(key: string, value: number): void {
  void Promise.all([import('@/lib/gtultra/sid303'), import('@/stores/useGTUltraStore')]).then(([sid303, { useGTUltraStore }]) => {
    if (key === 'voiceCutoff' || key === 'voiceResonance' || key === 'voiceTone') {
      const voiceKey = key === 'voiceCutoff' ? 'cutoff' : key === 'voiceTone' ? 'tuning' : 'resonance';
      void import('@/lib/gtultra/sid303KnobAdapter').then((v) => v.setSid303VoiceKnob(v.getSid303VoiceSid(), voiceKey, value, v.getSid303VoiceVoice()));
      return;
    }
    const knob = sid303.SID303_KNOB_KEYS.find((k) => k === key);
    if (knob) sid303.setSid303Knob(useGTUltraStore.getState().currentInstrument, knob, value);
  });
}

/**
 * A knob of a synth whose config is one table (`params[]`, whole numbers unless the row says `continuous`): DUB-1 (`fm1dub.<index>`, ranges from
 * the shipped wasm's own table), AMB-1 (`fm1amb.<index>`, likewise), Chordism (`chordism.<key>`, CHORDISM_PARAMS), Monk (`monk.<key>`, MONK_PARAMS). Packaged synths: routePackageKnob.
 * The value goes through the store only; the store's fm1dub/chordism/monk update path applies it to the engine, so the synth never sees a
 * normalized 0..1 in its integer set().
 */
/**
 * A DFD Acid Engine knob (`dfdAcid.<id>`): the config holds natural units (DFD_ACID_PARAMS lo..hi), so the
 * normalized value is scaled here and written through the store only, like routeParamTableKnob.
 */
function routeDfdAcidKnob(field: string, normalized: number, instrumentId?: number): void {
  void import('@/engine/dfd-acid/dfdAcidParams').then(({ dfdAcidParam }) => {
    const def = dfdAcidParam(field);
    if (!def) return;
    const store = useInstrumentStore.getState();
    const id = instrumentId ?? store.currentInstrumentId;
    const instrument = store.instruments.find(i => i.id === id);
    if (!instrument || id === null || id === undefined) return;
    const pending = _pendingConfigUpdates.get(id)?.dfdAcid as Record<string, number> | undefined;
    const n = Math.min(1, Math.max(0, normalized));
    const raw = def.lo + n * (def.hi - def.lo);
    scheduleConfigUpdate(id, { dfdAcid: { ...instrument.dfdAcid, ...pending, [field]: def.steps ? Math.round(raw) : raw } });
  });
}

/** A knob of the Up Rough Ting voice section (`upRoughTing.voice.<key>`, or `.voice.<row>.<key>` for a value of the chain). `play` is the play button. */
function routeUpRoughTingVoiceKnob(field: string, normalized: number, instrumentId?: number): void {
  void Promise.all([import('@/engine/upRoughTing/upRoughTingVoice'), import('@/stores/useUpRoughTingStore')]).then(([voice, { useUpRoughTingStore }]) => {
    const store = useInstrumentStore.getState();
    const id = instrumentId ?? store.currentInstrumentId;
    const instrument = store.instruments.find(i => i.id === id);
    if (instrument?.synthType !== 'UpRoughTing' || id === null || id === undefined) return;
    if (field === 'play') {
      const synth = getToneEngine().getInstrument(id, instrument);
      if (synth && 'voicePlay' in synth) (synth as { voicePlay(on: boolean): void }).voicePlay(normalized >= 0.5);
      return;
    }
    const now = (_pendingConfigUpdates.get(id)?.upRoughTing ?? instrument.upRoughTing ?? {}) as UpRoughTingConfig;
    const next = field === 'preset'
      ? voice.withTingVoicePresetNumber(now, useUpRoughTingStore.getState().voicePresets[id] ?? [], Math.round(normalized * 4))
      : voice.withTingVoicePosition(now, field, normalized);
    if (next !== now) scheduleConfigUpdate(id, { upRoughTing: next });
  });
}

/** An Up Rough Ting knob (`upRoughTing.pad.<key>`, `.group.`, `.master.`): it turns the pad chosen on the front, or the group of that pad. */
function routeUpRoughTingKnob(field: string, normalized: number, instrumentId?: number): void {
  void Promise.all([import('@/engine/upRoughTing/upRoughTingKit'), import('@/stores/useUpRoughTingStore')]).then(([kit, { useUpRoughTingStore }]) => {
    const [block, key] = field.split('.') as [UpRoughTingBlock, string];
    if (field.startsWith('voice.')) { routeUpRoughTingVoiceKnob(field.slice(6), normalized, instrumentId); return; }
    const store = useInstrumentStore.getState();
    const id = instrumentId ?? store.currentInstrumentId;
    const instrument = store.instruments.find(i => i.id === id);
    if (instrument?.synthType !== 'UpRoughTing' || id === null || id === undefined) return;
    if ((block as string) === 'punch') { // `punch.<0 to 9>`: the value is the pressure, 0 lets go
      const synth = getToneEngine().getInstrument(id, instrument);
      if (synth && 'punch' in synth) (synth as { punch(punch: number, pressure: number): void }).punch(Number(key), Math.round(normalized * 255));
      return;
    }
    if ((block as string) === 'live') { // the live loop: `loop` catches and lets go at once, `leave` lets go on the next bar line
      const synth = getToneEngine().getInstrument(id, instrument);
      if (!synth || !('liveWindow' in synth)) return;
      const ting = synth as unknown as UpRoughTingSynth;
      if (key === 'loop') ting.live(normalized >= 0.5 ? 1 : 0);
      else if (key === 'leave' && normalized >= 0.5) ting.live(2);
      else if (key === 'size') ting.liveWindow({ size: Math.round(normalized * 4) });
      else if (key === 'start') ting.liveWindow({ start: Math.round(normalized * 255) });
      return;
    }
    if (field === 'master.tempo') { kit.turnTingTempo(normalized); return; }
    const pad = useUpRoughTingStore.getState().pads[id] ?? 0;
    const now = (_pendingConfigUpdates.get(id)?.upRoughTing ?? instrument.upRoughTing ?? {}) as UpRoughTingConfig;
    // `synth.<key>`: the preset of the chosen pad; a sample pad has none, and a control without use stays as it is
    const preset = kit.tingSynthOf(now, pad);
    if (block === 'synth' && (!preset || (kit.tingParam(block, key) as { unused?: string } | undefined)?.unused)) return;
    const index = block === 'pad' ? pad : block === 'group' ? Math.floor(pad / kit.TING_GROUP_PADS) : block === 'synth' ? preset - 1 : 0;
    // `keys.<control>`: Keys mode (on, pad, scale, key, octave) is one set per instrument, outside the parameter blocks
    const next = (block as string) === 'keys' ? (key in kit.TING_KEYS_RANGES ? kit.withTingKeysPosition(now, key as TingKeysControl, normalized) : now)
      // `master.effects.<kind>`: the switch of one main effect, on from the middle of the control up
      : field.startsWith('master.effects.') ? kit.withTingEffect(now, Number(field.slice(15)), normalized >= 0.5)
      // the core reads `effects`; the one choice sets both
      : field === 'master.effect' ? kit.withOnlyTingEffect(now, normalized * 7)
      : kit.withTingPosition(now, block, index, key, normalized);
    if (next !== now) scheduleConfigUpdate(id, { upRoughTing: next });
  });
}

/**
 * A Plaits knob (`plaits.<key>`): the config holds 0..1 for every knob and an index for the stepped keys (PLAITS_STEPPED_MAX),
 * so the value is written through the store only (the synth follows the store), like routeDfdAcidKnob.
 */
function routePlaitsKnob(field: string, normalized: number, instrumentId?: number): void {
  void import('@/engine/plaits/PlaitsSynth').then(({ PLAITS_CONFIG_KEYS, DEFAULT_PLAITS, PLAITS_STEPPED_MAX }) => {
    const key = PLAITS_CONFIG_KEYS.find(k => k === field);
    if (!key) return;
    const store = useInstrumentStore.getState();
    const id = instrumentId ?? store.currentInstrumentId;
    const instrument = store.instruments.find(i => i.id === id);
    if (!instrument || id === null || id === undefined) return;
    const pending = _pendingConfigUpdates.get(id)?.plaits as Record<string, number> | undefined;
    const n = Math.min(1, Math.max(0, normalized));
    const steps = PLAITS_STEPPED_MAX[key];
    const value = steps === undefined ? n : Math.round(n * steps);
    scheduleConfigUpdate(id, { plaits: { ...DEFAULT_PLAITS, ...instrument.plaits, ...pending, [key]: value } });
  });
}
/**
 * A Braids knob (`braids.<key>`): the config holds 0..1 for every knob and setting and an index for the stepped keys
 * (BRAIDS_STEPPED_MAX), so the value is written through the store only (the synth follows the store), like routePlaitsKnob.
 */
function routeBraidsKnob(field: string, normalized: number, instrumentId?: number): void {
  void import('@/engine/braids/BraidsSynth').then(({ BRAIDS_CONFIG_KEYS, DEFAULT_BRAIDS, BRAIDS_STEPPED_MAX }) => {
    const key = BRAIDS_CONFIG_KEYS.find(k => k === field);
    if (!key) return;
    const store = useInstrumentStore.getState();
    const id = instrumentId ?? store.currentInstrumentId;
    const instrument = store.instruments.find(i => i.id === id);
    if (!instrument || id === null || id === undefined) return;
    const pending = _pendingConfigUpdates.get(id)?.braids as Record<string, number> | undefined;
    const n = Math.min(1, Math.max(0, normalized));
    const steps = BRAIDS_STEPPED_MAX[key];
    const value = steps === undefined ? n : Math.round(n * steps);
    scheduleConfigUpdate(id, { braids: { ...DEFAULT_BRAIDS, ...instrument.braids, ...pending, [key]: value } });
  });
}

/**
 * A VIBE host knob (`vibeHost.p<index>`): index into the firmware's param_info table; the value is written through
 * the store in the param's own range (min..max, snapped to its steps) and the synth follows the store, like routeLaceKnob.
 */
function routeVibeHostKnob(field: string, normalized: number, instrumentId?: number): void {
  const index = /^p(\d+)$/.exec(field)?.[1];
  if (index === undefined) return;
  const store = useInstrumentStore.getState();
  const id = instrumentId ?? store.currentInstrumentId;
  const instrument = store.instruments.find(i => i.id === id);
  if (!instrument || id === null || id === undefined) return;
  void Promise.all([import('@/engine/vibe/VibeHostSynth'), import('@/engine/vibe/vibeFirmwareParams')]).then(
    async ([{ DEFAULT_VIBE_HOST }, { loadVibeFirmwareParams, vibeParamFromNormalized }]) => {
      const config = { ...DEFAULT_VIBE_HOST, ...instrument.vibeHost };
      const info = (await loadVibeFirmwareParams(config.firmwareId)).find(p => p.index === Number(index));
      if (!info) return;
      const pending = _pendingConfigUpdates.get(id)?.vibeHost as typeof config | undefined;
      const params = { ...config.params, ...pending?.params, [info.index]: vibeParamFromNormalized(info, normalized) };
      scheduleConfigUpdate(id, { vibeHost: { ...config, ...pending, params } });
    });
}

/**
 * A Lace knob (`lace.<key>`): the config holds 0..1 for every knob and an index for the stepped keys (LACE_STEPPED_MAX),
 * so the value is written through the store only (the synth follows the store), like routeElementsKnob.
 */
function routeLaceKnob(field: string, normalized: number, instrumentId?: number): void {
  void import('@/engine/lace/LaceSynth').then(({ LACE_CONFIG_KEYS, DEFAULT_LACE, LACE_STEPPED_MAX }) => {
    const key = LACE_CONFIG_KEYS.find(k => k === field);
    if (!key) return;
    const store = useInstrumentStore.getState();
    const id = instrumentId ?? store.currentInstrumentId;
    const instrument = store.instruments.find(i => i.id === id);
    if (!instrument || id === null || id === undefined) return;
    const pending = _pendingConfigUpdates.get(id)?.lace as Record<string, number> | undefined;
    const n = Math.min(1, Math.max(0, normalized));
    const steps = LACE_STEPPED_MAX[key];
    const value = steps === undefined ? n : Math.round(n * steps);
    scheduleConfigUpdate(id, { lace: { ...DEFAULT_LACE, ...instrument.lace, ...pending, [key]: value } });
  });
}

/**
 * An Elements or Rings knob (`elements.<key>`, `rings.<key>`): the config holds 0..1 for every knob and an index for
 * the discrete selectors, so the value is written through the store only (the synth follows the store), like routePlaitsKnob.
 */
function routeElementsKnob(field: string, normalized: number, instrumentId?: number): void {
  void import('@/engine/elements/ElementsSynth').then(({ ELEMENTS_CONFIG_KEYS, DEFAULT_ELEMENTS, ELEMENTS_STEPPED_MAX }) => {
    const key = ELEMENTS_CONFIG_KEYS.find(k => k === field);
    if (!key) return;
    const store = useInstrumentStore.getState();
    const id = instrumentId ?? store.currentInstrumentId;
    const instrument = store.instruments.find(i => i.id === id);
    if (!instrument || id === null || id === undefined) return;
    const pending = _pendingConfigUpdates.get(id)?.elements as Record<string, number> | undefined;
    const n = Math.min(1, Math.max(0, normalized));
    const steps = ELEMENTS_STEPPED_MAX[key];
    const value = steps === undefined ? n : Math.round(n * steps);
    scheduleConfigUpdate(id, { elements: { ...DEFAULT_ELEMENTS, ...instrument.elements, ...pending, [key]: value } });
  });
}

function routeRingsKnob(field: string, normalized: number, instrumentId?: number): void {
  void import('@/engine/rings/RingsSynth').then(({ RINGS_CONFIG_KEYS, DEFAULT_RINGS, RINGS_STEPPED_MAX }) => {
    const key = RINGS_CONFIG_KEYS.find(k => k === field);
    if (!key) return;
    const store = useInstrumentStore.getState();
    const id = instrumentId ?? store.currentInstrumentId;
    const instrument = store.instruments.find(i => i.id === id);
    if (!instrument || id === null || id === undefined) return;
    const pending = _pendingConfigUpdates.get(id)?.rings as Record<string, number> | undefined;
    const n = Math.min(1, Math.max(0, normalized));
    const steps = RINGS_STEPPED_MAX[key];
    const value = steps === undefined ? n : Math.round(n * steps);
    scheduleConfigUpdate(id, { rings: { ...DEFAULT_RINGS, ...instrument.rings, ...pending, [key]: value } });
  });
}


/**
 * A Mini-Tone TB-303 knob (`miniTone303.<id>`): the config holds the firmware raw units (MINITONE303_PARAMS lo..hi), so the
 * normalized value is scaled here and written through the store only, like routeParamTableKnob.
 */
function routeMiniTone303Knob(field: string, normalized: number, instrumentId?: number): void {
  void import('@/engine/minitone303/miniTone303Params').then(({ miniTone303Param }) => {
    const def = miniTone303Param(field);
    if (!def) return;
    const store = useInstrumentStore.getState();
    const id = instrumentId ?? store.currentInstrumentId;
    const instrument = store.instruments.find(i => i.id === id);
    if (!instrument || id === null || id === undefined) return;
    const pending = _pendingConfigUpdates.get(id)?.miniTone303 as Record<string, number> | undefined;
    const n = Math.min(1, Math.max(0, normalized));
    const raw = def.lo + n * (def.hi - def.lo);
    scheduleConfigUpdate(id, { miniTone303: { ...instrument.miniTone303, ...pending, [field]: def.steps ? Math.round(raw) : raw } });
  });
}

/** An ATEK303 knob (`atek303.<id>`): raw units of ATEK303_PARAMS lo..hi, same path as routeMiniTone303Knob. */
function routeAtek303Knob(field: string, normalized: number, instrumentId?: number): void {
  void import('@/engine/atek303/atek303Params').then(({ atek303Param }) => {
    const def = atek303Param(field);
    if (!def) return;
    const store = useInstrumentStore.getState();
    const id = instrumentId ?? store.currentInstrumentId;
    const instrument = store.instruments.find(i => i.id === id);
    if (!instrument || id === null || id === undefined) return;
    const pending = _pendingConfigUpdates.get(id)?.atek303 as Record<string, number> | undefined;
    const n = Math.min(1, Math.max(0, normalized));
    const raw = def.lo + n * (def.hi - def.lo);
    scheduleConfigUpdate(id, { atek303: { ...instrument.atek303, ...pending, [field]: def.steps ? Math.round(raw) : raw } });
  });
}

/** `amigaHybrid.<key>`: an effect or setting of the Amiga Hybrid song, or a parameter of the instrument's patch (the table of its kind). */
function routeAmigaHybridKnob(key: string, normalized: number, instrumentId?: number): void {
  const songDef = hybridSongParam(key);
  if (songDef) {
    // On demand: the song edits import the instrument store, which imports this file.
    import('@/lib/song/amigaHybridSongEdits').then((m) => m.setHybridSongValue(songDef, normalized, true)).catch((err: unknown) => console.error('[parameterRouter] Amiga Hybrid song edit failed:', err));
    return;
  }
  const waveDef = hybridWaveParam(key);
  if (waveDef) {
    import('@/lib/song/amigaHybridSongEdits').then((m) => m.setHybridWaveValue(waveDef, normalized, true)).catch((err: unknown) => console.error('[parameterRouter] Amiga Hybrid wavetable edit failed:', err));
    return;
  }
  const store = useInstrumentStore.getState();
  const id = instrumentId ?? store.currentInstrumentId;
  const current = store.instruments.find(i => i.id === id)?.amigaHybrid;
  const freeze = current && (current.kind === 1 || current.kind === 3) ? hybridFreezeParam(key) : undefined;
  const def = freeze ?? (current && hybridParam(current.kind, key));
  if (!current || !def || id === null || id === undefined) return;
  // Start from a pending (not yet flushed) write, so two knobs moved inside one frame both land.
  const pending = _pendingConfigUpdates.get(id)?.amigaHybrid as Partial<typeof current> | undefined;
  const value = def.min + Math.min(1, Math.max(0, normalized)) * (def.max - def.min);
  const latest = { ...current, ...pending };
  if (freeze) {
    const { patterns, patternOrder } = getTrackerStoreRef().getState() as { patterns: Pattern[]; patternOrder: number[] };
    scheduleConfigUpdate(id, { amigaHybrid: withHybridFreezeValue(latest, freeze, value, hybridFreezeStart(patterns, patternOrder, id)) });
  } else if ('offset' in def) scheduleConfigUpdate(id, { amigaHybrid: { ...latest, params: withHybridValue(latest.params, def, value) } });
}

function routeParamTableKnob(param: string, normalized: number, instrumentId?: number): void {
  const dot = param.indexOf('.');
  const configKey = param.slice(0, dot) as 'fm1dub' | 'dubplate' | 'kwasub' | 'loafbreaker' | 'fm1amb' | 'chordism' | 'monk';
  const field = param.slice(dot + 1);
  const ranges = configKey === 'fm1dub'
    ? import('@/engine/fm1dub/fm1dubWasm').then(m => m.loadFm1DubWasmData()).then(d => ({ index: Number(field), defs: d.params }))
    : configKey === 'dubplate'
    ? import('@/engine/dubplate/dubplateWasm').then(m => m.loadDubplateWasmData()).then(d => ({ index: Number(field), defs: d.params }))
    : configKey === 'kwasub'
    ? import('@/engine/kwasub/kwasubWasm').then(m => m.loadKWasubWasmData()).then(d => ({ index: Number(field), defs: d.params }))
    : configKey === 'loafbreaker'
    ? import('@/engine/loafbreaker/loafbreakerWasm').then(m => m.loadLoafBreakerWasmData()).then(d => ({ index: Number(field), defs: d.params }))
    : configKey === 'fm1amb'
    ? import('@/engine/fm1amb/fm1ambWasm').then(m => m.loadFm1AmbWasmData()).then(d => ({ index: Number(field), defs: d.params }))
    : configKey === 'monk'
    ? import('@/engine/monk/monkParams').then(m => ({ index: m.monkParamIndex(field), defs: m.MONK_PARAMS }))
    : import('@/engine/chordism/chordismParams').then(m => ({ index: m.CHORDISM_PARAMS.findIndex(d => d.key === field), defs: m.CHORDISM_PARAMS }));
  void ranges.then(({ index, defs }) => writeTableKnob(configKey, defs, index, normalized, instrumentId));
}

/** A knob of a packaged synth (src/packages) or of a lemus machine that is not a package yet, `<configKey>.<key>`; nothing on an instrument of another type. */
function routePackageKnob(param: string, normalized: number, instrumentId?: number): void {
  const { instruments, currentInstrumentId } = useInstrumentStore.getState();
  const type = instruments.find(i => i.id === (instrumentId ?? currentInstrumentId))?.synthType;
  const synthPackage = SynthRegistry.packageOf(type) ?? lemusTableOf(type);
  if (!synthPackage) return;
  const index = synthPackage.params.findIndex((d) => param === `${synthPackage.configKey}.${d.key}`);
  writeTableKnob(synthPackage.configKey, synthPackage.params, index, normalized, instrumentId);
}

type TableRow = { min: number; max: number; def: number; continuous?: boolean };

function writeTableKnob(configKey: string, defs: readonly TableRow[], index: number, normalized: number, instrumentId?: number): void {
  const def = defs[index];
  if (!def) return;
  const store = useInstrumentStore.getState();
  const id = instrumentId ?? store.currentInstrumentId;
  const instrument = store.instruments.find(i => i.id === id);
  if (!instrument || id === null || id === undefined) return;
  // Start from a pending (not yet flushed) write, so two knobs moved inside one frame both land.
  const pending = _pendingConfigUpdates.get(id)?.[configKey] as { params?: number[] } | undefined;
  const current = (instrument as unknown as Record<string, { params?: number[] } | undefined>)[configKey];
  const params = [...(pending?.params ?? current?.params ?? [])];
  for (let i = params.length; i <= index; i++) params[i] = defs[i]?.def ?? 0;
  const n = Math.min(1, Math.max(0, normalized));
  const value = def.min + n * (def.max - def.min);
  params[index] = def.continuous ? value : Math.round(value);
  scheduleConfigUpdate(id, { [configKey]: { ...current, ...pending, params } });
}

function routeTransportParameter(param: string, value: number): void {
  if (value <= 0.5) return;

  switch (param) {
    case 'transport.play':
      void import('@/engine/keyboard/commands/transport').then(({ playSong }) => playSong());
      return;
    case 'transport.stop':
      void import('@/engine/keyboard/commands/transport').then(({ stopPlayback }) => stopPlayback());
      return;
    // LOOP is Play Pattern — the owner's own mapping: "loop = play pattern".
    case 'transport.playPattern':
      void import('@/engine/keyboard/commands/transport').then(({ playPattern }) => playPattern());
      return;
    case 'transport.record':
      void import('@/stores/useEditorStore').then(({ useEditorStore }) => {
        useEditorStore.getState().toggleRecordMode();
      });
      return;
    case 'transport.nextPattern':
    case 'transport.prevPattern':
      void import('@/stores/useTrackerStore').then(({ useTrackerStore }) => {
        const tracker = useTrackerStore.getState();
        const order = tracker.patternOrder;
        if (!order?.length) return;
        const step = param === 'transport.nextPattern' ? 1 : -1;
        // Step within the ORDER, not the pattern list: the order is the
        // arrangement the performer hears, and two entries may name the
        // same pattern.
        const next = Math.min(order.length - 1, Math.max(0, tracker.currentPositionIndex + step));
        tracker.setCurrentPosition(next);
      });
      return;
    default:
      return;
  }
}

/** Channel sends the running master ALL ride started from. Latched on the
 *  ride's first write, cleared when it comes back to 0, so the transient
 *  writes in between never compound into the prior. shortcut: a user fader
 *  move mid-ride is overwritten until the ride lands; track it if that bites. */
let masterAllPrior: number[] | null = null;

function routeMasterAllRide(value: number, source: 'live' | 'lane'): void {
  const v = Math.max(0, Math.min(1, value));
  void import('../../stores/useMixerStore').then(({ useMixerStore }) => {
    const mixer = useMixerStore.getState();
    if (!masterAllPrior) {
      if (v <= 0) return; // not riding, nothing to restore
      masterAllPrior = mixer.channels.slice(0, liveDubChannelCount()).map((c, ch) => dubSendBaselines.peek(ch)?.dubSend ?? c?.dubSend ?? 0);
    }
    masterAllSends(masterAllPrior, v).forEach((send, ch) => {
      mixer.setChannelDubSend(ch, send, { source, transient: true });
    });
    if (v <= 0) masterAllPrior = null;
  });
  publishGlobalRide(MASTER_ALL_PARAM, v, source);
}

/** Announce a live bus-wide ride so DubRecorder writes it to the global lane
 *  under `param`; replay routes the lane back through routeDubParameter. */
function publishGlobalRide(param: string, value: number, source: 'live' | 'lane'): void {
  if (source !== 'live') return;
  void (async () => {
    const { publishChannelSend } = await import('../../lib/dub/channelSendStream');
    const { getCurrentRow } = await import('../../engine/dub/dubGrid');
    publishChannelSend({ channelId: -1, param, value, row: getCurrentRow(), source });
  })().catch(() => { /* dub subsystem not loaded — nothing is listening */ });
}

function routeDubParameter(param: string, value: number, source: 'live' | 'lane' = 'live'): void {
  // Per-channel shaping slot, before the move parser for the same reason as the send.
  if (param.startsWith(SHAPE_SLOT_PREFIX)) {
    const ch = parseInt(param.slice(SHAPE_SLOT_PREFIX.length), 10);
    if (!Number.isFinite(ch) || ch < 0) return;
    void Promise.all([import('../../stores/useMixerStore'), import('../../lib/dub/channelShape')]).then(([{ useMixerStore }, { decodeChannelShapeLane }]) => {
      const { kind, value: v } = decodeChannelShapeLane(value);
      useMixerStore.getState().setChannelDubShape(ch, kind, v, { source });
    });
    return;
  }

  // 0. Per-channel dub send — handled before the move parser, which does not
  //    know 'channelSend' and would reject it.
  if (param.startsWith(CHANNEL_SEND_PREFIX)) {
    const ch = parseInt(param.slice(CHANNEL_SEND_PREFIX.length), 10);
    if (!Number.isFinite(ch) || ch < 0) return;
    void import('../../stores/useMixerStore').then(({ useMixerStore }) => {
      // `source` carries through so a replayed ride is not recorded again as
      // a fresh one. NOT transient: automation replaying a ride is setting
      // where the fader rests, the same as the hand that recorded it.
      useMixerStore.getState().setChannelDubSend(ch, value, { source });
    });
    return;
  }

  // 0a. Master send — every channel at once, in ONE action. Looping
  //     `setChannelDubSend` here made the fader unusable: sixteen dispatches
  //     per CC, a hundred CCs a second (2026-09-23).
  if (param === MASTER_SEND_PARAM) {
    void import('../../stores/useMixerStore').then(({ useMixerStore }) => {
      useMixerStore.getState().setAllChannelDubSends(value, { source });
    });
    return;
  }

  // 0a'. Master ALL ride — Auto Dub throwing the whole mix (0 = every
  //      channel at its own send, 1 = every send open). ONE gesture, so it is
  //      recorded once, on the global lane, and replays through here. The
  //      channel writes are transient: recording them per channel drew the
  //      same curve in every channel's lane (2026-12-06).
  if (param === MASTER_ALL_PARAM) {
    routeMasterAllRide(value, source);
    return;
  }

  // 0b. Fader touch — aims the op panel, moves no audio.
  if (param.startsWith(CHANNEL_TOUCH_PREFIX)) {
    const ch = parseInt(param.slice(CHANNEL_TOUCH_PREFIX.length), 10);
    if (!Number.isFinite(ch) || ch < 0) return;
    void import('../../stores/useDubStore').then(({ useDubStore }) => {
      // Release (value 0) deliberately does NOT clear the target. Letting go
      // of a fader to reach for a button is the normal gesture; clearing on
      // release would un-aim the panel on the way to using it. The target
      // expires on its own.
      if (value > 0 && ch < liveDubChannelCount()) useDubStore.getState().touchOpTarget(ch);
    });
    return;
  }

  // 1. Continuous bus settings
  const busDef = DUB_BUS_PARAMS[param];
  if (busDef) {
    const v = busDef.min + value * (busDef.max - busDef.min);
    void import('../../stores/useDrumPadStore').then(({ useDrumPadStore }) => {
      useDrumPadStore.getState().setDubBus({ [busDef.field]: v });
    });
    // Auto Dub's bus rides (hpfCutoff, returnGain, echoIntensity, springWet)
    // and controller knobs were heard but never recorded (2026-12-06).
    publishGlobalRide(param, value, source);
    return;
  }

  // 2. Bus enable/disable toggle
  if (param === 'dub.enabled') {
    const on = value > 0.5;
    void import('../../stores/useDrumPadStore').then(({ useDrumPadStore }) => {
      useDrumPadStore.getState().setDubBus({ enabled: on });
    });
    return;
  }

  // 3. REC arm toggle
  if (param === 'dub.armed') {
    const on = value > 0.5;
    void import('../../stores/useDubStore').then(({ useDubStore }) => {
      useDubStore.getState().setArmed(on);
    });
    return;
  }

  // 4. Moves — trigger on upward cross, release holds on downward cross.
  // `source` propagates through to DubRouter.fire so automation-curve-
  // triggered moves are tagged 'lane' (DubRecorder ignores lane fires and
  // won't re-capture them into a feedback loop).
  const parsed = parseDubMoveParam(param);
  if (!parsed) return;
  const { moveId, channelId } = parsed;
  const kind = DUB_MOVE_KINDS[moveId];

  const prev = dubLastValues.get(param) ?? 0;
  dubLastValues.set(param, value);
  const wasPressed = prev > 0.5;
  const isPressed = value > 0.5;

  if (kind === 'trigger') {
    if (!wasPressed && isPressed) {
      void fireDubMove(moveId, channelId, source);
    }
    return;
  }

  // Latching, for a live press only.
  //
  // A momentary pad sends 127 down and 0 up, so a mute held this way lasts
  // exactly as long as the finger. The performer expects it to stay
  // (2026-09-24). A recorded lane still replays the rise and fall as a real
  // hold, which is why this is `source === 'live'` and not a property of the
  // move.
  if (source === 'live' && LATCHING_MOVES.has(moveId)) {
    if (!wasPressed && isPressed) {
      if (dubHoldDisposers.has(param)) {
        releaseDubHold(param);
      } else {
        void fireDubMove(moveId, channelId, source).then((disp) => {
          if (disp) dubHoldDisposers.set(param, disp);
        });
      }
    }
    return;
  }

  // hold semantics
  if (!wasPressed && isPressed) {
    void fireDubMove(moveId, channelId, source).then((disp) => {
      if (!disp) return;
      dubHoldDisposers.set(param, disp);
      const timer = setTimeout(() => {
        console.warn(
          `[parameterRouter] "${param}" held for ${DUB_CURVE_HOLD_CEILING_MS}ms with no `
          + 'release in its curve — releasing it. The curve has a rise with no fall.',
        );
        releaseDubHold(param);
      }, DUB_CURVE_HOLD_CEILING_MS);
      dubHoldWatchdogs.set(param, timer);
    });
  } else if (wasPressed && !isPressed) {
    releaseDubHold(param);
  }
}

// ============================================================================
// Route Tables
// Encode the same knowledge as the old updateBankParameter switch,
// but in a data-driven format keyed by MappableParameter.
// ============================================================================

/** One route per parameter of a Mutable Instruments effect module, from its table. */
const mutableRoutes = (prefix: string, effectType: string, params: readonly MutableParam[]): Record<string, ParameterRoute> =>
  Object.fromEntries(params.map((p) => [`${prefix}.${p.key}`, { type: 'effect', effectType, param: p.key, transform: (n: number) => fromNormalized(p, n) }]));

const PARAMETER_ROUTES: Record<string, ParameterRoute> = {
  // ── TR-808: panel keys are 0-100 ──
  'tr808.kick': { type: 'config', path: 'parameters.kick_level', transform: (n) => n * 100 },
  'tr808.snare': { type: 'config', path: 'parameters.snare_level', transform: (n) => n * 100 },
  'tr808.closedHat': { type: 'config', path: 'parameters.ch_level', transform: (n) => n * 100 },
  'tr808.openHat': { type: 'config', path: 'parameters.oh_level', transform: (n) => n * 100 },
  'tr808.clap': { type: 'config', path: 'parameters.clap_level', transform: (n) => n * 100 },
  'tr808.cowbell': { type: 'config', path: 'parameters.cowbell_level', transform: (n) => n * 100 },
  'tr808.cymbal': { type: 'config', path: 'parameters.cymbal_level', transform: (n) => n * 100 },
  'tr808.clave': { type: 'config', path: 'parameters.rimshot_level', transform: (n) => n * 100 },
  'tr808.kick.level': { type: 'config', path: 'parameters.kick_level', transform: (n) => n * 100 },
  'tr808.kick.tone': { type: 'config', path: 'parameters.kick_tone', transform: (n) => n * 100 },
  'tr808.kick.decay': { type: 'config', path: 'parameters.kick_decay', transform: (n) => n * 100 },
  'tr808.snare.level': { type: 'config', path: 'parameters.snare_level', transform: (n) => n * 100 },
  'tr808.snare.tone': { type: 'config', path: 'parameters.snare_tone', transform: (n) => n * 100 },
  'tr808.snare.snappy': { type: 'config', path: 'parameters.snare_snappy', transform: (n) => n * 100 },
  'tr808.closedhat.level': { type: 'config', path: 'parameters.ch_level', transform: (n) => n * 100 },
  'tr808.openhat.level': { type: 'config', path: 'parameters.oh_level', transform: (n) => n * 100 },
  'tr808.openhat.decay': { type: 'config', path: 'parameters.oh_decay', transform: (n) => n * 100 },
  'tr808.lowtom.level': { type: 'config', path: 'parameters.low_tom_level', transform: (n) => n * 100 },
  'tr808.lowtom.tune': { type: 'config', path: 'parameters.low_tom_tuning', transform: (n) => n * 100 },
  'tr808.midtom.level': { type: 'config', path: 'parameters.mid_tom_level', transform: (n) => n * 100 },
  'tr808.midtom.tune': { type: 'config', path: 'parameters.mid_tom_tuning', transform: (n) => n * 100 },
  'tr808.hitom.level': { type: 'config', path: 'parameters.hi_tom_level', transform: (n) => n * 100 },
  'tr808.hitom.tune': { type: 'config', path: 'parameters.hi_tom_tuning', transform: (n) => n * 100 },
  'tr808.clap.level': { type: 'config', path: 'parameters.clap_level', transform: (n) => n * 100 },
  'tr808.rimshot.level': { type: 'config', path: 'parameters.rimshot_level', transform: (n) => n * 100 },
  'tr808.cowbell.level': { type: 'config', path: 'parameters.cowbell_level', transform: (n) => n * 100 },
  'tr808.cymbal.level': { type: 'config', path: 'parameters.cymbal_level', transform: (n) => n * 100 },
  'tr808.cymbal.tone': { type: 'config', path: 'parameters.cymbal_tone', transform: (n) => n * 100 },
  'tr808.cymbal.decay': { type: 'config', path: 'parameters.cymbal_decay', transform: (n) => n * 100 },
  'tr808.accent': { type: 'config', path: 'parameters.accent_level', transform: (n) => n * 100 },
  'tr808.volume': { type: 'config', path: 'parameters.master_volume', transform: (n) => n * 100 },
  // ── Roland D-50 ──
  'd50.volume': { type: 'config', path: 'parameters.volume' },
  // ── Roland SA piano (MKS-20 panel): the chip's own ranges ──
  'mamersa.volume': { type: 'config', path: 'parameters.volume' },
  'mamersa.preset': { type: 'config', path: 'parameters.preset', transform: (n) => Math.round(n * 15) },
  'mamersa.chorusEnabled': { type: 'config', path: 'parameters.chorusEnabled', transform: (n) => Math.round(n) },
  'mamersa.chorusRate': { type: 'config', path: 'parameters.chorusRate', transform: (n) => Math.round(n * 14) },
  'mamersa.chorusDepth': { type: 'config', path: 'parameters.chorusDepth', transform: (n) => Math.round(n * 14) },
  'mamersa.tremoloEnabled': { type: 'config', path: 'parameters.tremoloEnabled', transform: (n) => Math.round(n) },
  'mamersa.tremoloRate': { type: 'config', path: 'parameters.tremoloRate', transform: (n) => Math.round(n * 14) },
  'mamersa.tremoloDepth': { type: 'config', path: 'parameters.tremoloDepth', transform: (n) => Math.round(n * 14) },
  'mamersa.efxEnabled': { type: 'config', path: 'parameters.efxEnabled', transform: (n) => Math.round(n) },
  'mamersa.phaserRate': { type: 'config', path: 'parameters.phaserRate' },
  'mamersa.phaserDepth': { type: 'config', path: 'parameters.phaserDepth' },
  // Speak & Spell speech chip (MAMETMS5220): the knobs and switches of the drawn panel
  'tms5220.volume': { type: 'config', path: 'parameters.volume' },
  'tms5220.cabinet': { type: 'config', path: 'parameters.cabinet' },
  'tms5220.stereo_width': { type: 'config', path: 'parameters.stereo_width' },
  'tms5220.brightness': { type: 'config', path: 'parameters.brightness' },
  'tms5220.k1_index': { type: 'config', path: 'parameters.k1_index', transform: (n) => Math.round(n * 31) },
  'tms5220.k2_index': { type: 'config', path: 'parameters.k2_index', transform: (n) => Math.round(n * 31) },
  'tms5220.k3_index': { type: 'config', path: 'parameters.k3_index', transform: (n) => Math.round(n * 31) },
  'tms5220.energy_index': { type: 'config', path: 'parameters.energy_index', transform: (n) => Math.round(n * 15) },
  'tms5220.pitch_index': { type: 'config', path: 'parameters.pitch_index', transform: (n) => Math.round(n * 63) },
  'tms5220.noise_mode': { type: 'config', path: 'parameters.noise_mode', transform: (n) => Math.round(n) },
  'tms5220.chirp_type': { type: 'config', path: 'parameters.chirp_type', transform: (n) => Math.round(n) },
  'tms5220.sing_mode': { type: 'config', path: 'parameters.sing_mode', transform: (n) => Math.round(n) },
  'tms5220.syllable_mode': { type: 'config', path: 'parameters.syllable_mode', transform: (n) => Math.round(n) },
  'tms5220.use_rom_words': { type: 'config', path: 'parameters.use_rom_words', transform: (n) => Math.round(n) },
  'tms5220.rom_knobs': { type: 'config', path: 'parameters.rom_knobs', transform: (n) => Math.round(n) },
  // ── CEM3394: the chip's own units, Hz on a logarithmic knob ──
  'cem3394.wave_select': { type: 'config', path: 'parameters.wave_select', transform: (n) => Math.round(n * 7) },
  'cem3394.pulse_width': { type: 'config', path: 'parameters.pulse_width' },
  'cem3394.mixer_balance': { type: 'config', path: 'parameters.mixer_balance' },
  'cem3394.cutoff': { type: 'config', path: 'parameters.cutoff', transform: (n) => 20 * Math.pow(20000 / 20, n) },
  'cem3394.resonance': { type: 'config', path: 'parameters.resonance' },
  'cem3394.modulation': { type: 'config', path: 'parameters.modulation' },
  'cem3394.vco_frequency': { type: 'config', path: 'parameters.vco_frequency', transform: (n) => 8 * Math.pow(12544 / 8, n) },
  'cem3394.volume': { type: 'config', path: 'parameters.volume' },
  // ── MAME VFX (ES5506): VFXSynth.set(<key>) via the direct path, store via parameters.<key> ──
  'mamevfx.wave': { type: 'config', path: 'parameters.wave' },
  'mamevfx.wave_start': { type: 'config', path: 'parameters.wave_start' },
  'mamevfx.wave_end': { type: 'config', path: 'parameters.wave_end' },
  'mamevfx.pitch': { type: 'config', path: 'parameters.pitch' },
  'mamevfx.fine': { type: 'config', path: 'parameters.fine' },
  'mamevfx.cutoff': { type: 'config', path: 'parameters.cutoff' },
  'mamevfx.resonance': { type: 'config', path: 'parameters.resonance' },
  'mamevfx.filter_env': { type: 'config', path: 'parameters.filter_env' },
  'mamevfx.filter_vel': { type: 'config', path: 'parameters.filter_vel' },
  'mamevfx.attack': { type: 'config', path: 'parameters.attack' },
  'mamevfx.decay': { type: 'config', path: 'parameters.decay' },
  'mamevfx.sustain': { type: 'config', path: 'parameters.sustain' },
  'mamevfx.release': { type: 'config', path: 'parameters.release' },
  'mamevfx.volume': { type: 'config', path: 'parameters.volume' },
  // the effect chip: the effect, where the voices go, and the 12 settings of the chosen effect
  // another effect starts from its own defaults, as the panel select and the VFX do
  'mamevfx.effect': { type: 'config', path: 'parameters.effect',
    alongside: (from, to) => (vfxEffectFromUnit(from) === vfxEffectFromUnit(to) ? {} : vfxEffectDefaults(vfxKnownEffect(to))) },
  'mamevfx.output': { type: 'config', path: 'parameters.output' },
  'mamevfx.fx1': { type: 'config', path: 'parameters.fx1' },
  'mamevfx.fx2': { type: 'config', path: 'parameters.fx2' },
  'mamevfx.fx3': { type: 'config', path: 'parameters.fx3' },
  'mamevfx.fx4': { type: 'config', path: 'parameters.fx4' },
  'mamevfx.fx5': { type: 'config', path: 'parameters.fx5' },
  'mamevfx.fx6': { type: 'config', path: 'parameters.fx6' },
  'mamevfx.fx7': { type: 'config', path: 'parameters.fx7' },
  'mamevfx.fx8': { type: 'config', path: 'parameters.fx8' },
  'mamevfx.fx9': { type: 'config', path: 'parameters.fx9' },
  'mamevfx.fx10': { type: 'config', path: 'parameters.fx10' },
  'mamevfx.fx11': { type: 'config', path: 'parameters.fx11' },
  'mamevfx.fx12': { type: 'config', path: 'parameters.fx12' },
  // ── 303 Main ──────────────────────────────────────────────────────
  'cutoff':       { type: 'config', path: 'tb303.filter.cutoff' },
  'resonance':    { type: 'config', path: 'tb303.filter.resonance' },
  'envMod':       { type: 'config', path: 'tb303.filterEnvelope.envMod' },
  'decay':        { type: 'config', path: 'tb303.filterEnvelope.decay' },
  'accent':       { type: 'config', path: 'tb303.accent.amount' },
  'overdrive':    { type: 'config', path: 'tb303.overdrive.amount', transform: n => n * 100 },
  'slideTime':    { type: 'config', path: 'tb303.slide.time' },

  // ── 303 Oscillator ──────────────────────────────────────────────
  'tuning':               { type: 'config', path: 'tb303.tuning' },
  'waveform':             { type: 'config', path: 'tb303.oscillator.waveformBlend' },
  'pulseWidth':           { type: 'config', path: 'tb303.oscillator.pulseWidth' },
  'subOscGain':           { type: 'config', path: 'tb303.oscillator.subOscGain' },
  'subOscBlend':          { type: 'config', path: 'tb303.oscillator.subOscBlend' },
  'pitchToPw':            { type: 'config', path: 'tb303.oscillator.pitchToPw' },
  'volume':               { type: 'config', path: 'tb303.volume' },

  // ── 303 MOJO (filter character) ──────────────────────────────────
  'passbandCompensation': { type: 'config', path: 'tb303.devilFish.passbandCompensation' },
  'resTracking':          { type: 'config', path: 'tb303.devilFish.resTracking' },
  'filterInputDrive':     { type: 'config', path: 'tb303.devilFish.filterInputDrive' },
  'diodeCharacter':       { type: 'config', path: 'tb303.devilFish.diodeCharacter' },
  'duffingAmount':        { type: 'config', path: 'tb303.devilFish.duffingAmount', transform: n => -1 + n * 2 },
  'filterFmDepth':        { type: 'config', path: 'tb303.devilFish.filterFmDepth' },
  'lpBpMix':              { type: 'config', path: 'tb303.devilFish.lpBpMix' },

  // ── 303 DevilFish (circuit mods) ───────────────────────────────
  'normalDecay':          { type: 'config', path: 'tb303.devilFish.normalDecay' },
  'accentDecay':          { type: 'config', path: 'tb303.devilFish.accentDecay' },
  'softAttack':           { type: 'config', path: 'tb303.devilFish.softAttack' },
  'accentSoftAttack':     { type: 'config', path: 'tb303.devilFish.accentSoftAttack' },
  'vegDecay':             { type: 'config', path: 'tb303.devilFish.vegDecay' },
  'vegSustain':           { type: 'config', path: 'tb303.devilFish.vegSustain' },
  'filterTracking':       { type: 'config', path: 'tb303.devilFish.filterTracking' },
  'stageNLAmount':        { type: 'config', path: 'tb303.devilFish.stageNLAmount' },
  'ensembleAmount':       { type: 'config', path: 'tb303.devilFish.ensembleAmount' },

  // ── 303 Korg (ladder filter) ───────────────────────────────────
  'korgBite':             { type: 'config', path: 'tb303.devilFish.korgBite' },
  'korgClip':             { type: 'config', path: 'tb303.devilFish.korgClip' },
  'korgCrossmod':         { type: 'config', path: 'tb303.devilFish.korgCrossmod' },
  'korgQSag':             { type: 'config', path: 'tb303.devilFish.korgQSag' },
  'korgSharpness':        { type: 'config', path: 'tb303.devilFish.korgSharpness' },

  // ── 303 LFO ────────────────────────────────────────────────────
  'lfoRate':              { type: 'config', path: 'tb303.lfo.rate' },
  'lfoContour':           { type: 'config', path: 'tb303.lfo.contour', transform: n => -1 + n * 2 },
  'lfoPitchDepth':        { type: 'config', path: 'tb303.lfo.pitchDepth' },
  'lfoPwmDepth':          { type: 'config', path: 'tb303.lfo.pwmDepth' },
  'lfoFilterDepth':       { type: 'config', path: 'tb303.lfo.filterDepth' },
  'lfoStiffDepth':        { type: 'config', path: 'tb303.lfo.stiffDepth' },

  // ── 303 FX ─────────────────────────────────────────────────────
  'chorusMix':            { type: 'config', path: 'tb303.chorus.mix' },
  'phaserRate':           { type: 'config', path: 'tb303.phaser.rate' },
  'phaserWidth':          { type: 'config', path: 'tb303.phaser.depth' },
  'phaserFeedback':       { type: 'config', path: 'tb303.phaser.feedback' },
  'phaserMix':            { type: 'config', path: 'tb303.phaser.mix' },
  'delayTime':            { type: 'config', path: 'tb303.delay.time' },
  'delayFeedback':        { type: 'config', path: 'tb303.delay.feedback' },
  'delayTone':            { type: 'config', path: 'tb303.delay.tone' },
  'delayMix':             { type: 'config', path: 'tb303.delay.mix' },
  'delaySpread':          { type: 'config', path: 'tb303.delay.stereo' },

  // ── Siren ─────────────────────────────────────────────────────────
  'siren.osc.frequency':   { type: 'config', path: 'dubSiren.oscillator.frequency', transform: n => 60 + (n * 940) },
  'siren.lfo.rate':        { type: 'config', path: 'dubSiren.lfo.rate',             transform: n => 0.1 + (n * 19.9) },
  'siren.lfo.depth':       { type: 'config', path: 'dubSiren.lfo.depth',            transform: n => n * 500 },
  'siren.delay.time':      { type: 'config', path: 'dubSiren.delay.time',           transform: n => 0.01 + (n * 0.99) },
  'siren.delay.feedback':  { type: 'config', path: 'dubSiren.delay.feedback',       transform: n => n * 0.95 },
  'siren.delay.wet':       { type: 'config', path: 'dubSiren.delay.wet' },
  'siren.filter.frequency':{ type: 'config', path: 'dubSiren.filter.frequency',     transform: n => 20 + (n * 9980) },
  'siren.reverb.wet':      { type: 'config', path: 'dubSiren.reverb.wet' },

  // ── Furnace FM ────────────────────────────────────────────────────
  'furnace.algorithm':  { type: 'config', path: 'furnace.algorithm',  transform: n => Math.round(n * 7) },
  'furnace.feedback':   { type: 'config', path: 'furnace.feedback',   transform: n => Math.round(n * 7) },
  'furnace.op1TL':      { type: 'config', path: 'furnace.operators.0.tl', transform: n => Math.round(n * 127) },
  'furnace.op1AR':      { type: 'config', path: 'furnace.operators.0.ar', transform: n => Math.round(n * 31) },
  'furnace.op1DR':      { type: 'config', path: 'furnace.operators.0.dr', transform: n => Math.round(n * 31) },
  'furnace.op1SL':      { type: 'config', path: 'furnace.operators.0.sl', transform: n => Math.round(n * 15) },
  'furnace.op1RR':      { type: 'config', path: 'furnace.operators.0.rr', transform: n => Math.round(n * 15) },
  'furnace.fms':        { type: 'config', path: 'furnace.fms',        transform: n => Math.round(n * 7) },

  // ── V2 ────────────────────────────────────────────────────────────
  'v2.osc1Level':     { type: 'config', path: 'v2.osc1.level',          transform: n => Math.round(n * 127) },
  'v2.filter1Cutoff': { type: 'config', path: 'v2.filter1.cutoff',      transform: n => Math.round(n * 127) },
  'v2.filter1Reso':   { type: 'config', path: 'v2.filter1.resonance',   transform: n => Math.round(n * 127) },
  'v2.envAttack':     { type: 'config', path: 'v2.envelope.attack',     transform: n => Math.round(n * 127) },
  'v2.envDecay':      { type: 'config', path: 'v2.envelope.decay',      transform: n => Math.round(n * 127) },
  'v2.envSustain':    { type: 'config', path: 'v2.envelope.sustain',    transform: n => Math.round(n * 127) },
  'v2.envRelease':    { type: 'config', path: 'v2.envelope.release',    transform: n => Math.round(n * 127) },
  'v2.lfo1Depth':     { type: 'config', path: 'v2.lfo1.depth',         transform: n => Math.round(n * 127) },

  // ── Synare ────────────────────────────────────────────────────────
  'synare.tune':         { type: 'config', path: 'synare.oscillator.tune',        transform: n => 20 + n * 980 },
  'synare.osc2Mix':      { type: 'config', path: 'synare.oscillator2.mix' },
  'synare.filterCutoff': { type: 'config', path: 'synare.filter.cutoff',          transform: n => 20 * Math.pow(20000 / 20, n) },
  'synare.filterReso':   { type: 'config', path: 'synare.filter.resonance',       transform: n => n * 100 },
  'synare.filterEnvMod': { type: 'config', path: 'synare.filter.envMod',          transform: n => n * 100 },
  'synare.filterDecay':  { type: 'config', path: 'synare.filter.decay',           transform: n => 10 + n * 1990 },
  'synare.sweepAmount':  { type: 'config', path: 'synare.sweep.amount',           transform: n => n * 48 },
  'synare.sweepTime':    { type: 'config', path: 'synare.sweep.time',             transform: n => 5 + n * 495 },
  'synare.fine':         { type: 'config', path: 'synare.oscillator.fine',        transform: n => -100 + n * 200 },
  'synare.osc2Detune':   { type: 'config', path: 'synare.oscillator2.detune',     transform: n => -24 + n * 48 },
  'synare.decay':        { type: 'config', path: 'synare.envelope.decay',         transform: n => 10 + n * 1990 },
  'synare.sustain':      { type: 'config', path: 'synare.envelope.sustain' },
  'synare.noiseMix':     { type: 'config', path: 'synare.noise.mix' },
  'synare.noiseColor':   { type: 'config', path: 'synare.noise.color',            transform: n => n * 100 },
  'synare.lfoRate':      { type: 'config', path: 'synare.lfo.rate',               transform: n => 0.1 + n * 19.9 },
  'synare.lfoDepth':     { type: 'config', path: 'synare.lfo.depth',              transform: n => n * 100 },

  // ── Dexed (DX7) ──────────────────────────────────────────────────
  'dexed.algorithm':   { type: 'config', path: 'dexed.algorithm',         transform: n => Math.round(n * 31) },
  'dexed.feedback':    { type: 'config', path: 'dexed.feedback',          transform: n => Math.round(n * 7) },
  'dexed.op1Level':    { type: 'config', path: 'dexed.operators.0.level', transform: n => Math.round(n * 99) },
  'dexed.op1Coarse':   { type: 'config', path: 'dexed.operators.0.coarse', transform: n => Math.round(n * 31) },
  'dexed.lfoSpeed':    { type: 'config', path: 'dexed.lfoSpeed',          transform: n => Math.round(n * 99) },
  'dexed.lfoPitchMod': { type: 'config', path: 'dexed.lfoPitchModDepth',  transform: n => Math.round(n * 99) },
  'dexed.lfoAmpMod':   { type: 'config', path: 'dexed.lfoAmpModDepth',   transform: n => Math.round(n * 99) },
  'dexed.transpose':   { type: 'config', path: 'dexed.transpose',         transform: n => Math.round(-24 + n * 48) },

  // ── OBXd (removed — kept for backwards compat with saved MIDI mappings) ──
  'obxd.osc1Level':    { type: 'config', path: 'obxd.osc1Level' },
  'obxd.osc2Level':    { type: 'config', path: 'obxd.osc2Level' },
  'obxd.filterCutoff': { type: 'config', path: 'obxd.filterCutoff' },
  'obxd.filterReso':   { type: 'config', path: 'obxd.filterResonance' },
  'obxd.filterEnv':    { type: 'config', path: 'obxd.filterEnvAmount' },
  'obxd.ampAttack':    { type: 'config', path: 'obxd.ampAttack' },
  'obxd.ampDecay':     { type: 'config', path: 'obxd.ampDecay' },
  'obxd.volume':       { type: 'config', path: 'obxd.masterVolume' },

  // ── SpaceLaser ────────────────────────────────────────────────────
  'spacelaser.startFreq':   { type: 'config', path: 'spaceLaser.laser.startFreq',    transform: n => 100 + n * 9900 },
  'spacelaser.endFreq':     { type: 'config', path: 'spaceLaser.laser.endFreq',      transform: n => 20 + n * 4980 },
  'spacelaser.sweepTime':   { type: 'config', path: 'spaceLaser.laser.sweepTime',    transform: n => 10 + n * 2990 },
  'spacelaser.fmAmount':    { type: 'config', path: 'spaceLaser.fm.amount',          transform: n => n * 100 },
  'spacelaser.fmRatio':     { type: 'config', path: 'spaceLaser.fm.ratio',           transform: n => 0.5 + n * 15.5 },
  'spacelaser.filterCutoff':{ type: 'config', path: 'spaceLaser.filter.cutoff',      transform: n => 20 * Math.pow(20000 / 20, n) },
  'spacelaser.filterReso':  { type: 'config', path: 'spaceLaser.filter.resonance',   transform: n => n * 100 },
  'spacelaser.delayWet':    { type: 'config', path: 'spaceLaser.delay.wet' },

  // ── SAM Speech ────────────────────────────────────────────────────
  'sam.pitch':  { type: 'config', path: 'sam.pitch',  transform: n => Math.round(n * 255) },
  'sam.speed':  { type: 'config', path: 'sam.speed',  transform: n => Math.round(n * 255) },
  'sam.mouth':  { type: 'config', path: 'sam.mouth',  transform: n => Math.round(n * 255) },
  'sam.throat': { type: 'config', path: 'sam.throat', transform: n => Math.round(n * 255) },

  // ── TonewheelOrgan: controller knobs; its page and the melodica have their routes in standalonePages.ts ──
  'organ.drawbar16':    { type: 'config', path: 'parameters.drawbar16', transform: n => n * 8, storeOnly: true },
  'organ.drawbar8':     { type: 'config', path: 'parameters.drawbar8', transform: n => n * 8, storeOnly: true },
  'organ.drawbar4':     { type: 'config', path: 'parameters.drawbar4', transform: n => n * 8, storeOnly: true },
  'organ.percussion':   { type: 'config', path: 'parameters.percussion', transform: n => Math.round(n * 2), storeOnly: true },
  'organ.vibratoType':  { type: 'config', path: 'parameters.vibratoType', transform: n => Math.round(n * 5), storeOnly: true },
  'organ.vibratoDepth': { type: 'config', path: 'parameters.vibratoDepth', transform: n => n, storeOnly: true },
  'organ.overdrive':    { type: 'config', path: 'parameters.overdrive', transform: n => n, storeOnly: true },
  'organ.volume':       { type: 'config', path: 'parameters.volume', transform: n => n, storeOnly: true },

  // ── FX (Space Echo) ──────────────────────────────────────────────
  'enhancer.amount':   { type: 'effect', effectType: 'AmigaSoundEnhancer', param: 'amount', transform: n => n * 40 },
  'echo.rate':         { type: 'effect', effectType: 'SpaceEcho', param: 'rate',         transform: n => 50 + (n * 950) },
  'echo.intensity':    { type: 'effect', effectType: 'SpaceEcho', param: 'intensity',    transform: n => n * 1.2 },
  'echo.echoVolume':   { type: 'effect', effectType: 'SpaceEcho', param: 'echoVolume' },
  'echo.reverbVolume': { type: 'effect', effectType: 'SpaceEcho', param: 'reverbVolume' },
  'echo.mode':         { type: 'effect', effectType: 'SpaceEcho', param: 'mode',         transform: n => Math.floor(1 + n * 11) },

  // ── FX (Mutable Instruments Clouds and Warps) ────────────────────
  ...mutableRoutes('clouds', 'Clouds', CLOUDS_PARAMS),
  ...mutableRoutes('warps', 'Warps', WARPS_PARAMS),

  // ── FX (lemus: BBE 362, RAT, 3630) ───────────────────────────────────────────
  ...mutableRoutes('bbe362', 'LemusBbe362', BBE362_PARAMS),
  ...mutableRoutes('lemusRat', 'LemusRat', RAT_PARAMS),
  ...mutableRoutes('a3630', 'LemusA3630', A3630_PARAMS),

  // ── FX (the pedals of engine/effects/pedals.ts) ──
  ...mutableRoutes(PITCH_FORMANT.prefix, 'PitchFormant', PITCH_FORMANT.params),
  ...PEDAL_TYPES.map((type) => mutableRoutes(PEDALS[type].prefix, type, PEDALS[type].params)).reduce((all, one) => ({ ...all, ...one }), {}),

  // ── FX (the amps of constants/hostedAmps.ts) ──
  ...Object.fromEntries(HOSTED_AMP_TYPES.flatMap((type) => HOSTED_AMPS[type].params.map((p): [string, ParameterRoute] =>
    [`${HOSTED_AMPS[type].prefix}.${p.route}`, { type: 'effect', effectType: type, param: p.key, transform: (n: number) => fromNormalized(p, n) }]))),

  // ── FX (Bi-Phase) ────────────────────────────────────────────────
  'biphase.rateA':    { type: 'effect', effectType: 'BiPhase', param: 'rateA',    transform: n => 0.1 + (n * 9.9) },
  'biphase.feedback': { type: 'effect', effectType: 'BiPhase', param: 'feedback', transform: n => n * 0.95 },
  'biphase.routing':  { type: 'effect', effectType: 'BiPhase', param: 'routing',  transform: n => n > 0.5 ? 1 : 0 },

  // ── Mixer ─────────────────────────────────────────────────────────
  'mixer.volume': { type: 'config', path: 'volume', transform: n => -60 + (n * 60) },
  'mixer.pan':    { type: 'config', path: 'pan',    transform: n => -100 + (n * 200) },

  // A sample's fades: read from the envelope (ms) when its next note starts (setSampleNote).
  'sampler.attack':  { type: 'config', path: 'envelope.attack',  transform: n => n * 2000, storeOnly: true },
  'sampler.release': { type: 'config', path: 'envelope.release', transform: n => n * 5000, storeOnly: true },

  // ── Channel Filters (DJ-style sweeps for ALL channels) ──────────
  'mixer.filterPosition':  { type: 'channelFilter', filterParam: 'position',  transform: n => n * 2 - 1 }, // 0-1 → -1..+1
  'mixer.filterResonance': { type: 'channelFilter', filterParam: 'resonance' }, // 0-1 pass-through

  // ── Master FX (placeholder — routed via routeMasterFXParameter) ──
  // These are handled specially since they target the master effects chain
  // rather than per-instrument config. The route entries exist so hasRoute()
  // returns true for them.
  'masterFx.slot0.wet':      { type: 'config', path: '__masterFx__' },
  'masterFx.slot0.param0':   { type: 'config', path: '__masterFx__' },
  'masterFx.slot1.wet':      { type: 'config', path: '__masterFx__' },
  'masterFx.slot1.param0':   { type: 'config', path: '__masterFx__' },
  'masterFx.slot2.wet':      { type: 'config', path: '__masterFx__' },
  'masterFx.slot2.param0':   { type: 'config', path: '__masterFx__' },
  'masterFx.slot3.wet':      { type: 'config', path: '__masterFx__' },
  'masterFx.slot4.wet':      { type: 'config', path: '__masterFx__' },
  'masterFx.slot5.wet':      { type: 'config', path: '__masterFx__' },
  'masterFx.slot6.wet':      { type: 'config', path: '__masterFx__' },
  'masterFx.slot7.wet':      { type: 'config', path: '__masterFx__' },
  'masterFx.masterVolume':   { type: 'config', path: '__masterFx__' },
  'masterFx.limiterCeiling': { type: 'config', path: '__masterFx__' },

  // ── Page knobs whose value the config keeps under another name or in other units ──
  ...Object.fromEntries(STORED_KNOB_ROUTES.map(([id, route]): [string, ParameterRoute] => [id, { type: 'config', ...route }])),

  // ── Synths whose routes come from their knob page ────────────────
  ...Object.fromEntries(STANDALONE_ROUTES.map(([id, { path, transform }]): [string, ParameterRoute] => [id, { type: 'config', path, transform, storeOnly: true }])),
};

// ============================================================================
// Throttle for direct synth calls — prevent audio glitches from rapid MIDI CC
// ============================================================================

const _pendingSynthUpdates: Map<number, Map<string, number>> = new Map();
let _synthFlushScheduled = false;

function flushSynthUpdates(): void {
  _synthFlushScheduled = false;
  try {
    const engine = getToneEngine();
    for (const [instrumentId, params] of _pendingSynthUpdates) {
      let found = false;
      engine.instruments.forEach((instrument, key) => {
        if (instrumentIdFromKey(key) !== instrumentId) return;
        found = true;
        const synthObj = instrument as unknown as Record<string, unknown>;
        if (typeof synthObj.set === 'function') {
          for (const [param, value] of params) {
            try {
              // Call set() as a method on the object to preserve `this` binding.
              // Also handle Tone.js native synths which expect set({key: value}).
              (synthObj as any).set(param, value);
            } catch {
              // Tone.js synths: set() expects an object, not (string, number)
              try { (synthObj as any).set({ [param]: value }); } catch { /* ignore */ }
            }
          }
        }
      });
      if (!found && (globalThis as Record<string, unknown>).MIDI_DEBUG) {
        console.warn(`[SynthFlush] NO MATCH for instId=${instrumentId} — engine has ${engine.instruments.size} instruments`);
      }
    }
  } catch (e) {
    console.warn('[KnobRoute] flush error:', e);
  }
  _pendingSynthUpdates.clear();
}

function sendDirectToSynth(instrumentId: number, param: string, value: number): void {
  // Coalesce rapid updates — only send to synth at ~60Hz (requestAnimationFrame)
  let instrumentParams = _pendingSynthUpdates.get(instrumentId);
  if (!instrumentParams) {
    instrumentParams = new Map();
    _pendingSynthUpdates.set(instrumentId, instrumentParams);
  }
  instrumentParams.set(param, value);

  if (!_synthFlushScheduled) {
    _synthFlushScheduled = true;
    requestAnimationFrame(flushSynthUpdates);
  }
}

// ============================================================================
// Deep-set helper for nested config paths
// ============================================================================

/**
 * Build a nested update object from a dot-path and value.
 * e.g., buildNestedUpdate('tb303.filter.cutoff', 0.5, instrument)
 * returns { tb303: { ...instrument.tb303, filter: { ...instrument.tb303.filter, cutoff: 0.5 } } }
 *
 * For array-indexed paths like 'furnace.operators.0.tl':
 * returns { furnace: { ...instrument.furnace, operators: [...operators with [0].tl = value] } }
 */
function buildNestedUpdate(
  path: string,
  value: ReturnType<StoredKnobRoute['valueAt']>,
  instrument: Record<string, unknown>
): Record<string, unknown> {
  const parts = path.split('.');

  // Simple top-level property (e.g., 'volume', 'pan')
  if (parts.length === 1) {
    return { [parts[0]]: value };
  }

  // Start from the first key
  const rootKey = parts[0];
  const rootCurrent = (instrument[rootKey] || {}) as Record<string, unknown>;

  if (parts.length === 2) {
    // Simple 2-level: e.g., 'obxd.filterCutoff'
    return { [rootKey]: { ...rootCurrent, [parts[1]]: value } };
  }

  if (parts.length === 3) {
    // 3-level: e.g., 'tb303.filter.cutoff'
    const midKey = parts[1];
    const leafKey = parts[2];
    const midCurrent = (rootCurrent[midKey] || {}) as Record<string, unknown>;
    return { [rootKey]: { ...rootCurrent, [midKey]: { ...midCurrent, [leafKey]: value } } };
  }

  if (parts.length === 4 && /^\d+$/.test(parts[2])) {
    // Array case: e.g., 'furnace.operators.0.tl' or 'dexed.operators.0.level'
    const arrayKey = parts[1];
    const arrayIndex = parseInt(parts[2]);
    const leafKey = parts[3];
    const rawArr = rootCurrent[arrayKey];
    const currentArray = Array.isArray(rawArr) ? [...rawArr] as Record<string, unknown>[] : [] as Record<string, unknown>[];
    currentArray[arrayIndex] = { ...currentArray[arrayIndex], [leafKey]: value };
    return { [rootKey]: { ...rootCurrent, [arrayKey]: currentArray } };
  }

  // Deeper, e.g. 'furnace.esfm.operators.0.dt'
  const write = (node: unknown, [key, ...rest]: string[]): unknown => {
    if (key === undefined) return value;
    const copy = (Array.isArray(node) ? [...node] : { ...(node as object | undefined) }) as Record<string, unknown>;
    copy[key] = write(copy[key], rest);
    return copy;
  };
  return { [rootKey]: write(rootCurrent, parts.slice(1)) };
}

// ============================================================================
// Throttle for config routes — coalesce rapid MIDI CC updates to ~60Hz
// to avoid flooding the store/React with per-CC-message re-renders.
// ============================================================================

const _pendingConfigUpdates: Map<number, Record<string, unknown>> = new Map();
let _configFlushScheduled = false;

function flushConfigUpdates(): void {
  _configFlushScheduled = false;
  const instrumentStore = useInstrumentStore.getState();
  for (const [instrumentId, update] of _pendingConfigUpdates) {
    instrumentStore.updateInstrument(instrumentId, update);
  }
  _pendingConfigUpdates.clear();
}

function scheduleConfigUpdate(instrumentId: number, update: Record<string, unknown>): void {
  // Merge into any pending update for this instrument
  const existing = _pendingConfigUpdates.get(instrumentId);
  if (existing) {
    deepMerge(existing, update);
  } else {
    _pendingConfigUpdates.set(instrumentId, update);
  }

  if (!_configFlushScheduled) {
    _configFlushScheduled = true;
    requestAnimationFrame(flushConfigUpdates);
  }
}

/** Recursively merge src into dst (mutates dst).
 *  Clones frozen sub-objects before writing — buildNestedUpdate may contain
 *  frozen references from the Zustand store that can't be mutated in-place. */
function deepMerge(dst: Record<string, unknown>, src: Record<string, unknown>): void {
  for (const key of Object.keys(src)) {
    const srcVal = src[key];
    const dstVal = dst[key];
    if (
      typeof srcVal === 'object' && srcVal !== null && !Array.isArray(srcVal) &&
      typeof dstVal === 'object' && dstVal !== null && !Array.isArray(dstVal)
    ) {
      if (Object.isFrozen(dstVal)) {
        dst[key] = { ...(dstVal as Record<string, unknown>) };
      }
      deepMerge(dst[key] as Record<string, unknown>, srcVal as Record<string, unknown>);
    } else {
      dst[key] = srcVal;
    }
  }
}

// ============================================================================
// Main Router
// ============================================================================

/** Throttle timestamps for 'effect' CC updates (key = `instrumentId:effectId:param`) */
const _effectThrottleTimestamps = new Map<string, number>();

const withoutPrefix = (name: string): string => name.slice(name.indexOf('.') + 1);

/** Lanes no instrument owns, or that a control of their own turns: no instrument lane stands behind these knobs. */
const NOT_AN_INSTRUMENT_KNOB = /^(masterFx|global|dub|transport|mixer|dj|sid303)\./;

/** The lanes that move what this knob turns, each with the instrument it belongs to (none: a channel or master lane). */
function lanesOfKnob(param: string, instrumentId?: number): Array<{ lane: string; owner?: number }> {
  if (/^mixer\.(pan\.ch\d+|filterPosition|filterResonance)$/.test(param)) return [{ lane: param }];
  if (param === 'masterFx.masterVolume') return [{ lane: 'global.masterVolume' }];
  const slot = /^masterFx\.slot(\d+)\.wet$/.exec(param);
  if (slot) {
    const effect = useAudioStore.getState().masterEffects[Number(slot[1])];
    return effect ? [{ lane: `masterFx.${effect.id}.wet` }] : [];
  }
  if (parseMasterFxParam(param)) return [{ lane: param }];
  if (param !== 'mixer.volume' && NOT_AN_INSTRUMENT_KNOB.test(param)) return [];
  const store = useInstrumentStore.getState();
  const id = instrumentId ?? store.currentInstrumentId;
  const instrument = store.instruments.find((i) => i.id === id);
  if (!instrument) return [];
  const named = getNKSParametersForSynth(knobPageOf(instrument)).filter((p) => (
    p.id === param || withoutPrefix(p.id) === withoutPrefix(param) || getEngineParam(p) === param));
  // A tracker hex column writes the bare name; the override keeps that name beside the lane's own.
  return (named.length ? named.map((p) => p.id) : [param]).map((lane) => ({ lane, owner: instrument.id }));
}

/** Knobs a pointer holds now: these end their own override, a MIDI turn needs the timed one. */
let knobsInHand = 0;

/** A pointer took a knob: the song leaves its parameter alone until the returned function is called. */
export function takeKnobInHand(param: string): () => void {
  const manager = getManualOverrideManager();
  const lanes = lanesOfKnob(param);
  for (const { lane, owner } of lanes) manager.hold(lane, owner);
  knobsInHand++;
  return () => {
    // The last turn lands first: later it would start the override again and sound over the lane.
    flushConfigUpdates();
    flushSynthUpdates();
    knobsInHand--;
    for (const { lane, owner } of lanes) manager.release(lane, owner);
  };
}

const laneKeys = new Map<string, readonly string[]>();

/** The names the knobs of a synth know a lane by: the lane id, the bare name, and the engine name of the knob bank. */
export function knobNamesOfLane(synthType: SynthType, lane: string): readonly string[] {
  const cacheKey = `${synthType}|${lane}`;
  let names = laneKeys.get(cacheKey);
  if (!names) {
    const listed = getNKSParametersForSynth(synthType).find((p) => p.id === lane || withoutPrefix(p.id) === lane);
    const engine = listed && getEngineParam(listed);
    // The Pan knobs turn the mixer channel, which is not the pan inside an instrument.
    names = [...new Set([lane, withoutPrefix(lane), ...(engine && engine !== 'mixer.pan' ? [engine] : [])])];
    laneKeys.set(cacheKey, names);
  }
  return names;
}

const knobsByPath = new Map<string, string[]>();
for (const [name, route] of Object.entries(PARAMETER_ROUTES)) {
  if (route.type === 'config') knobsByPath.set(route.path, [...(knobsByPath.get(route.path) ?? []), name]);
}

/** The knobs that turn the same stored value as a lane, under any name and any scale: `synare.filterCutoff` for `synare.filter.cutoff`. */
export function knobsOnValueOfLane(lane: string, instrument: InstrumentConfig): readonly string[] {
  const route = routeOf(lane, instrument)?.route;
  return (route?.type === 'config' && knobsByPath.get(route.path)) || [];
}

/** Lane playback moved a parameter of the instrument on screen (`value`), or let go of it (null: back to the stored knob). */
export function showLaneOnKnobs(lane: string, instrument: InstrumentConfig, value: number | null): void {
  for (const name of knobNamesOfLane(knobPageOf(instrument), lane)) {
    const shown = value ?? knobValue(name, instrument);
    if (shown !== null) fireParamLiveSubscribers(name, shown);
  }
}

/** A knob in the performer's hand: its lane stands down while it moves, and an armed recording writes the move. */
function noteKnobMove(param: string, value: number, instrumentId?: number): void {
  for (const { lane, owner } of lanesOfKnob(param, instrumentId)) getManualOverrideManager().touch(lane, value, owner);
  // An Amiga Hybrid turn is recorded from the byte it stores (hybridMoves): the lane has the scale of the byte, not of the turn.
  if (NOT_AN_INSTRUMENT_KNOB.test(param) || param.startsWith(HYBRID_LANE)) return;
  const store = useInstrumentStore.getState();
  const id = instrumentId ?? store.currentInstrumentId;
  const instrument = store.instruments.find((i) => i.id === id);
  if (!instrument) return;
  if (param.startsWith(MACRO_PREFIX)) {
    getManualOverrideManager().setOverride(param, value, instrument.id);
    return;
  }
  const lane = getNKSParametersForSynth(knobPageOf(instrument))
    .find((p) => p.id === param || withoutPrefix(p.id) === param || withoutPrefix(p.id) === withoutPrefix(param));
  if (lane) getManualOverrideManager().setOverride(lane.id, value, instrument.id);
}

/** The named route of a knob. An FM operator knob has one per chip, and none where the instrument has no such setting. */
function namedRoute(id: string, instrument: InstrumentConfig | undefined): ParameterRoute | undefined {
  const fm = instrument && fmOperatorRoute(id, instrument);
  if (fm === undefined && instrument && id.startsWith('waveSabre.') && waveSabreVariantOf(instrument) === 'falcon') {
    const falcon = FALCON_KNOB_ROUTES.get(id);
    return falcon && { type: 'config', ...falcon };
  }
  const chip = fm === undefined && instrument && furnaceChipRoute(id, instrument);
  if (chip) return { type: 'config', ...chip };
  if (fm === undefined) return PARAMETER_ROUTES[id];
  return fm ? { type: 'config', ...fm } : undefined;
}

/**
 * The route of a knob on this instrument. A knob without a named route is stored where the synth's own panel stores the
 * control with the same key, in the panel's range; else under the engine name of the knob; else, for a volume no panel
 * shows, as the instrument volume. Undefined: the synth has no stored place for it, and only its set() can take the turn.
 */
function routeOf(param: string, instrument: InstrumentConfig | undefined): { name: string; route: ParameterRoute } | undefined {
  if (param.startsWith(HYBRID_LANE)) return undefined; // a byte of the patch, see routeAmigaHybridKnob
  // The WaveSabre page is the Slaughter's; on the other two synths only the knobs their own panel has are stored.
  const otherWaveSabre = param.startsWith('waveSabre.') && instrument && waveSabreVariantOf(instrument) !== 'slaughter';
  const named = namedRoute(param, instrument);
  if (named && (!otherWaveSabre || FALCON_KNOB_ROUTES.get(param)?.path === (named as ConfigRoute).path)) return { name: param, route: named };
  // KlysSynth.set() edits the stored instrument itself.
  if (!instrument || instrument.synthType === 'KlysSynth') return undefined;
  const knob = getNKSParametersForSynth(knobPageOf(instrument)).find((p) => p.id === param || getEngineParam(p) === param);
  if (!knob) return undefined;
  const control = panelControl(instrument, withoutPrefix(knob.id)) ?? panelControl(instrument, knob.id);
  if (control) return { name: param, route: { type: 'config', path: control.path, valueAt: control.valueAt, storeOnly: true } };
  if (otherWaveSabre) return undefined;
  const engineName = getEngineParam(knob);
  const name = engineName !== 'mixer.pan' && namedRoute(engineName, instrument) ? engineName : withoutPrefix(knob.id) === 'volume' ? 'mixer.volume' : null;
  return name ? { name, route: PARAMETER_ROUTES[name] } : undefined;
}

const readPath = (config: InstrumentConfig, path: string): unknown =>
  path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], config);

/** The panel knobs of an instrument whose lane is the knob's own: those no named parameter covers. */
export function ownKnobLanes(instrument: InstrumentConfig): KnobLane[] {
  if (isToneParameterSynth(instrument.synthType)) return toneKnobLanes(instrument.synthType);
  const named = new Set(getNKSParametersForSynth(knobPageOf(instrument)).map(({ id }) => {
    const route = namedRoute(id, instrument) ?? PARAMETER_ROUTES[withoutPrefix(id)];
    return route?.type === 'config' ? route.path : null;
  }));
  return knobLanes(instrument).filter(({ path }) => !named.has(path.join('.')));
}

/** The knobs of an instrument that MIDI Learn can give to a controller: those on its pages, and the other panel knobs with a lane. */
export function knobsToLearn(instrument: InstrumentConfig): Array<{ id: string; name: string }> {
  return [...getNKSParametersForSynth(knobPageOf(instrument)).filter((p) => p.isAutomatable !== false), ...ownKnobLanes(instrument)]
    .map(({ id, name }) => ({ id, name }));
}

const inKnobRange = ({ min, max }: KnobLane, stored: number): number => Math.max(0, Math.min(1, (stored - min) / (max - min)));

/** The 0-1 turn that stores `stored` through this route. */
const laneValueOf = ({ valueAt, transform = (v: number) => v }: ConfigRoute, stored: number): number =>
  normalizedFor(valueAt ? (v) => Number(valueAt(v, stored)) : transform, stored);

/** The config path a turn of this lane is stored under, e.g. `sidMon1.finetune`; null when no named place holds it. */
export function storedPathOfLane(param: string, config: InstrumentConfig): string | null {
  const own = knobLane(config, param);
  if (own) return own.path.join('.');
  const route = routeOf(param, config)?.route ?? PARAMETER_ROUTES[withoutPrefix(param)];
  return route?.type === 'config' ? route.path : null;
}

/** The 0-1 lane value of an instrument knob as it is stored now; null when the config holds no such knob. */
export function knobValue(param: string, config: InstrumentConfig): number | null {
  if (param.startsWith(MACRO_PREFIX)) {
    return modulatorsOf(config).sources.find((s): s is MacroSource => s.kind === 'macro' && macroParameter(s.id) === param)?.value ?? null;
  }
  if (param.startsWith(HYBRID_LANE)) {
    const def = config.amigaHybrid && hybridParam(config.amigaHybrid.kind, param.slice(HYBRID_LANE.length));
    return def && def.bit === undefined ? hybridLaneValue(config.amigaHybrid!.params[def.offset] ?? 0, hybridKnobLimits(def)) : null;
  }
  if (isToneParameterSynth(config.synthType)) return toneParameterValue(config, param);
  const own = knobLane(config, param);
  if (own) {
    const value = readAt(config, own.path);
    return typeof value === 'number' ? inKnobRange(own, value) : null;
  }
  const route = routeOf(param, config)?.route ?? PARAMETER_ROUTES[withoutPrefix(param)];
  if (route?.type !== 'config') return null;
  const stored = readPath(config, route.path);
  return typeof stored === 'number' ? laneValueOf(route, stored) : null;
}

/** The config with a knob of it turned to a 0-1 lane value, as an edit in the panel would store it; null when no config place holds the knob. */
export function withLaneValue(param: string, config: InstrumentConfig, turn: number): InstrumentConfig | null {
  const own = knobLane(config, param);
  if (own) return replacedAt(config, own.path, own.min + turn * (own.max - own.min)) as InstrumentConfig;
  const route = routeOf(param, config)?.route ?? PARAMETER_ROUTES[withoutPrefix(param)];
  if (route?.type !== 'config') return null;
  const value = route.valueAt ? route.valueAt(turn, readPath(config, route.path)) : (route.transform?.(turn) ?? turn);
  return replacedAt(config, route.path.split('.'), value) as InstrumentConfig;
}

/** What a 0-1 lane value stores through this knob's route, under the name the config has for it; null without such a route. */
export function engineSettingOfLane(param: string, config: InstrumentConfig, turn: number): { key: string; value: number } | null {
  const route = routeOf(param, config)?.route;
  if (route?.type !== 'config' || !route.path.includes('.')) return null; // the instrument volume is a level in dB, no synth setting
  const value = Number(route.valueAt ? route.valueAt(turn, readPath(config, route.path)) : (route.transform?.(turn) ?? turn));
  return Number.isFinite(value) ? { key: route.path.split('.').pop()!, value } : null;
}

function macroMoves(prev: InstrumentConfig, next: InstrumentConfig): Array<{ param: string; value: number }> {
  return modulatorsOf(next).sources.flatMap((s) => (
    s.kind === 'macro' && s.value !== knobValue(macroParameter(s.id), prev) ? [{ param: macroParameter(s.id), value: s.value }] : []));
}

/** The knobs of an Amiga Hybrid patch that an edit moved; a switch is a bit of a byte and has no lane. */
function hybridMoves(prev: InstrumentConfig['amigaHybrid'], next: InstrumentConfig['amigaHybrid']): Array<{ param: string; value: number }> {
  if (!prev || !next || prev.kind !== next.kind || prev.params === next.params) return [];
  return HYBRID_PARAMS[next.kind].flatMap((def) => (def.bit !== undefined || prev.params[def.offset] === next.params[def.offset] ? []
    : [{ param: HYBRID_LANE + def.key, value: hybridLaneValue(next.params[def.offset] ?? 0, hybridKnobLimits(def)) }]));
}

/** The lanes an edit of an instrument moved, with their 0-1 values: the way back from a stored config to its lanes. */
export function knobLaneMoves(prev: InstrumentConfig, next: InstrumentConfig): Array<{ param: string; value: number }> {
  const moves = [...(prev.modulators === next.modulators ? [] : macroMoves(prev, next)), ...hybridMoves(prev.amigaHybrid, next.amigaHybrid)];
  if (next.synthType === 'AmigaHybridSynth') return moves;
  if (isToneParameterSynth(next.synthType)) return [...moves, ...toneParameterMoves(prev, next)];
  for (const { id } of getNKSParametersForSynth(knobPageOf(next))) {
    const route = namedRoute(id, next) ?? PARAMETER_ROUTES[withoutPrefix(id)];
    if (route?.type !== 'config') continue;
    const after = readPath(next, route.path);
    if (typeof after !== 'number' || after === readPath(prev, route.path)) continue;
    moves.push({ param: id, value: laneValueOf(route, after) });
  }
  for (const lane of ownKnobLanes(next)) {
    const after = readAt(next, lane.path);
    if (typeof after === 'number' && after !== readAt(prev, lane.path)) moves.push({ param: lane.id, value: inKnobRange(lane, after) });
  }
  return moves;
}

/**
 * Route a parameter change to the correct synth engine.
 *
 * @param param - MappableParameter string or NKS2 engineParam key
 * @param normalizedValue - 0-1 normalized value
 * @param instrumentId - Optional instrument ID (uses current if omitted)
 */
export function routeParameterToEngine(
  param: MappableParameter | string,
  normalizedValue: number,
  instrumentId?: number,
  source: 'live' | 'lane' = 'live',
): void {
  // Push to live subscribers first so DOM knobs can update on every CC
  // without waiting for React re-render. Harmless if no subscriber.
  fireParamLiveSubscribers(param, normalizedValue);
  if (source === 'live') noteKnobMove(param, normalizedValue, instrumentId);

  // Transport — the controller's own transport row.
  //
  // It was pointing at DJ deck actions (`play_a`, `cue_b`, `sync_a`), which
  // is why pressing PLAY on the desk did something to a deck instead of
  // starting the song: "wire the transport buttons correctly to devilbox as
  // well, they are mapped to effects now" (2026-09-24).
  //
  // Routed through the SAME commands the toolbar and the keyboard use, rather
  // than reaching into the transport store here. Play Song and Play Pattern
  // are two different transports and the difference has cost a session
  // before; one implementation keeps them from drifting apart again.
  if (param.startsWith('transport.')) {
    routeTransportParameter(param, normalizedValue);
    return;
  }

  // Macros belong to the instrument; what they move follows from there.
  if (param.startsWith(MACRO_PREFIX)) {
    const id = instrumentId ?? useInstrumentStore.getState().currentInstrumentId;
    if (id !== null) turnMacroParameter(id, param, normalizedValue);
    return;
  }

  // Master FX parameters are routed separately (not per-instrument)
  if (param.startsWith('masterFx.')) {
    routeMasterFXParameter(param, normalizedValue);
    return;
  }

  // Dub Studio parameters — triggers/holds for moves, plus continuous bus
  // settings. Handled before the PARAMETER_ROUTES lookup so `dub.*` never
  // falls into the synth-fallback path. `source` propagates so automation-
  // curve-triggered dub moves are tagged 'lane' (DubRecorder ignores).
  if (param.startsWith('dub.')) {
    routeDubParameter(param, normalizedValue, source);
    return;
  }

  // SID 303 knobs live in GoatTracker instrument data, not an InstrumentConfig: the same
  // setter the panel calls, on the GT instrument the panel shows.
  if (param.startsWith('sid303.')) {
    routeSid303Parameter(param.slice(7), normalizedValue);
    return;
  }

  if (param.startsWith('upRoughTing.')) {
    routeUpRoughTingKnob(param.slice(12), normalizedValue, instrumentId);
    return;
  }

  if (param.startsWith('dfdAcid.')) {
    routeDfdAcidKnob(param.slice(8), normalizedValue, instrumentId);
    return;
  }

  if (param.startsWith('atek303.')) {
    routeAtek303Knob(param.slice(8), normalizedValue, instrumentId);
    return;
  }

  if (param.startsWith('vibeHost.')) {
    routeVibeHostKnob(param.slice(9), normalizedValue, instrumentId);
    return;
  }
  if (param.startsWith('lace.')) {
    routeLaceKnob(param.slice(5), normalizedValue, instrumentId);
    return;
  }

  if (param.startsWith('elements.')) {

    routeElementsKnob(param.slice(9), normalizedValue, instrumentId);

    return;

  }


  if (param.startsWith('rings.')) {

    routeRingsKnob(param.slice(6), normalizedValue, instrumentId);

    return;

  }


  if (param.startsWith('braids.')) {
    routeBraidsKnob(param.slice(7), normalizedValue, instrumentId);
    return;
  }

  if (param.startsWith('plaits.')) {
    routePlaitsKnob(param.slice(7), normalizedValue, instrumentId);
    return;
  }

  if (param.startsWith('amigaHybrid.')) {
    routeAmigaHybridKnob(param.slice(12), normalizedValue, instrumentId);
    return;
  }

  if (param.startsWith('miniTone303.')) {
    routeMiniTone303Knob(param.slice(12), normalizedValue, instrumentId);
    return;
  }

  // DUB-1, Chordism and Monk knobs: `fm1dub.<index>` / `chordism.<key>` / `monk.<key>` into the engine's param table.
  if (param.startsWith('fm1dub.') || param.startsWith('dubplate.') || param.startsWith('kwasub.') || param.startsWith('loafbreaker.') || param.startsWith('fm1amb.') || param.startsWith('chordism.') || param.startsWith('monk.')) {
    routeParamTableKnob(param, normalizedValue, instrumentId);
    return;
  }

  if (SynthRegistry.packages().some((p) => param.startsWith(`${p.configKey}.`)) || param.startsWith(`${LEMUS_CONFIG_KEY}.`)) {
    routePackageKnob(param, normalizedValue, instrumentId);
    return;
  }

  // Tone.js synths: Tone's set() ignores a name and a value, so the knob edits the config and the store's live path plays it.
  {
    const store = useInstrumentStore.getState();
    const id = instrumentId ?? store.currentInstrumentId;
    const target = store.instruments.find((i) => i.id === id);
    if (target && isToneParameterSynth(target.synthType)) {
      const edit = toneParameterEdit({ ...target, ..._pendingConfigUpdates.get(target.id) } as InstrumentConfig, param, normalizedValue);
      if (edit) {
        scheduleConfigUpdate(target.id, edit as Record<string, unknown>);
        return;
      }
    }
  }

  const instrumentStore = useInstrumentStore.getState();
  const targetId = instrumentId ?? instrumentStore.currentInstrumentId;
  const instrument = instrumentStore.instruments.find(i => i.id === targetId);
  const routed = routeOf(param, instrument);
  if (!routed) {
    // No stored place for this knob: only the running synth can take it.
    // Strips namespace prefix (e.g. 'hively.filterSpeed' → 'filterSpeed')
    if (targetId !== undefined && targetId !== null) {
      const shortParam = param.includes('.') ? param.split('.').pop()! : param;
      sendDirectToSynth(targetId, shortParam, normalizedValue);
    }
    return;
  }
  const { route, name: routeName } = routed;

  // The channel under the cursor: the instrument's own pan is not read while a song plays.
  if (param === 'mixer.pan') {
    const timed = source === 'live' && knobsInHand === 0; // read now: the write below may land after the release
    void Promise.all([import('../../stores/useMixerStore'), import('../../stores/useCursorStore')]).then(([{ useMixerStore }, { useCursorStore }]) => {
      const channel = useCursorStore.getState().cursor.channelIndex;
      if (timed) getManualOverrideManager().touch(`mixer.pan.ch${channel}`, normalizedValue);
      useMixerStore.getState().setChannelPan(channel, normalizedValue * 2 - 1);
    });
    return;
  }

  // Channel filter routes don't need an instrument lookup
  if (route.type === 'channelFilter') {
    const filterValue = route.transform ? route.transform(normalizedValue) : normalizedValue;
    const filterManager = getChannelFilterManager();
    // Apply to ALL active channels (global sweep from MIDI knob)
    filterManager.setAll(route.filterParam, filterValue);
    return;
  }

  if (!instrument) {
    // Normal during startup — MIDI CC arrives before instruments are loaded
    return;
  }

  const value = route.transform ? route.transform(normalizedValue) : normalizedValue;

  // Debug: Log parameter routing
  if ((globalThis as Record<string, unknown>).MIDI_DEBUG) {
    console.log(`[parameterRouter] ${param} = ${normalizedValue} → ${value} (instrument ${instrument.id})`);
  }

  switch (route.type) {
    case 'config': {
      // Send to synth engine for immediate audio response.
      // Strip namespace prefix from the route key for synth.set().
      // Route keys like 'cutoff', 'accent' → no change (TB303 set() expects these).
      // Namespaced keys like 'mixer.volume' → 'volume', 'synare.tune' → 'tune'.
      // NOTE: Do NOT use route.path here — path is the store's nested config path
      // (e.g. 'tb303.accent.amount') which differs from the synth param name ('accent').
      const synthParam = withoutPrefix(routeName);
      // Synths expect 0-1 normalized values — they do their own internal
      // conversion (Hz, dB, etc.). Don't send the route transform output.
      // Exception: a `parameters.<key>` route is a panel key, and set() takes that key in panel units.
      // A sample instrument's level is in dB and trims the note's own: setInstrumentVolume writes it.
      const sampleInstrument = instrument.synthType === 'Sampler' || instrument.synthType === 'Player';
      // An instrument of a .fur file is uploaded as the bytes of the file, so there the store does not reach the chip.
      const playsFileBytes = route.path.startsWith('furnace.') && !!instrument.furnace?.rawBinaryData;
      if ((route.storeOnly && !playsFileBytes) || (routeName === 'mixer.volume' && sampleInstrument)) {
        // The store update below reaches the synth.
      } else if (route.path.startsWith('parameters.')) {
        sendDirectToSynth(instrument.id, route.path.slice('parameters.'.length), value);
      } else {
        sendDirectToSynth(instrument.id, synthParam, route.setsUnits && route.valueAt ? Number(route.valueAt(normalizedValue, undefined)) : normalizedValue);
      }
      // Also update the store (throttled) for UI persistence — store uses
      // the TRANSFORMED value (dB, Hz, etc.) for Tone.js compatibility.
      // Build on the edits still waiting for the next frame, or a second knob in the same frame drops the first.
      const pending = _pendingConfigUpdates.get(instrument.id);
      const block = route.path.split('.')[0];
      const base = { ...(EMPTY_BLOCK_START[block] && { [block]: EMPTY_BLOCK_START[block] }), ...instrument, ...pending };
      // An imported sample's envelope is a note about the file and never sounded: its first edit starts at no fades.
      if (sampleInstrument && route.path.startsWith('envelope.') && !instrument.metadata?.keyEnvelope && !pending?.envelope) {
        base.envelope = { decay: 0, sustain: 100, ...instrument.envelope, attack: 0, release: 0 };
      }
      const stored = route.valueAt?.(normalizedValue, readPath(base as InstrumentConfig, route.path)) ?? value;
      let update = buildNestedUpdate(route.path, stored, base as unknown as Record<string, unknown>);
      if (block === 'fc') { // as the panel does (FCControls): the song plays on a replayer the store does not reach
        const field = route.path.slice('fc.'.length) as keyof FCConfig;
        const fc = { ...(base as InstrumentConfig).fc!, ...fcFieldUpdate(field, Number(stored)) };
        update = { fc };
        markInstrumentEdited();
        writeFCReplayerParam(instrument.uadeChipRam, fc, field, Number(stored));
      }
      scheduleConfigUpdate(instrument.id, update as Record<string, unknown>);
      let merged = { ...base, ...update } as unknown as Record<string, unknown>; // each one on top of the last, or it puts the old values back
      for (const [key, with_] of Object.entries(route.alongside?.(Number(readPath(base as InstrumentConfig, route.path) ?? 0), Number(stored)) ?? {})) {
        sendDirectToSynth(instrument.id, key, with_);
        const more = buildNestedUpdate(`parameters.${key}`, with_, merged) as Record<string, unknown>;
        merged = { ...merged, ...more };
        scheduleConfigUpdate(instrument.id, more);
      }
      break;
    }

    case 'effect': {
      const fx = instrument.effects.find((e) => e.type === route.effectType);
      if (fx) {
        // Throttle to ~30Hz: a physical CC knob can fire 100+ updates/sec, each
        // triggering a full Zustand write + potential rebuildMasterEffects. Coalesce
        // within a 33ms window keyed by instrumentId + effectId + param.
        const throttleKey = `${instrument.id}:${fx.id}:${route.param}`;
        const now = performance.now();
        if (now - (_effectThrottleTimestamps.get(throttleKey) ?? 0) < 33) break;
        _effectThrottleTimestamps.set(throttleKey, now);
        instrumentStore.updateEffect(instrument.id, fx.id, {
          parameters: { ...fx.parameters, [route.param]: value },
        });
      }
      break;
    }
  }
}

/**
 * Route a parameter change from a MIDI CC value (0-127).
 * Convenience wrapper that normalizes CC to 0-1 before routing.
 */
export function routeCCToEngine(
  param: MappableParameter | string,
  ccValue: number,
  instrumentId?: number,
): void {
  routeParameterToEngine(param, ccValue / 127, instrumentId);
}

/**
 * Check if a parameter has a known route.
 */
export function hasRoute(param: string): boolean {
  return param in PARAMETER_ROUTES;
}

/**
 * Get all registered parameter route keys.
 */
export function getRouteKeys(): string[] {
  return Object.keys(PARAMETER_ROUTES);
}

// ============================================================================
// Master FX Parameter Router
// Routes master effect parameters to the ToneEngine master effects chain.
// ============================================================================

function resolveMasterFxParam(param: string) {
  const parsed = parseMasterFxParam(param);
  if (!parsed) return null;
  const effect = useAudioStore.getState().masterEffects.find((e) => e.id === parsed.effectId);
  const def = effect && findMasterFxParamDef(effect.type, parsed.key);
  return effect && def ? { effect, key: parsed.key, def } : null;
}

function writeMasterFxToStore(effect: EffectConfig, key: string, value: number): void {
  const store = useAudioStore.getState();
  if (key === 'wet') store.updateMasterEffect(effect.id, { wet: value });
  else store.updateMasterEffect(effect.id, { parameters: { [key]: value } });
}

/** Last value lane playback left on each master effect node, written to the store on stop. */
const laneMasterFxValues = new Map<string, number>();

/**
 * Lane playback for `masterFx.<effectId>.<key>`: ramp the effect node from
 * lane value `n0` at `t0` to `n1` at `t0 + dur` (one row), with no store write
 * per value. Falls back to the store when the effect is not in the master
 * chain. Other parameters route as usual with `n0`.
 */
export function rampMasterFxParameter(param: string, n0: number, n1: number, t0: number, dur: number): void {
  const target = resolveMasterFxParam(param);
  if (!target) {
    if (!parseMasterFxParam(param)) routeParameterToEngine(param, n0, undefined, 'lane');
    return;
  }
  fireParamLiveSubscribers(param, n0);
  if (!target.effect.enabled) return;
  const v0 = denormalizeMasterFx(target.def, n0);
  const v1 = denormalizeMasterFx(target.def, n1);
  const applied = getToneEngine().rampMasterEffectParam(
    target.effect.id, target.key, v0, v1, t0, dur, target.def.scale === 'log',
  );
  if (applied === null) writeMasterFxToStore(target.effect, target.key, v0);
  else laneMasterFxValues.set(param, applied);
}

/** Write the values lane playback left on the nodes into the store (stop / seek), so editors match. */
export function flushMasterFxLaneValues(): void {
  masterFxLaneFlush.active = true;
  try {
    for (const [param, value] of laneMasterFxValues) {
      const target = resolveMasterFxParam(param);
      if (target) writeMasterFxToStore(target.effect, target.key, value);
    }
  } finally {
    masterFxLaneFlush.active = false;
    laneMasterFxValues.clear();
  }
}

function routeMasterFXParameter(param: string, normalizedValue: number): void {
  try {
    const audioStore = useAudioStore.getState();
    const engine = getToneEngine();

    // Parse param: 'masterFx.slot0.wet', 'masterFx.slot0.param0', 'masterFx.masterVolume', etc.
    if (param === 'masterFx.masterVolume') {
      // Master channel volume: 0-1 → -60..0 dB.
      //
      // Through the STORE, never `engine.masterChannel` directly. Writing the
      // engine behind the store's back left the two disagreeing with no way
      // back: a Maschine announcing its knob positions at connect (every knob
      // reports 64, its centre) put the master channel at -29.76 dB while the
      // store — and so the fader on screen — still read 0 dB, and the user
      // heard a mix 30 dB down with every control looking correct
      // (2026-09-22). The store's setter also respects DJ mode, where the
      // master channel is deliberately muted and a direct write un-mutes it.
      const dB = -60 + normalizedValue * 60;
      audioStore.setMasterVolume(dB);
      return;
    }

    if (param === 'masterFx.limiterCeiling') {
      // Limiter ceiling: 0-1 → -20..0 dB
      const dB = -20 + normalizedValue * 20;
      engine.masterChannel.volume.rampTo(Math.min(0, dB), 0.02);
      return;
    }

    // 'masterFx.<effectId>.<key>': one parameter of one effect, by id.
    const byId = resolveMasterFxParam(param);
    if (byId) {
      writeMasterFxToStore(byId.effect, byId.key, denormalizeMasterFx(byId.def, normalizedValue));
      return;
    }

    // Parse slot index and param type: 'masterFx.slot0.wet' → slot=0, subParam='wet'
    const match = param.match(/^masterFx\.slot(\d+)\.(\w+)$/);
    if (!match) return;

    const slotIndex = parseInt(match[1]);
    const subParam = match[2];
    const effects = audioStore.masterEffects;

    if (slotIndex >= effects.length) return;

    const effect = effects[slotIndex];
    if (!effect) return;

    if (subParam === 'wet') {
      // Wet: 0-1 → 0-100 (EffectConfig uses 0-100 for wet)
      const wetValue = Math.round(normalizedValue * 100);
      audioStore.updateMasterEffect(effect.id, { wet: wetValue });
    } else if (subParam === 'param0') {
      // Generic first parameter: find the first numeric parameter key
      const paramKeys = Object.keys(effect.parameters).filter(
        k => typeof effect.parameters[k] === 'number'
      );
      if (paramKeys.length > 0) {
        const firstParam = paramKeys[0];
        const currentVal = effect.parameters[firstParam] as number;
        // Scale to reasonable range — assume 0-1 if current value is ≤ 1, else 0-100
        const maxVal = (typeof currentVal === 'number' && currentVal > 1) ? 100 : 1;
        audioStore.updateMasterEffect(effect.id, {
          parameters: { ...effect.parameters, [firstParam]: normalizedValue * maxVal },
        });
      }
    }
  } catch {
    // Audio store not available
  }
}

// ============================================================================
// DJ Parameter Router
// Routes DJ-specific parameters to the DJEngine subsystem.
// Called from useMIDIStore when isDJContext() is true.
// ============================================================================

type DJRouteHandler = (value: number) => void;

let _djRouteCache: Record<string, DJRouteHandler> | null = null;

function getDJRoutes(): Record<string, DJRouteHandler> {
  if (_djRouteCache) return _djRouteCache;

  _djRouteCache = {
    // Crossfader: 0-1 maps directly
    'dj.crossfader': (v) => getDJEngine().setCrossfader(v),

    // Deck volumes: 0-1 maps directly (unity gain at max)
    'dj.deckA.volume': (v) => getDJEngine().deckA.setVolume(v),
    'dj.deckB.volume': (v) => getDJEngine().deckB.setVolume(v),

    // Master volume: 0-1 maps directly (unity gain at max)
    'dj.masterVolume': (v) => getDJEngine().mixer.setMasterVolume(v),

    // EQ: 0-1 maps to -12dB to +12dB range
    'dj.deckA.eqHi': (v) => getDJEngine().deckA.setEQ('high', -12 + v * 24),
    'dj.deckA.eqMid': (v) => getDJEngine().deckA.setEQ('mid', -12 + v * 24),
    'dj.deckA.eqLow': (v) => getDJEngine().deckA.setEQ('low', -12 + v * 24),
    'dj.deckB.eqHi': (v) => getDJEngine().deckB.setEQ('high', -12 + v * 24),
    'dj.deckB.eqMid': (v) => getDJEngine().deckB.setEQ('mid', -12 + v * 24),
    'dj.deckB.eqLow': (v) => getDJEngine().deckB.setEQ('low', -12 + v * 24),

    // Filter: 0-1 maps to -1..+1 (center = off, left = HPF, right = LPF)
    'dj.deckA.filter': (v) => getDJEngine().deckA.setFilterPosition(-1 + v * 2),
    'dj.deckB.filter': (v) => getDJEngine().deckB.setFilterPosition(-1 + v * 2),

    // Filter resonance: 0-1 maps to Q 0.5-15
    'dj.deckA.filterQ': (v) => getDJEngine().deckA.setFilterResonance(0.5 + v * 14.5),
    'dj.deckB.filterQ': (v) => getDJEngine().deckB.setFilterResonance(0.5 + v * 14.5),

    // Pitch: 0-1 maps to -6..+6 semitones
    // Through the one pitch action: engine immediately, store on the next frame.
    'dj.deckA.pitch': (v) => DJActions.setDeckPitch('A', -6 + v * 12),
    'dj.deckB.pitch': (v) => DJActions.setDeckPitch('B', -6 + v * 12),

    // Scratch velocity: 0-1 maps to -4..+4 (center = stopped)
    'dj.deckA.scratchVelocity': (v) => getDJEngine().deckA.setScratchVelocity(-4 + v * 8),
    'dj.deckB.scratchVelocity': (v) => getDJEngine().deckB.setScratchVelocity(-4 + v * 8),
  };

  return _djRouteCache;
}

/**
 * Route a DJ parameter change to the DJ engine.
 *
 * Uses relative-delta tracking: each CC is treated as a DELTA from the
 * previous MIDI value and added to the current software position. No jump
 * on first touch, 1:1 responsiveness, full 0-1 range reachable. First CC
 * after a preset change / reset establishes baseline without moving SW.
 *
 * @param param - DJ parameter path (e.g., 'dj.crossfader')
 * @param normalizedValue - 0-1 normalized value from MIDI CC
 */
export function routeDJParameter(param: string, normalizedValue: number): void {
  // A controller preset's mappings are not all DJ parameters. The X-Touch's
  // whole map targets `dub.*`, and this function looked every one of them up
  // in a table that holds only `dj.*` routes, found nothing, and dropped them
  // silently — so the entire surface did nothing except the channel faders,
  // which `handleCC` special-cases before it ever reaches here.
  //
  // "almost nothing is mapped correctly... more or less only the channels
  // sliders are correct" (2026-09-23). The mapping was right the whole time;
  // the destination did not exist.
  if (param.startsWith('dub.')) {
    routeDubParameter(param, normalizedValue, 'live');
    fireParamLiveSubscribers(param, normalizedValue);
    return;
  }

  const tracked = djRelativeTrack(param, normalizedValue);

  const routes = getDJRoutes();
  const handler = routes[param];
  if (handler) {
    try {
      handler(tracked);
    } catch {
      // DJ engine not initialized — ignore silently
    }
  }
  // Fire imperative subscribers (DOM-ref knob updates) synchronously on
  // every CC. setAttribute on SVG x/y/d is cheap (no layout) and the
  // browser coalesces paints to the next vsync, so this minimizes the
  // delay between CC arrival and pixels on screen.
  fireParamLiveSubscribers(param, tracked);
  // UI store sync is still batched to 60fps via rAF — immer+broadcast is
  // expensive, and DOM knobs handled imperatively above don't need it.
  scheduleDJStoreSync(param, tracked);
}

// ── rAF-batched store sync (60fps UI) ──────────────────────────────────────
const _pendingDJStoreUpdates = new Map<string, number>();
let _djStoreSyncScheduled = false;

function flushDJStoreSync(): void {
  _djStoreSyncScheduled = false;
  if (_pendingDJStoreUpdates.size > 0) {
    // Single consolidated setState — one immer run, one subscriber broadcast,
    // one React render pass regardless of how many DJ params updated this frame.
    useDJStore.setState((state) => {
      for (const [param, value] of _pendingDJStoreUpdates) {
        applyDJMutation(state as unknown as DJMutableState, param, value);
      }
    });
    _pendingDJStoreUpdates.clear();
  }
  // Drop live values so the next frame's first CC re-seeds from the store
  // (lets DOM-knob changes between MIDI bursts be respected).
  _djLiveValues.clear();
}

// ── Direct state mutation (inside a single setState for minimal overhead) ──
interface DJMutableState {
  crossfaderPosition: number;
  masterVolume: number;
  decks: Record<'A' | 'B' | 'C', {
    volume: number;
    eqLow: number;
    eqMid: number;
    eqHigh: number;
    eqPreset: string | null;
    filterPosition: number;
    filterResonance: number;
    scratchVelocity: number;
  }>;
}

function applyDJMutation(state: DJMutableState, param: string, value: number): void {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  switch (param) {
    case 'dj.crossfader':
      state.crossfaderPosition = clamp(value, 0, 1);
      break;
    case 'dj.masterVolume':
      state.masterVolume = clamp(value * 1.5, 0, 1.5);
      break;
    case 'dj.deckA.volume':
      state.decks.A.volume = clamp(value * 1.5, 0, 1.5);
      break;
    case 'dj.deckB.volume':
      state.decks.B.volume = clamp(value * 1.5, 0, 1.5);
      break;
    case 'dj.deckA.eqHi':
      state.decks.A.eqHigh = clamp(-12 + value * 24, -12, 12);
      state.decks.A.eqPreset = null;
      break;
    case 'dj.deckA.eqMid':
      state.decks.A.eqMid = clamp(-12 + value * 24, -12, 12);
      state.decks.A.eqPreset = null;
      break;
    case 'dj.deckA.eqLow':
      state.decks.A.eqLow = clamp(-12 + value * 24, -12, 12);
      state.decks.A.eqPreset = null;
      break;
    case 'dj.deckB.eqHi':
      state.decks.B.eqHigh = clamp(-12 + value * 24, -12, 12);
      state.decks.B.eqPreset = null;
      break;
    case 'dj.deckB.eqMid':
      state.decks.B.eqMid = clamp(-12 + value * 24, -12, 12);
      state.decks.B.eqPreset = null;
      break;
    case 'dj.deckB.eqLow':
      state.decks.B.eqLow = clamp(-12 + value * 24, -12, 12);
      state.decks.B.eqPreset = null;
      break;
    case 'dj.deckA.filter':
      state.decks.A.filterPosition = clamp(-1 + value * 2, -1, 1);
      break;
    case 'dj.deckB.filter':
      state.decks.B.filterPosition = clamp(-1 + value * 2, -1, 1);
      break;
    case 'dj.deckA.filterQ':
      state.decks.A.filterResonance = clamp(0.5 + value * 14.5, 0.5, 15);
      break;
    case 'dj.deckB.filterQ':
      state.decks.B.filterResonance = clamp(0.5 + value * 14.5, 0.5, 15);
      break;
    case 'dj.deckA.scratchVelocity':
      state.decks.A.scratchVelocity = clamp(-4 + value * 8, -8, 8);
      break;
    case 'dj.deckB.scratchVelocity':
      state.decks.B.scratchVelocity = clamp(-4 + value * 8, -8, 8);
      break;
  }
}

/** The value `param`'s route writes for a normalized 0-1 input; undefined when the route has no transform. */
export function routedParamValue(param: string, normalized: number): number | undefined {
  return PARAMETER_ROUTES[param]?.transform?.(normalized);
}

// ── Imperative live-value subscribers (bypass React render entirely) ──────
// Knob components can subscribe via subscribeToParamLiveValue to push updates
// directly to the DOM (line x/y, arc d attribute) on each CC, skipping the
// React store → selector → render cycle. Works for any param — DJ, TB303,
// Siren, Furnace, effect chains — as long as its router calls
// fireParamLiveSubscribers() after resolving the normalized value.
type LiveValueCallback = (normalized: number) => void;
const _paramLiveSubscribers = new Map<string, Set<LiveValueCallback>>();

/** Subscribe to live pre-store values of ANY param (MIDI-routed). Fires
 *  synchronously on each CC with a normalized 0-1 value. Returns an
 *  unsubscribe fn. */
export function subscribeToParamLiveValue(param: string, cb: LiveValueCallback): () => void {
  let set = _paramLiveSubscribers.get(param);
  if (!set) {
    set = new Set();
    _paramLiveSubscribers.set(param, set);
  }
  set.add(cb);
  return () => {
    set!.delete(cb);
    if (set!.size === 0) _paramLiveSubscribers.delete(param);
  };
}

/** Backward-compatible alias — DJ callers use the generic subscriber. */
export const subscribeToDJLiveValue = subscribeToParamLiveValue;

/** Fire all live-value subscribers for a param with a normalized 0-1 value.
 *  Called by both routeDJParameter and routeParameterToEngine so any knob
 *  in the app can bypass React. Also used by DubBus to animate channel
 *  send faders during tap open/close. */
export function fireParamLiveSubscribers(param: string, normalized: number): void {
  const subs = _paramLiveSubscribers.get(param);
  if (subs && subs.size > 0) {
    for (const cb of subs) cb(normalized);
  }
}

function scheduleDJStoreSync(param: string, normalized: number): void {
  _pendingDJStoreUpdates.set(param, normalized); // last value wins per param
  if (!_djStoreSyncScheduled) {
    _djStoreSyncScheduled = true;
    requestAnimationFrame(flushDJStoreSync);
  }
}

// ── Relative-delta tracking state ──────────────────────────────────────────
// Keyed by DJ param path. Stores the last MIDI value we saw; the next CC's
// delta (midiValue - lastMidi) is added to the current SW value. First CC
// for a param sets the baseline but doesn't move SW (no jump on first touch).
// _djLiveValues holds the running SW value so multiple CCs within a single
// rAF frame accumulate correctly (readDJParamNormalized would otherwise be
// stale until the rAF flush writes to the store).
const _djLastMidi = new Map<string, number>();
const _djLiveValues = new Map<string, number>();

/** Returns the current software (store) value for a DJ param in 0-1 space. */
function readDJParamNormalized(param: string): number | null {
  const store = useDJStore.getState();
  switch (param) {
    case 'dj.crossfader':      return store.crossfaderPosition;
    case 'dj.deckA.volume':    return Math.max(0, Math.min(1, store.decks.A.volume));
    case 'dj.deckB.volume':    return Math.max(0, Math.min(1, store.decks.B.volume));
    case 'dj.masterVolume':    return Math.max(0, Math.min(1, store.masterVolume));
    case 'dj.deckA.eqHi':      return (store.decks.A.eqHigh + 12) / 24;
    case 'dj.deckA.eqMid':     return (store.decks.A.eqMid   + 12) / 24;
    case 'dj.deckA.eqLow':     return (store.decks.A.eqLow   + 12) / 24;
    case 'dj.deckB.eqHi':      return (store.decks.B.eqHigh + 12) / 24;
    case 'dj.deckB.eqMid':     return (store.decks.B.eqMid   + 12) / 24;
    case 'dj.deckB.eqLow':     return (store.decks.B.eqLow   + 12) / 24;
    case 'dj.deckA.filter':    return (store.decks.A.filterPosition + 1) / 2;
    case 'dj.deckB.filter':    return (store.decks.B.filterPosition + 1) / 2;
    case 'dj.deckA.filterQ':   return (store.decks.A.filterResonance - 0.5) / 14.5;
    case 'dj.deckB.filterQ':   return (store.decks.B.filterResonance - 0.5) / 14.5;
    case 'dj.deckA.pitch':     return (store.decks.A.pitchOffset + 6) / 12;
    case 'dj.deckB.pitch':     return (store.decks.B.pitchOffset + 6) / 12;
    default:                   return null; // no SW reference — pass through unchanged
  }
}

function djRelativeTrack(param: string, midiValue: number): number {
  // Use live value if available (accumulated within current rAF frame),
  // otherwise seed from the store (start of a new frame / first ever touch).
  let sw = _djLiveValues.get(param);
  if (sw === undefined) {
    const stored = readDJParamNormalized(param);
    if (stored === null) return midiValue; // no SW reference — pass through
    sw = stored;
  }

  const lastMidi = _djLastMidi.get(param);
  _djLastMidi.set(param, midiValue);
  const debug = (globalThis as Record<string, unknown>).DJ_PICKUP_DEBUG;

  // First CC for this param — establish baseline without moving SW
  if (lastMidi === undefined) {
    _djLiveValues.set(param, sw);
    if (debug) console.log(`[DJRelative] ${param} BASELINE midi=${midiValue.toFixed(3)} sw=${sw.toFixed(3)}`);
    return sw;
  }

  const delta = midiValue - lastMidi;

  // Adaptive scaling: each CC moves SW proportionally so the two converge
  // at the matching extreme. speed = (SW range left toward target) / (physical
  // range left toward target). Produces 1:1 when SW and physical are in sync,
  // accelerates when SW is behind, decelerates when SW is ahead, and hits
  // 0 / 1 exactly when the physical knob reaches its stop. No discontinuous
  // snaps — reversing direction re-computes the ratio cleanly.
  let next: number;
  if (delta === 0) {
    next = sw;
  } else if (delta > 0) {
    const remainingPhysical = 1 - lastMidi;
    if (remainingPhysical <= 0) {
      next = 1;
    } else {
      const remainingSW = 1 - sw;
      next = sw + delta * (remainingSW / remainingPhysical);
    }
  } else {
    // delta < 0
    if (lastMidi <= 0) {
      next = 0;
    } else {
      next = sw + delta * (sw / lastMidi); // delta is negative → SW decreases
    }
  }
  next = Math.max(0, Math.min(1, next));
  _djLiveValues.set(param, next);

  if (debug) {
    console.log(
      `[DJAdaptive] ${param} midi=${midiValue.toFixed(3)} last=${lastMidi.toFixed(3)} ` +
      `Δ=${delta >= 0 ? '+' : ''}${delta.toFixed(3)} sw=${sw.toFixed(3)} → ${next.toFixed(3)}`,
    );
  }
  return next;
}

/** Reset relative-track baselines — call when the DJ controller preset changes. */
export function resetDJSoftTakeover(): void {
  _djLastMidi.clear();
  _djLiveValues.clear();
}

/**
 * Update the DJ Zustand store so React knobs reflect MIDI changes.
 * Shared by both useMIDIStore (generic controllers) and DJControllerMapper (DJ presets).
 */
export function syncDJParamToStore(param: string, normalized: number): void {
  switch (param) {
    case 'dj.crossfader':
      DJActions.setCrossfader(normalized);
      break;
    case 'dj.deckA.volume':
      DJActions.setDeckVolume('A', normalized * 1.5);
      break;
    case 'dj.deckB.volume':
      DJActions.setDeckVolume('B', normalized * 1.5);
      break;
    case 'dj.masterVolume':
      DJActions.setMasterVolume(normalized * 1.5);
      break;
    case 'dj.deckA.pitch':
      DJActions.setDeckPitch('A', -6 + normalized * 12);
      break;
    case 'dj.deckB.pitch':
      DJActions.setDeckPitch('B', -6 + normalized * 12);
      break;
    case 'dj.deckA.eqHi':
      DJActions.setDeckEQ('A', 'high', -12 + normalized * 24);
      break;
    case 'dj.deckA.eqMid':
      DJActions.setDeckEQ('A', 'mid', -12 + normalized * 24);
      break;
    case 'dj.deckA.eqLow':
      DJActions.setDeckEQ('A', 'low', -12 + normalized * 24);
      break;
    case 'dj.deckB.eqHi':
      DJActions.setDeckEQ('B', 'high', -12 + normalized * 24);
      break;
    case 'dj.deckB.eqMid':
      DJActions.setDeckEQ('B', 'mid', -12 + normalized * 24);
      break;
    case 'dj.deckB.eqLow':
      DJActions.setDeckEQ('B', 'low', -12 + normalized * 24);
      break;
    case 'dj.deckA.filter':
      DJActions.setDeckFilter('A', -1 + normalized * 2);
      break;
    case 'dj.deckB.filter':
      DJActions.setDeckFilter('B', -1 + normalized * 2);
      break;
    case 'dj.deckA.filterQ':
      DJActions.setDeckFilterResonance('A', 0.5 + normalized * 14.5);
      break;
    case 'dj.deckB.filterQ':
      DJActions.setDeckFilterResonance('B', 0.5 + normalized * 14.5);
      break;
    case 'dj.deckA.scratchVelocity': {
      const store = useDJStore.getState();
      store.setDeckState('A', { scratchVelocity: -4 + normalized * 8 });
      break;
    }
    case 'dj.deckB.scratchVelocity': {
      const store = useDJStore.getState();
      store.setDeckState('B', { scratchVelocity: -4 + normalized * 8 });
      break;
    }
  }
}

/**
 * Reset DJ route cache (call when DJ engine is disposed/recreated).
 */
export function resetDJRouteCache(): void {
  _djRouteCache = null;
}

// ============================================================================
// DRUMPAD JOYSTICK MODULATION
// ============================================================================

import { getDrumPadXYMapping } from '../drumpadXYMap';
import { padMidiXY } from '../../engine/xypad/padSession';
import { useDrumPadStore } from '../../stores/useDrumPadStore';
import { PAD_INSTRUMENT_BASE } from '../../types/drumpad';
import { getDrumPadEngine } from '../../engine/drumpad/drumPadInstance';
import type { DrumPadXYMapping } from '../drumpadXYMap';
import type { SynthType } from '../../types/instrument/base';

// ── Joystick modulation snapshot/restore ──
// Snapshots the synth's current param values on first joystick touch per pad.
// On pad release, restores them so the preset sounds the same next trigger.
/** An engine's set() knows its own names, without the synth's prefix (`dx7.feedback` is `feedback`). */
const engineName = (param: string): string => param.split('.').pop()!;

const _xySnapshots = new Map<number, Map<string, number>>(); // padId → param → normalized

/** Take a snapshot of the current synth values for XY-mapped params */
function snapshotXYParams(padId: number, instId: number, mapping: DrumPadXYMapping): void {
  if (_xySnapshots.has(padId)) return; // Already snapshotted
  const snap = new Map<string, number>();
  try {
    const engine = getToneEngine();
    engine.instruments.forEach((instrument, key) => {
      if (instrumentIdFromKey(key) !== instId) return;
      const synthObj = instrument as unknown as Record<string, unknown>;
      if (typeof synthObj.get !== 'function') return;
      for (const axis of [mapping.x, mapping.y]) {
        if (axis.target !== 'synth') continue;
        const val = (synthObj as any).get(engineName(axis.param));
        if (val !== undefined && typeof val === 'number') {
          snap.set(engineName(axis.param), val);
        }
      }
    });
  } catch { /* ignore */ }
  if (snap.size > 0) _xySnapshots.set(padId, snap);
}

/** The Tone.js config a pad plays, with its live instances; null for a pad that plays something else. */
function tonePadTarget(padId: number): { config: InstrumentConfig; instances: object[] } | null {
  const store = useDrumPadStore.getState();
  const pad = store.programs.get(store.currentProgramId)?.pads.find((p) => p.id === padId);
  const own = pad?.synthConfig?.synthType ? pad.synthConfig : undefined;
  const config = own ?? useInstrumentStore.getState().instruments.find((i) => i.id === pad?.instrumentId);
  if (!config || !isToneParameterSynth(config.synthType)) return null;
  const id = own ? PAD_INSTRUMENT_BASE + padId : config.id;
  const instances: object[] = [];
  getToneEngine().instruments.forEach((instrument, key) => { if (instrumentIdFromKey(key) === id) instances.push(instrument); });
  return { config, instances };
}

/**
 * Reset joystick-modulated params to their pre-modulation values.
 * Call this from releasePad to restore the preset sound.
 */
export function resetDrumPadModulation(padId: number): void {
  const tone = tonePadTarget(padId);
  tone?.instances.forEach((instance) => releaseToneParameters(instance, tone.config));

  const snap = _xySnapshots.get(padId);
  if (!snap) return;

  // Resolve instId the same way routeDrumPadModulation does
  const store = useDrumPadStore.getState();
  const program = store.programs.get(store.currentProgramId);
  if (!program) { _xySnapshots.delete(padId); return; }

  const pad = program.pads.find(p => p.id === padId);
  if (!pad) { _xySnapshots.delete(padId); return; }

  let instId = PAD_INSTRUMENT_BASE + padId;
  if (!pad.synthConfig?.synthType && pad.instrumentId != null) {
    instId = pad.instrumentId;
  }

  for (const [param, value] of snap) {
    sendDirectToSynth(instId, param, value);
  }
  _xySnapshots.delete(padId);
}

/**
 * Apply joystick XY modulation to held drum pads.
 *
 * @param normalizedX - Joystick X axis (0-1, from pitch bend)
 * @param normalizedY - Joystick Y axis (0-1, from mod wheel CC 1)
 * @param heldPadIds  - Array of currently held pad IDs
 */
export function routeDrumPadModulation(
  normalizedX: number | null,
  normalizedY: number | null,
  heldPadIds: number[],
): void {
  if (heldPadIds.length === 0) return;
  // The X/Y effect pad, while its bar is open, takes the joystick; the held drum pad is its button.
  if (padMidiXY(normalizedX, normalizedY)) return;

  const store = useDrumPadStore.getState();
  const program = store.programs.get(store.currentProgramId);
  if (!program) return;

  for (const padId of heldPadIds) {
    const pad = program.pads.find(p => p.id === padId);
    if (!pad) continue;

    // Resolve synthType from synthConfig (pad-owned) or instrumentId (song instrument)
    let synthType: SynthType | undefined = pad.synthConfig?.synthType;
    let instId: number = PAD_INSTRUMENT_BASE + padId;

    if (!synthType && pad.instrumentId != null) {
      const instrument = useInstrumentStore.getState().instruments.find(
        i => i.id === pad.instrumentId,
      );
      if (instrument) {
        synthType = instrument.synthType;
        instId = pad.instrumentId;
      }
    }

    const mapping = getDrumPadXYMapping(synthType);

    // Snapshot current values on first joystick touch (for restore on release)
    snapshotXYParams(padId, instId, mapping);

    if ((globalThis as Record<string, unknown>).MIDI_DEBUG) {
      console.log(`[DrumPadXY] pad=${padId} synth=${synthType} instId=${instId} X=${normalizedX?.toFixed(2)} Y=${normalizedY?.toFixed(2)} target=${mapping.x.target}/${mapping.y.target} mapping=${mapping.x.param}/${mapping.y.param}`);
    }

    if (normalizedX !== null) {
      applyDrumPadAxis(mapping.x, normalizedX, padId, instId);
    }
    if (normalizedY !== null) {
      applyDrumPadAxis(mapping.y, normalizedY, padId, instId);
    }
  }
}

function applyDrumPadAxis(
  axis: DrumPadXYMapping['x'],
  normalized: number,
  padId: number,
  instId: number,
): void {
  // Denormalize value based on curve
  let value: number;
  if (axis.curve === 'log') {
    value = axis.min * Math.pow(axis.max / axis.min, normalized);
  } else {
    value = axis.min + normalized * (axis.max - axis.min);
  }

  if ((globalThis as Record<string, unknown>).MIDI_DEBUG) {
    console.log(`[DrumPadAxis] param=${axis.param} target=${axis.target} norm=${normalized.toFixed(2)} value=${value.toFixed(2)} padId=${padId} instId=${instId}`);
  }

  if (axis.target === 'pad') {
    // Modulate the pad's built-in filter via DrumPadEngine voice
    applyPadFilterParam(padId, axis.param, value);
  } else {
    // Send directly to the synth engine, bypassing PARAMETER_ROUTES.
    // PARAMETER_ROUTES maps generic param names (e.g. 'lfoRate') to specific
    // synth configs (e.g. TB303's 'tb303.lfo.rate') which breaks when the
    // target is a different synth type like DubSiren. Pad synths also aren't
    // in the instrument store, so the route lookup fails silently.
    const tone = tonePadTarget(padId);
    if (tone) tone.instances.forEach((instance) => holdToneParameter(instance, tone.config, axis.param, value, 'lane'));
    else sendDirectToSynth(instId, engineName(axis.param), axis.raw ? value : normalized);
  }
}

/**
 * Directly modulate a DrumPadEngine voice's filter params.
 * This works for sample-only pads and as the universal fallback.
 */
function applyPadFilterParam(padId: number, param: string, value: number): void {
  const engine = getDrumPadEngine();
  if (!engine) return;

  const filterNode = engine.getVoiceFilter(padId);
  if (!filterNode) return;

  const now = filterNode.context.currentTime;
  switch (param) {
    case 'cutoff':
      filterNode.frequency.setTargetAtTime(
        Math.max(20, Math.min(20000, value)),
        now,
        0.01, // 10ms smoothing
      );
      break;
    case 'resonance':
      filterNode.Q.setTargetAtTime(
        (value / 100) * 20,
        now,
        0.01,
      );
      break;
  }
}

// ── Vocoder / Mic joystick modulation ──

import { getActiveVocoderEngine } from '../../engine/vocoder/VocoderEngine';
import { useVocoderStore } from '../../stores/useVocoderStore';

/**
 * Check if the vocoder mic is actively being used (vocoder on + PTT held).
 */
export function isVocoderTalking(): boolean {
  const store = useVocoderStore.getState();
  return store.isActive && store.pttActive;
}

/**
 * Route joystick XY to the active vocoder engine.
 * X (pitch bend) → formantShift (0.25–4.0, log)
 * Y (mod wheel)  → carrierFreq (20–2000 Hz, log)
 */
export function routeVocoderModulation(
  normalizedX: number | null,
  normalizedY: number | null,
): void {
  const engine = getActiveVocoderEngine();
  if (!engine) return;

  if (normalizedX !== null) {
    const shift = 0.25 * Math.pow(4.0 / 0.25, normalizedX);
    engine.setFormantShift(shift);
  }
  if (normalizedY !== null) {
    const freq = 20 * Math.pow(2000 / 20, normalizedY);
    engine.setCarrierFreq(freq);
  }
}

/**
 * A dub parameter's current value, normalised 0..1.
 *
 * Needed by soft takeover: a control cannot catch up with a value it cannot
 * read. Returns null for anything whose live value is not readable, and the
 * caller then falls back to applying the input directly — which is the old
 * behaviour, so nothing that used to work stops working.
 */
export function readDubParameter(param: string): number | null {
  const busDef = DUB_BUS_PARAMS[param];
  if (busDef) {
    const dubBus = getDrumPadStoreRef()?.getState?.()?.dubBus as Record<string, number> | undefined;
    const raw = dubBus?.[busDef.field];
    if (typeof raw !== 'number') return null;
    const span = busDef.max - busDef.min;
    return span === 0 ? 0 : Math.max(0, Math.min(1, (raw - busDef.min) / span));
  }

  if (param.startsWith(SHAPE_SLOT_PREFIX)) {
    const ch = parseInt(param.slice(SHAPE_SLOT_PREFIX.length), 10);
    if (!Number.isFinite(ch) || ch < 0) return null;
    const c = (getMixerStoreRef()?.getState?.()?.channels as Array<{ dubShape?: ChannelShapeKind; dubShapeValue?: number }> | undefined)?.[ch];
    return c?.dubShape ? encodeChannelShapeLane(c.dubShape, c.dubShapeValue ?? 0) : null;
  }

  if (param.startsWith(CHANNEL_SEND_PREFIX)) {
    const ch = parseInt(param.slice(CHANNEL_SEND_PREFIX.length), 10);
    if (!Number.isFinite(ch) || ch < 0) return null;
    const channels = getMixerStoreRef()?.getState?.()?.channels as Array<{ dubSend?: number }> | undefined;
    const send = channels?.[ch]?.dubSend;
    return typeof send === 'number' ? send : null;
  }

  if (param === MASTER_SEND_PARAM) {
    // The highest channel, which is what the deck's own master fader shows.
    const channels = getMixerStoreRef()?.getState?.()?.channels as Array<{ dubSend?: number }> | undefined;
    if (!channels?.length) return null;
    return Math.max(0, ...channels.map((c) => c?.dubSend ?? 0));
  }

  return null;
}

/** Store handles, resolved lazily so this module stays import-cycle free. */
let _drumPadStoreRef: { getState: () => unknown } | null = null;
let _mixerStoreRef: { getState: () => unknown } | null = null;

export function registerParameterStores(refs: {
  drumPad?: { getState: () => unknown };
  mixer?: { getState: () => unknown };
}): void {
  if (refs.drumPad) _drumPadStoreRef = refs.drumPad;
  if (refs.mixer) _mixerStoreRef = refs.mixer;
}

function getDrumPadStoreRef() { return _drumPadStoreRef as { getState: () => { dubBus?: unknown } } | null; }
function getMixerStoreRef() { return _mixerStoreRef as { getState: () => { channels?: unknown } } | null; }
