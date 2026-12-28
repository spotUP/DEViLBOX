/**
 * ChannelRoutedEffects — Per-channel effect routing via multi-output worklet.
 *
 * Architecture: Any engine implementing IsolationCapableEngine can provide
 * per-channel isolation. The worklet has 37 outputs total:
 *   - output[0]            = main mix
 *   - output[1..4]         = isolation slots (shared pool, per-channel effects)
 *   - output[5..36]        = per-channel dub sends (32 slots, one per channel)
 *
 * Supported engines:
 *   - LibOpenMPT: secondary openmpt module instances in lockstep
 *   - FurnaceDispatch: mute-and-re-render per slot (same sequencer instance)
 *   - Hively: secondary player instances with channel gain isolation
 *   - UADE: internal Paula per-channel buffer splitting
 *
 *   worklet output[0] (main mix, isolated ch muted) → gainNode → synthBus → master
 *   worklet output[1] (ch1 only) → BitCrusher → masterEffectsInput
 *   worklet output[5+ch]  → channelDubGain[ch] → DubBus.inputNode
 */

import * as Tone from 'tone';
import { MAX_ALIGN_DELAY_SEC, type SlotRoute } from '@/lib/mixer/mixerRouting';
import { SongSeparationStage } from '../songSeparation';
import { getSendBusManager } from '../SendBusManager';
import type { EffectConfig } from '@typedefs/instrument';
import { createEffect } from '../factories/EffectFactory';
import { dubSendToGain, storedDubSendGains } from '@/lib/dub/dubSendCurve';
import { getNativeAudioNode } from '@utils/audio-context';
import { applyEffectParametersDiff, setEffectWet } from './EffectParameterEngine';
import { changedEffectParameters } from './liveEffectParameters';
import { PerChannelDubFx } from '../dub/PerChannelDubFx';
import { ChannelShapeStage } from '../dub/ChannelShapeStage';
import { DubChannelLifecycle, type DubChannelAction } from '@/lib/dub/dubChannelLifecycle';
import { getMixerStoreRefOrNull, getTrackerStoreRef, registerRebuildDubConnections, scheduleWasmEffectRebuild } from '@stores/storeAccess';
import { useDubStore } from '@stores/useDubStore';
import { notify } from '@stores/useNotificationStore';
import { tellEffectNotLoaded } from '../factories/effectLoadNotice';
import { effectiveDubSend } from '@/lib/dub/sendAudibility';
import { connectAudio } from './connectAudio';
import { createSlotSleeper, notesNear, type SlotSleeper } from './slotSleep';
import { assembleMasterFxGraph } from './masterFxGraph';
import { PAD_CHANNEL_EFFECT, padChannelNode } from '../xypad/padSession';
import { DUB_OUTPUT_BASE, registerDubOutputBase, dubOutputBaseOf } from './dubOutputBase';
// Type-only: erased at build time, so it adds no edge to the module graph.
import type { MixerChannelState } from '@stores/useMixerStore';
import type { ChannelShapeKind } from '@/lib/dub/channelShape';

/**
 * MasterEffectsChain.releaseSidechainTap, kept once a slot effect is keyed
 * (that module imports this one, so it loads lazily). Unset means no slot
 * effect was ever keyed, so there is nothing to release.
 */
let releaseSidechainTapFn: ((node: Tone.ToneAudioNode) => void) | null = null;

/**
 * How long a channel's dub-send gain takes to reach its new value.
 *
 * Shared with the worklet routing below, which must not flip the isolation mask
 * until this ramp has landed — see `_deactivateDubChannelInner`.
 */
export const DUB_SEND_RAMP_SEC = 0.02;

/**
 * How long a send seeded from the store takes to open at boot.
 *
 * Far longer than a fader move's ramp, and deliberately so. The wiring is
 * built while the engines are still coming up, and whatever a worklet emits
 * on its first blocks — a module instance starting, a WASM effect booting —
 * lands on these sends. Seeding them as an instant step made that startup
 * transient audible ("i heard the warm up", 2026-09-23); a slow open fades it
 * in under the music instead. A hand on a fader still gets DUB_SEND_RAMP_SEC.
 */
export const DUB_SEND_SEED_RAMP_SEC = 0.6;

/** First worklet output index dedicated to per-channel dub sends (default; see dubOutputBase.ts). */
export { DUB_OUTPUT_BASE, registerDubOutputBase, dubOutputBaseOf };

/** Isolation slots an engine offers when it does not say (UADE, Hively, Furnace...). */
const DEFAULT_ISOLATION_SLOTS = 4;
/** A shape turned off fades out in ChannelShapeStage first; its nodes leave the strip after this. */
const STRIP_SHAPE_FADE_MS = 60;

/** One isolation slot to build: the channels it renders and the chain they share. */
export interface PlannedIsolationSlot {
  channels: number[];
  channelMask: number;
  /** Enabled mixer inserts (the channel strip already runs these). */
  inserts: EffectConfig[];
  /** Enabled master effects aimed at the channels. */
  routed: EffectConfig[];
  /** Group, sends and delay compensation, when the mixer uses any. */
  route?: SlotRoute;
  /** An instrument slot: it carries these instruments' notes only, and `channels` is empty. */
  instruments?: InstrumentEffectGroup;
  /**
   * The slot this one plays into: an instrument slot into its channel's, so instrument effects come before the channel's;
   * a channel's own slot into the one that runs a master effect on several channels. Absent: the master input.
   */
  into?: PlannedIsolationSlot;
}

/** Which of the module's instruments an isolation slot plays: only these, or all without these. */
export interface SlotInstruments {
  only?: number[];
  without?: number[];
}

/** Instruments with the same enabled effect chain; they share one slot per destination. */
export interface InstrumentEffectGroup {
  ids: number[];
  effects: EffectConfig[];
  /** Effect ids of every member; `effects` holds the first member's. */
  effectIds: string[];
  /** Channels whose patterns use a member. */
  channelMask: number;
  /** Level of the slot, when a member's volume was moved from the one it loaded with. */
  gain?: number;
}

/**
 * The instruments a module player sounds itself whose enabled effects must be heard in the song.
 * ToneEngine runs an instrument's chain only for the notes it plays, and in a song it never plays a
 * module's own instrument (isReplacedInstrument): those notes come out of the worklet, past the chain.
 * `playedByEngine` tells the instruments the song's engine sounds from the ones ToneEngine fires.
 * An instrument with a lane on one of its effects (`laned`, effect ids) shares no slot: the lane moves its effect alone.
 */
export function groupInstrumentEffects<I extends { id: number; effects?: EffectConfig[] }>(
  instruments: readonly I[],
  patterns: readonly { channels: readonly { rows: readonly { instrument?: number }[] }[] }[],
  playedByEngine: (instrument: I) => boolean,
  laned: ReadonlySet<string> = new Set(),
  gainOf: (instrument: I) => number = () => 1,
): InstrumentEffectGroup[] {
  const groups = new Map<string, InstrumentEffectGroup>();
  const groupOf = new Map<number, InstrumentEffectGroup>();
  for (const instrument of instruments) {
    const { id } = instrument;
    const effects = (instrument.effects ?? []).filter(e => e.enabled);
    const gain = gainOf(instrument);
    if ((effects.length === 0 && gain === 1) || !playedByEngine(instrument)) continue;
    const key = JSON.stringify(effects.map(({ id: _id, ...rest }) => rest)) + (effects.some(e => laned.has(e.id)) ? id : '') + (gain === 1 ? '' : ` at ${gain}`);
    const group = groups.get(key) ?? { ids: [], effects, effectIds: [], channelMask: 0, ...(gain !== 1 && { gain }) };
    group.ids.push(id);
    group.effectIds.push(...effects.map(e => e.id));
    groups.set(key, group);
    groupOf.set(id, group);
  }
  if (groups.size === 0) return [];
  for (const pattern of patterns) {
    pattern.channels.forEach((channel, ch) => {
      for (const row of channel.rows) {
        const group = row.instrument ? groupOf.get(row.instrument) : undefined;
        if (group) group.channelMask |= 1 << ch;
      }
    });
  }
  return [...groups.values()];
}

/**
 * The instrument slots behind a channel plan. Slots never overlap, so each note has one voice: a
 * group's slot covers every channel without a slot of its own, and a channel slot leaves the group's
 * notes to a slot that plays into it.
 */
export function planInstrumentSlots(plan: readonly PlannedIsolationSlot[], groups: readonly InstrumentEffectGroup[]): PlannedIsolationSlot[] {
  const free = ~plan.reduce((bits, p) => bits | p.channelMask, 0);
  return groups.flatMap((instruments) => {
    const slot = (channelMask: number, into?: PlannedIsolationSlot): PlannedIsolationSlot =>
      ({ channels: [], channelMask, inserts: instruments.effects, routed: [], instruments, ...(into && { into }) });
    return [
      ...(free !== 0 ? [slot(free)] : []),
      ...plan.filter(p => (p.channelMask & instruments.channelMask) !== 0).map(p => slot(p.channelMask, p)),
    ];
  });
}

/** The mixer routing a rebuild must follow; passed only while the mixer uses groups, sends or delay compensation. */
export interface SlotRouting {
  routes: ReadonlyMap<number, SlotRoute>;
  groupInput(id: number): Tone.ToneAudioNode | null;
  /** Where a slot with a pan goes, behind the song's stereo separation: its group, or the mix with null. */
  pannedInput?(group: number | null): Tone.ToneAudioNode;
}

const NO_ROUTES: ReadonlyMap<number, SlotRoute> = new Map();
const NO_CHANNELS: ReadonlySet<number> = new Set();

/**
 * Which isolation slots a set of channel effects needs.
 *
 * A channel with enabled inserts keeps a slot of its own (inserts, then its
 * routed effects). Channels with no inserts and the same enabled routed
 * effects (same ids, same order) share one slot: a master effect aimed at a
 * channel subset is an effect on the SUM of those channels, so one instance on
 * one slot is the right semantics and costs one libopenmpt module however many
 * channels it covers. Before this each channel took a slot and only the first
 * four had an effect ("Ambient Delay only works on 4 channels").
 *
 * A channel in a mixer group or with a send needs a slot even without effects;
 * sends are per channel, so such a channel shares with none.
 *
 * `own`: channels that need a slot of their own without any effect (ownSlotChannels). When such a channel shares a
 * master effect with others, its own slot plays into the shared one, which stops rendering it.
 */
export function planIsolationSlots(
  channelEffects: ReadonlyMap<number, EffectConfig[]>,
  routedEffects: ReadonlyMap<number, EffectConfig[]>,
  routes: ReadonlyMap<number, SlotRoute> = NO_ROUTES,
  own: ReadonlySet<number> = NO_CHANNELS,
): PlannedIsolationSlot[] {
  const plan: PlannedIsolationSlot[] = [];
  const shared = new Map<string, PlannedIsolationSlot>();
  for (const channelIndex of new Set([...channelEffects.keys(), ...routedEffects.keys(), ...routes.keys(), ...own])) {
    const inserts = (channelEffects.get(channelIndex) ?? []).filter(e => e.enabled);
    const routed = (routedEffects.get(channelIndex) ?? []).filter(e => e.enabled);
    const route = routes.get(channelIndex);
    const needsPath = route !== undefined && (route.group !== null || route.sends || route.pan === true);
    // A routed effect works on the sum of its channels, so a channel that has one stays in the shared slot.
    const alone = own.has(channelIndex) && routed.length === 0;
    if (inserts.length + routed.length === 0 && !needsPath && !alone) continue;
    const bit = 1 << channelIndex;
    if (inserts.length > 0 || route?.sends || route?.pan || alone) {
      plan.push({ channels: [channelIndex], channelMask: bit, inserts, routed, ...(route && { route }) });
      continue;
    }
    const key = [route?.group ?? '', ...routed.map(e => e.id)].join('\u0000');
    const group = shared.get(key);
    if (group) {
      group.channels.push(channelIndex);
      group.channelMask |= bit;
    } else {
      const slot: PlannedIsolationSlot = { channels: [channelIndex], channelMask: bit, inserts: [], routed, ...(route && { route }) };
      shared.set(key, slot);
      plan.push(slot);
    }
  }
  for (const into of shared.values()) {
    if (into.channels.length < 2) continue;
    // shortcut: with every channel moved out, the shared slot still costs one silent module instance; upgrade with a slot that has no engine output.
    for (const ch of into.channels.filter(c => own.has(c))) {
      into.channelMask &= ~(1 << ch);
      plan.push({ channels: [ch], channelMask: 1 << ch, inserts: [], routed: [], into });
    }
  }
  return plan;
}

/**
 * The enable/disable message every engine's worklet understands.
 *
 * The worklets disagree about the envelope: LibOpenMPT switches on `cmd`,
 * while Hively, UADE and Furnace switch on `type`. Sending both fields covers
 * all of them — but it was written out by hand at each call site, and one of
 * them was missing `type`.
 *
 * That call site is `rebuildDubConnections`, the path that runs when a song
 * loads or the bus is re-enabled with sends already up. On Hively the message
 * matched no case at all and was dropped in silence, while the code went on to
 * mark the channel active. Measured 2026-09-22 on jennipha.ahx with the bus on
 * and all four sends open: `dubChannelEnabled` false for every channel,
 * `dubPasses: 0`, and `bus.input` at 0.000005 while the main render sat at
 * 0.13. Everything that CAPTURES the bus — reverseEcho, backwardReverb,
 * delayTimeThrow — therefore captured silence, which is how it was reported.
 * Moving a fader by hand worked, because that goes through
 * `_activateDubChannel`, whose envelope was the complete one.
 *
 * One builder, so the two can never drift again.
 */
function dubChannelMessage(
  action: 'dubChannelEnable' | 'dubChannelDisable',
  channel: number,
): Record<string, unknown> {
  return { cmd: action, type: action, val: { channel }, channel };
}
/** Max tracker channels that can be dubbed simultaneously (per-engine). */
export const MAX_DUB_CHANNELS = 32;

/**
 * Interface for any WASM engine that supports per-channel isolation via
 * multi-output AudioWorkletNode. Engines implement this to participate in
 * the per-channel effects routing system.
 */
export interface IsolationCapableEngine {
  /**
   * Whether the engine renders per-channel dub sends (outputs DUB_OUTPUT_BASE+).
   * Absent means yes. PreTracker isolates (outputs 1..4) but has no dub outputs.
   */
  supportsDubSends?(): boolean;
  /**
   * Whether isolation slots (outputs 1..4, the channel taken out of the main
   * mix) work. Absent means yes. SunTronic has dub sends only.
   */
  supportsIsolationSlots?(): boolean;
  /** How many isolation slots (worklet outputs 1..N) the engine has. Absent means 4. */
  maxIsolationSlots?(): number;
  /** Whether a slot can be limited to some of the module's instruments. Absent means no. */
  supportsInstrumentSlots?(): boolean;
  /** Called on every new song position and row, and with null on stop. */
  onSongRow?: ((at: { position: number; row: number } | null) => void) | null;
  addIsolation(slotIndex: number, channelMask: number, instruments?: SlotInstruments): void;
  removeIsolation(slotIndex: number): void;
  /** Retarget a running slot to new channels without recreating it. Absent: addIsolation is used. */
  updateIsolationMask?(slotIndex: number, channelMask: number): void;
  diagIsolation?(): void;
  /**
   * An engine that mixes all channels together, but whose song can go on on another engine that does not
   * (.sid: USBSID-Player to WebSID). switchForIsolation starts that; true when it is on its way.
   */
  canSwitchForIsolation?(): boolean;
  switchForIsolation?(): boolean;
  getWorkletNode(): AudioWorkletNode | null;
  getAudioContext(): AudioContext | null;
  isAvailable(): boolean;
}

interface IsolationSlot {
  slotIndex: number;
  channels: number[];
  channelMask: number;
  effectConfigs: EffectConfig[];
  effectNodes: (Tone.ToneAudioNode | { input: AudioNode; output: AudioNode; dispose(): void })[];
  /** Native GainNode connected between worklet output and effect chain */
  outputGain: GainNode;
  /** The worklet whose output[slotIndex + 1] feeds outputGain; teardown removes that edge. */
  worklet: AudioWorkletNode;
  /** Where the channel strip joins: the first routed master effect, after the inserts the strip already has. */
  stripJunction: GainNode | null;
  /** How many of effectConfigs are master effects aimed at channels (after the inserts). */
  routedCount: number;
  /** Nodes the master FX graph made around the routed effects (calibration gains, bass-lock split); disposed with the slot. */
  graphNodes: Tone.ToneAudioNode[];
  /**
   * The channel's dub shape slot as the first insert of a one-channel slot
   * (outputGain -> stage -> shapeOut -> effects). The slot already takes the
   * channel out of the main mix, so a second slot for the shape would play it twice.
   */
  shapeStage: ChannelShapeStage | null;
  shapeOut: GainNode | null;
  route: SlotRoute | undefined;
  /** Delay compensation in front of the inserts and behind everything; disposed with the slot. */
  delays: Tone.Delay[];
  /** The channel's pan (mixer knob, pattern pan column), last in the slot; null without one. */
  panner: StereoPannerNode | null;
  /** The song's stereo separation in front of `panner`. */
  separation: SongSeparationStage | null;
  /** An instrument slot leaves the graph while its instruments are silent. */
  sleeper?: SlotSleeper;
  /** Set on an instrument slot, with the mask it was planned with (a tap or shape insert takes a channel out of it). */
  instruments?: InstrumentEffectGroup;
  plannedMask: number;
  /** Slot index this slot plays into; undefined is the master input. */
  into?: number;
  /** Behind the inserts, in front of an aimed master effect: what the channel's sends carry. */
  sendPoint: Tone.ToneAudioNode | { input: AudioNode; output: AudioNode } | AudioNode;
  /** Native copy of sendPoint, made when the channel's dub send takes it. */
  sendOut?: GainNode;
  /** Last node of a one-channel slot that plays into the master input; a sidechain key moves it behind the master effects. */
  exit: GainNode | null;
}

/** Sends a channel strip into a node, or back to the master input with null (ToneEngine.setChannelStripDestination). */
export type ChannelStripRouter = (channelIndex: number, destination: AudioNode | null) => void;

/** How an activation attempt ended: wired, no path yet, carried by the whole-mix tap, or no longer wanted. */
type DubActivation = 'wired' | 'unavailable' | 'fallback' | 'cancelled';

/** The engine module, loaded on demand (it imports this file). One shared promise: strip insert and dub tap ask for it at the same moment. */
let toneEngineModule: Promise<typeof import('../ToneEngine')> | null = null;
const loadToneEngine = () => (toneEngineModule ??= import('../ToneEngine'));

export class ChannelRoutedEffectsManager {
  private slots: (IsolationSlot | null)[] = [];
  private masterEffectsInput: Tone.Gain;
  /** Pan per channel (mixer knob, pattern pan column), kept for a slot that is built later. */
  private slotPans = new Map<number, number>();

  /**
   * Sidechain tap system — allows sidechain compressors to tap per-channel audio
   * from WASM engines via the isolation system.
   *
   * sidechainConsumers: channelIndex → set of AudioNodes (sidechain inputs) to feed.
   *   Survives teardown/rebuild so taps are re-established automatically.
   * sidechainTaps: channelIndex → active isolation slot + outputGain for that channel.
   *   Torn down and rebuilt alongside per-channel effect slots.
   */
  private sidechainConsumers = new Map<number, Set<AudioNode>>();
  /**
   * slotIndex -1: no slot of its own. With `worklet` a copy tap on the channel's dub-send output; with `source`
   * a branch of the slot or shape insert that already holds the channel.
   */
  private sidechainTaps = new Map<number, { slotIndex: number; outputGain: GainNode; worklet?: AudioWorkletNode; source?: GainNode }>();
  /**
   * The shape slot as an insert on the channel (owner 2026-12-18: "insert on
   * channel"): an isolation slot takes the channel out of the main mix and it
   * comes back into the master input through its own shape stage, so a Low Pass
   * is heard on the dry channel with the send at 0. The send keeps its own stage
   * at the same kind and value, so what it sends is the shaped channel. Torn
   * down and rebuilt with the slots, like the sidechain taps.
   */
  private shapeInserts = new Map<number, { slotIndex: number; tap: GainNode; stage: ChannelShapeStage; out: GainNode; worklet: AudioWorkletNode }>();

  /**
   * Dub bus wiring — per-channel GainNode array. Each gain:
   *   worklet output[DUB_OUTPUT_BASE + ch] → channelDubGains[ch] → dubBusInput
   *
   * Gains exist for the lifetime of the manager once setupDubBusWiring runs.
   * The worklet→gain connection is established lazily on first non-zero
   * setChannelDubSend (so muted channels cost nothing in the worklet).
   * Survives engine rebuilds via rebuildDubConnections(), which re-posts
   * dubChannelEnable + re-connects worklet outputs to the pre-existing gains.
   */
  private dubBusInput: AudioNode | null = null;
  private channelDubGains: (GainNode | null)[] = new Array(MAX_DUB_CHANNELS).fill(null);
  /** DubBus dry spring input the per-channel FX chains feed; set with the wiring. */
  private drySpringBus: AudioNode | null = null;
  /** The bus wired in setupDubBusWiring; its SID per-voice chains stand in for ours in SID mode. */
  private dubBus: import('../dub/DubBus').DubBus | null = null;
  private perChannelFx: Map<number, import('../dub/PerChannelDubFx').PerChannelDubFx> = new Map();
  /** Target gain value each channel should ramp to. Persists across engine rebuilds. */
  private channelDubSendValues: number[] = new Array(MAX_DUB_CHANNELS).fill(0);
  /**
   * What each channel's dub send should be, what it actually is, and whether a
   * transition is in flight. See `dubChannelLifecycle.ts` for why all three are
   * needed — in short, a throw can close before its own activation has
   * finished, and a single "active" flag reads false on the way down and
   * leaks the slot.
   */
  private dubLifecycle = new DubChannelLifecycle();
  /**
   * Channels whose activation was deferred because no isolation engine was
   * available at setChannelDubSend time. rebuildDubConnections picks these up
   * once an engine becomes available, so a dub send set before the song
   * started still wires up on engine attach. Retries are idempotent —
   * successful activation removes the entry.
   */
  private channelDubPendingActivation: Set<number> = new Set();
  /** Channels whose one retry has run; cleared when the send is reopened. */
  private channelDubRetried: Set<number> = new Set();

  /** Stops following the BLEED switch; see `bleedsInto`. */
  private readonly unsubscribeBleed: () => void;

  private stripRouter: ChannelStripRouter | null = null;

  /** Where each open dub send gets its channel from: the engine's dub output (dry), or the channel's own slot (with inserts). */
  private dubSendFeeds = new Map<number, 'worklet' | 'slot'>();
  /** The instrument chains of the last rebuild, when the engine gives instruments a slot. */
  private slottedInstruments: readonly InstrumentEffectGroup[] = [];
  /** Channels the last plan wanted alone, fitted or not: asking for these again changes nothing. */
  private ownChannels: ReadonlySet<number> = NO_CHANNELS;
  /** What the user was told in this song: "<what> <channel>". */
  private toldWithoutOutput = new Set<string>();
  /** The dub shape of the channel's synths, between the channel strip and the send, while the slot shapes the samples. */
  private stripShapes = new Map<number, { input: GainNode; out: GainNode; stage: ChannelShapeStage }>();
  /** The dub shape of the channel's synths in the main mix, behind the strip's fader; the slot or insert shapes the samples. */
  private stripMixShapes = new Map<number, { input: GainNode; output: GainNode; stage: ChannelShapeStage }>();

  constructor(masterEffectsInput: Tone.Gain) {
    this.masterEffectsInput = masterEffectsInput;
    this.unsubscribeBleed = useDubStore.subscribe((s, prev) => {
      if (s.ghostBus !== prev.ghostBus) this.reapplyClosedDubSends();
    });
  }

  /**
   * Whether BLEED floors this channel: on, and the channel is one of the
   * song's (the deck's rule — only the channels a song has bleed).
   */
  private bleedsInto(channelIndex: number): boolean {
    if (!useDubStore.getState().ghostBus) return false;
    try {
      const t = getTrackerStoreRef().getState() as {
        patterns?: { channels?: unknown[] }[]; currentPatternIndex?: number;
      };
      return channelIndex < (t.patterns?.[t.currentPatternIndex ?? 0]?.channels?.length ?? 0);
    } catch { return false; }
  }

  /** The send this channel's tap runs at: its fader, or the BLEED floor. */
  private effectiveDubSendOf(channelIndex: number): number {
    return effectiveDubSend(this.channelDubSendValues[channelIndex], this.bleedsInto(channelIndex));
  }

  /** BLEED toggled: every closed channel moves to or from the floor. */
  private reapplyClosedDubSends(): void {
    for (let ch = 0; ch < MAX_DUB_CHANNELS; ch++) {
      if (this.channelDubSendValues[ch] <= 0 && (this.channelDubGains[ch] || this.bleedsInto(ch))) this._applyDubSend(ch);
    }
  }

  // ── Sidechain tap API ─────────────────────────────────────────────

  /**
   * Register an AudioNode (sidechain input) as a consumer of isolated channel audio.
   * Allocates an isolation slot if one isn't already active for this channel.
   * Returns true if the tap is connected (or was already connected).
   */
  async addSidechainTap(channelIndex: number, scInputNode: AudioNode): Promise<boolean> {
    let consumers = this.sidechainConsumers.get(channelIndex);
    if (!consumers) {
      consumers = new Set();
      this.sidechainConsumers.set(channelIndex, consumers);
    }
    consumers.add(scInputNode);

    // If we already have an active tap for this channel, just connect the new consumer
    const existing = this.sidechainTaps.get(channelIndex);
    if (existing) {
      try { existing.outputGain.connect(scInputNode); } catch { /* */ }
      return true;
    }

    // Allocate a new isolation slot
    return this._allocateSidechainSlot(channelIndex);
  }

  /**
   * Unregister an AudioNode from a sidechain tap. Frees the isolation slot
   * when the last consumer for a channel is removed.
   */
  removeSidechainTap(channelIndex: number, scInputNode: AudioNode): void {
    const consumers = this.sidechainConsumers.get(channelIndex);
    if (!consumers) return;
    consumers.delete(scInputNode);

    // Disconnect this specific consumer
    const tap = this.sidechainTaps.get(channelIndex);
    if (tap) {
      try { tap.outputGain.disconnect(scInputNode); } catch { /* */ }
    }

    if (consumers.size === 0) {
      this.sidechainConsumers.delete(channelIndex);
      // No more consumers — free the isolation slot
      if (tap) {
        try { tap.outputGain.disconnect(); } catch { /* */ }
        this.sidechainTaps.delete(channelIndex);
        if (tap.slotIndex < 0) {
          if (tap.source) {
            try { tap.source.disconnect(tap.outputGain); } catch { /* */ }
            const exit = this._ownSlotOf(channelIndex)?.exit;
            if (exit) { exit.disconnect(); connectAudio(exit, this.masterEffectsInput); }
          }
          // Copy tap: close the output unless the channel's dub send still uses it.
          if (tap.worklet) {
            try { tap.worklet.disconnect(tap.outputGain, dubOutputBaseOf(tap.worklet) + channelIndex); } catch { /* */ }
            if (!this.dubLifecycle.isDesired(channelIndex) || this.dubSendFeeds.get(channelIndex) === 'slot') {
              tap.worklet.port.postMessage(dubChannelMessage('dubChannelDisable', channelIndex));
            }
          }
          return;
        }
        try { tap.worklet?.disconnect(tap.outputGain, tap.slotIndex + 1); } catch { /* */ }
        void getActiveIsolationEngine().then(e => {
          // A rebuild may have reused this slot while the engine lookup was pending.
          const reused = this.slots.some(s => s?.slotIndex === tap.slotIndex)
            || [...this.sidechainTaps.values()].some(t => t.slotIndex === tap.slotIndex);
          if (e && !reused) e.removeIsolation(tap.slotIndex);
          if (e) this._fitInstrumentSlots(e);
        });
        console.log(`[ChannelRoutedEffects] Released sidechain tap: slot ${tap.slotIndex} (ch${channelIndex + 1})`);
      }
    }
  }

  /** Allocate an isolation slot for a sidechain tap, connect worklet output → consumers. */
  private async _allocateSidechainSlot(channelIndex: number, engine?: IsolationCapableEngine): Promise<boolean> {
    if (_playingIsolationEngine?.switchForIsolation?.()) return false; // the new engine's rebuild taps it
    if (!engine) engine = (await getActiveIsolationEngine()) ?? undefined;
    if (!engine?.isAvailable()) return false;
    const { getPostEffectsInput } = await import('./MasterEffectsChain');

    // One tap per channel. A rebuild re-taps every consumer channel after
    // wireMasterSidechain already tapped it; a second tap overwrote the first
    // in the map and leaked it - still live in the mix and the key - so every
    // rebuild added one more copy of the drums (AHX Chip Metal: drums only,
    // routed channels ducked away, 2026-12-09). Synchronous from here to the
    // set below, so two callers can not both pass this check.
    const existing = this.sidechainTaps.get(channelIndex);
    if (existing) {
      for (const node of this.sidechainConsumers.get(channelIndex) ?? []) {
        try { existing.outputGain.connect(node); } catch { /* */ }
      }
      return true;
    }
    if (engine.supportsIsolationSlots?.() === false) return this._allocateSidechainCopyTap(channelIndex, engine);

    const workletNode = engine.getWorkletNode();
    const audioContext = engine.getAudioContext();
    if (!workletNode || !audioContext) return false;

    // The channel already left the main mix through a slot: a second slot would play it twice, so key on that one.
    const held = this._ownSlotOf(channelIndex) ?? this.getSlotForChannel(channelIndex);
    if (held && held.channels.length > 1) return this._allocateSidechainCopyTap(channelIndex, engine);
    const source = held?.outputGain ?? this.shapeInserts.get(channelIndex)?.tap;
    if (source) {
      const branch = audioContext.createGain();
      source.connect(branch);
      for (const node of this.sidechainConsumers.get(channelIndex) ?? []) {
        try { branch.connect(node); } catch { /* */ }
      }
      // Past the master effects like a key slot, or the key ducks itself.
      const postFx = getPostEffectsInput();
      if (held?.exit && postFx) { held.exit.disconnect(); connectAudio(held.exit, postFx); }
      this.sidechainTaps.set(channelIndex, { slotIndex: -1, outputGain: branch, source });
      this._askOwnSlot(channelIndex);
      return true;
    }

    // Find a free slot (not used by effects or other sidechain taps)
    const usedSlots = new Set<number>();
    for (const slot of this.slots) { if (slot) usedSlots.add(slot.slotIndex); }
    for (const tap of this.sidechainTaps.values()) usedSlots.add(tap.slotIndex);
    for (const ins of this.shapeInserts.values()) usedSlots.add(ins.slotIndex);

    let freeSlot = -1;
    for (let i = 0; i < (engine.maxIsolationSlots?.() ?? DEFAULT_ISOLATION_SLOTS); i++) {
      if (!usedSlots.has(i)) { freeSlot = i; break; }
    }
    if (freeSlot < 0) {
      console.warn('[ChannelRoutedEffects] No free isolation slots for sidechain tap ch' + (channelIndex + 1));
      this._tellWithoutOutput([channelIndex]);
      return false;
    }

    const channelMask = 1 << channelIndex;
    this._fitInstrumentSlots(engine, channelIndex);
    engine.addIsolation(freeSlot, channelMask);

    const outputGain = audioContext.createGain();
    outputGain.gain.value = 1;

    try {
      workletNode.connect(outputGain, freeSlot + 1);
    } catch (e) {
      console.warn('[ChannelRoutedEffects] Sidechain tap connect failed:', e);
      engine.removeIsolation(freeSlot);
      return false;
    }

    // Connect to all registered consumers for this channel (sidechain inputs)
    const consumers = this.sidechainConsumers.get(channelIndex);
    if (consumers) {
      for (const node of consumers) {
        try { outputGain.connect(node); } catch { /* */ }
      }
    }

    // Route the isolated channel back into the mix AFTER the master effects chain.
    // Isolation removes the channel from worklet output[0] (main mix). We re-inject it
    // at blepInput (post-effects) so it bypasses the sidechain compressor — otherwise
    // the kick would duck itself (the compressor detects the kick AND ducks its own input).
    try {
      const postFx = getPostEffectsInput();
      if (postFx) {
        const postFxNative = getNativeAudioNode(postFx);
        if (postFxNative) outputGain.connect(postFxNative);
      } else {
        // Fallback: route to masterEffectsInput (kick will be ducked, but at least audible)
        const masterIn = getNativeAudioNode(this.masterEffectsInput);
        if (masterIn) outputGain.connect(masterIn);
      }
    } catch {
      const masterIn = getNativeAudioNode(this.masterEffectsInput);
      if (masterIn) outputGain.connect(masterIn);
    }

    this.sidechainTaps.set(channelIndex, { slotIndex: freeSlot, outputGain, worklet: workletNode });
    console.log(`[ChannelRoutedEffects] Sidechain tap: slot ${freeSlot} → ch${channelIndex + 1} (routed back to mix)`);
    this._askOwnSlot(channelIndex);
    return true;
  }

  /**
   * Key tap for an engine without isolation slots (Hippel/TFMX, Sonix,
   * Cinter4, SunTronic): the channel's dub-send output is a COPY of it, which
   * is all a sidechain key needs. The channel stays in the main mix, so the
   * compressor ducks it too; its attack lets the hit's transient through.
   */
  private _allocateSidechainCopyTap(channelIndex: number, engine: IsolationCapableEngine): boolean {
    if (engine.supportsDubSends?.() === false) return false;
    const workletNode = engine.getWorkletNode();
    const audioContext = engine.getAudioContext();
    if (!workletNode || !audioContext) return false;
    if (dubOutputBaseOf(workletNode) + channelIndex >= workletNode.numberOfOutputs) return false;

    const outputGain = audioContext.createGain();
    try {
      workletNode.connect(outputGain, dubOutputBaseOf(workletNode) + channelIndex);
    } catch (e) {
      console.warn('[ChannelRoutedEffects] Sidechain copy tap connect failed:', e);
      return false;
    }
    workletNode.port.postMessage(dubChannelMessage('dubChannelEnable', channelIndex));
    for (const node of this.sidechainConsumers.get(channelIndex) ?? []) {
      try { outputGain.connect(node); } catch { /* */ }
    }
    this.sidechainTaps.set(channelIndex, { slotIndex: -1, outputGain, worklet: workletNode });
    console.log(`[ChannelRoutedEffects] Sidechain key: ch${channelIndex + 1} copy output ${dubOutputBaseOf(workletNode) + channelIndex}`);
    return true;
  }

  // ── Per-channel dub bus wiring ──────────────────────────────────

  /**
   * Allocate 32 per-channel GainNodes and wire them into the DubBus input.
   * Called once by DubDeckStrip on mount, after ensureDrumPadEngine() has
   * constructed the DubBus. Idempotent — repeat calls with the same
   * dubBusInput are no-ops; a different dubBusInput tears down the old wiring
   * first.
   *
   * The GainNodes exist independently of any engine. setChannelDubSend uses
   * `dubBusInput.context` to stay in the correct audio graph.
   */
  setupDubBusWiring(dubBusInput: AudioNode, dubBus?: import('../dub/DubBus').DubBus): void {
    if (this.dubBusInput === dubBusInput) return;
    if (this.dubBusInput) this._teardownDubWiring();

    this.dubBusInput = dubBusInput;
    const ctx = dubBusInput.context as AudioContext;
    const drySpringBus = dubBus?.drySpringBusNode ?? null;

    // Seed the sends from the store, the same way the per-channel filter and
    // reverb settings below are seeded.
    //
    // These gains used to be created at 0 and written ONLY by a live
    // `setChannelDubSend`. Every path that rebuilds the wiring — a song load,
    // a bus recreate, a crash-recovery restore — therefore produced a graph
    // where the store held the sends, the worklet rendered its dub slots,
    // DubBus listed the channel taps, the deck drew the faders up, and the
    // gain between them was zero. Measured 2026-09-23 after a reload and
    // restore: `busInput` 0.00000 with four sends at 0.77-0.84 and
    // `activeDubSlots: 4`; re-writing the same values the store already held
    // took it to 0.04716. Every colour move was processing silence.
    let bleedChannels = 0;
    while (bleedChannels < MAX_DUB_CHANNELS && this.bleedsInto(bleedChannels)) bleedChannels++;
    const seeded = storedDubSendGains(
      (getMixerStoreRefOrNull()?.getState() as { channels?: MixerChannelState[] } | undefined)?.channels,
      MAX_DUB_CHANNELS,
      bleedChannels,
    );

    // Build only the channels that sound now; the rest are built when their
    // send first opens (_ensureDubChannel). All 32 used to be built up front
    // - 32 gains and 32 per-channel FX chains, about 200 nodes, processed
    // every quantum on a 7-channel song.
    this.drySpringBus = drySpringBus;
    this.dubBus = dubBus ?? null;
    { const { kind, value } = this.getEffectiveChannelShape(0); this.dubBus?.setWholeMixShape(kind, value); }
    if (this.dubBus) this.dubBus.onWholeMixRouteChanged = () => { const fx = this.getPerChannelFx(0); if (fx) this.seedPerChannelFx(0, fx); };
    const seedFrom = ctx.currentTime;
    for (let ch = 0; ch < MAX_DUB_CHANNELS; ch++) {
      const target = seeded[ch] ?? 0;
      if (target <= 0) continue;
      const g = this._ensureDubChannel(ch);
      if (!g) continue;
      // Open from silence, never as a step — see DUB_SEND_SEED_RAMP_SEC.
      try {
        g.gain.setValueAtTime(0, seedFrom);
        g.gain.linearRampToValueAtTime(target, seedFrom + DUB_SEND_SEED_RAMP_SEC);
      } catch { g.gain.value = target; }
      this.channelDubSendValues[ch] = Math.max(0, Math.min(1,
        (getMixerStoreRefOrNull()?.getState() as { channels?: MixerChannelState[] } | undefined)?.channels?.[ch]?.dubSend ?? 0));
    }
    console.log(`[ChannelRoutedEffects] Dub bus wiring ready (${this.perChannelFx.size || this.channelDubGains.filter(Boolean).length} of ${MAX_DUB_CHANNELS} per-channel chains built → dubBusInput)`);
  }

  /**
   * The channel's send gain, built on first need together with its FX chain
   * (seeded from the mixer store's per-channel settings). Null before the
   * dub wiring exists.
   */
  private _ensureDubChannel(ch: number): GainNode | null {
    const existing = this.channelDubGains[ch];
    if (existing) return existing;
    const busInput = this.dubBusInput;
    if (!busInput || ch < 0 || ch >= MAX_DUB_CHANNELS) return null;
    const ctx = busInput.context as AudioContext;
    const g = ctx.createGain();
    g.gain.value = 0;
    if (this.drySpringBus) {
      const fx = new PerChannelDubFx(ctx, busInput, this.drySpringBus);
      g.connect(fx.input);
      this.perChannelFx.set(ch, fx);
      this.seedPerChannelFx(ch, fx);
    } else {
      g.connect(busInput);
    }
    this.channelDubGains[ch] = g;
    return g;
  }

  // ── Sound-shaping slot ────────────────────────────────────────────
  //
  // The slot lives in the mixer store, and only there: the strip control and
  // a channelShape move both turn it through setChannelDubShape, which calls
  // applyChannelShape here.

  /** What the channel's slot is now (the mixer store). */
  getEffectiveChannelShape(ch: number): { kind: ChannelShapeKind; value: number } {
    const chState = (getMixerStoreRefOrNull()?.getState() as { channels?: MixerChannelState[] } | undefined)?.channels?.[ch];
    return { kind: chState?.dubShape ?? 'off', value: chState?.dubShapeValue ?? 0 };
  }

  /**
   * Apply the slot to the channel's chain. A shape on a channel whose send has
   * not opened yet builds the chain (it applies the slot itself), so the shape
   * lands; Off on an unbuilt channel builds nothing.
   */
  applyChannelShape(ch: number): void {
    // The whole mix follows strip 1 when the engine gives no per-channel audio.
    if (ch === 0) { const { kind, value } = this.getEffectiveChannelShape(0); this.dubBus?.setWholeMixShape(kind, value); }
    void this._syncShapeInsert(ch);
    this._shapeStripMix(ch);
    const fx = this.getPerChannelFx(ch);
    if (fx) this._applyShapeTo(ch, fx);
    else if (this.getEffectiveChannelShape(ch).kind !== 'off') this._ensureDubChannel(ch);
  }

  /**
   * Put a channel chain at the store's settings: reverb, sweep and shape.
   * Our own chains call it when built (survives song reload / bus recreate);
   * the SID per-voice chains DubBus builds call it when registered, or they
   * start at zero and never hear the deck.
   */
  seedPerChannelFx(ch: number, fx: import('../dub/PerChannelDubFx').PerChannelDubFx): void {
    try {
      const mixer = getMixerStoreRefOrNull();
      const chState = (mixer?.getState() as { channels?: MixerChannelState[] } | undefined)?.channels?.[ch];
      if (chState) {
        fx.setReverbSend(chState.dubReverbSend ?? 0);
        fx.setSweepAmount(chState.dubSweepAmount ?? 0);
        fx.setSweepRate(chState.dubSweepRateHz ?? 0.8);
        fx.setSweepDepth(chState.dubSweepDepthMs ?? 8);
        fx.setSweepFeedback(chState.dubSweepFeedback ?? 0.5);
      }
    } catch { /* ok — store may not be ready on first init */ }
    this._applyShapeTo(ch, fx);
  }

  private _applyShapeTo(ch: number, fx: import('../dub/PerChannelDubFx').PerChannelDubFx): void {
    const { kind, value } = this.getEffectiveChannelShape(ch);
    // The slot this send is taken from has shaped the samples already; the channel's synths come from its strip.
    if (fx !== this.perChannelFx.get(ch)) { fx.setShape(kind, value); return; } // a chain on the bus: no strip send
    const inSlot = this.dubSendFeeds.get(ch) === 'slot';
    fx.setShape(inSlot ? 'off' : kind, inSlot ? 0 : value);
    this._shapeStripSend(ch, inSlot ? kind : 'off', value);
  }

  /** Shape what the channel strip adds to the send; Off takes the stage out again. */
  private _shapeStripSend(ch: number, kind: ChannelShapeKind, value: number): void {
    const gain = this.channelDubGains[ch];
    const built = this.stripShapes.get(ch);
    if (built && (kind === 'off' || !gain)) {
      this.stripShapes.delete(ch);
      const free = () => { built.stage.dispose(); built.input.disconnect(); built.out.disconnect(); };
      if (gain && this.dubSendFeeds.has(ch)) void this._tapStrip(ch, gain).then(free);
      else free();
    } else if (built) {
      built.stage.set(kind, value);
    } else if (gain && kind !== 'off') {
      const input = gain.context.createGain();
      const out = gain.context.createGain();
      const stage = new ChannelShapeStage(gain.context, input, out, out.gain);
      out.connect(gain);
      stage.set(kind, value);
      this.stripShapes.set(ch, { input, out, stage });
      void this._tapStrip(ch, input);
    }
  }

  /** Shape the channel's synths in the main mix. They play into the strip, which no engine slot carries. */
  private _shapeStripMix(ch: number): void {
    const { kind, value } = this.getEffectiveChannelShape(ch);
    let built = this.stripMixShapes.get(ch);
    if (!built) {
      const ctx = kind === 'off' ? undefined : getNativeAudioNode(this.masterEffectsInput)?.context;
      if (!ctx) return;
      const input = ctx.createGain();
      const output = ctx.createGain();
      built = { input, output, stage: new ChannelShapeStage(ctx, input, output, output.gain) };
      this.stripMixShapes.set(ch, built);
      void this._insertInStrip(ch, built);
    }
    built.stage.set(kind, value);
    if (kind !== 'off') return;
    // Out of the strip once the stage has faded to the plain sound, unless a shape came back meanwhile.
    const fading = built;
    setTimeout(() => {
      if (this.stripMixShapes.get(ch) === fading && this.getEffectiveChannelShape(ch).kind === 'off') this._dropStripMixShape(ch);
    }, STRIP_SHAPE_FADE_MS);
  }

  private _dropStripMixShape(ch: number): void {
    const built = this.stripMixShapes.get(ch);
    if (!built) return;
    this.stripMixShapes.delete(ch);
    void this._insertInStrip(ch, null).then(() => { built.stage.dispose(); built.input.disconnect(); built.output.disconnect(); });
  }

  /** Put the shape between the channel's Tone strip and the mix, or take it out with null (setChannelStripInsert). */
  private async _insertInStrip(ch: number, insert: { input: GainNode; output: GainNode } | null): Promise<void> {
    try {
      const { getToneEngine } = await loadToneEngine();
      getToneEngine().setChannelStripInsert(ch, insert);
    } catch { /* engine not ready */ }
  }

  /** Get the per-channel effect chain for a tracker channel. */
  getPerChannelFx(ch: number): import('../dub/PerChannelDubFx').PerChannelDubFx | null {
    // SID mode: the voice's chain lives on the bus (registerSidVoiceTaps), and
    // the deck's shape / reverb / sweep must reach it, not a chain with no input.
    // Whole-mix engines: strip 1's reverb, sweep and shape drive the one whole-mix chain.
    return this.dubBus?.getSidPerChannelFx(ch)
      ?? (ch === 0 ? this.dubBus?.getWholeMixFx() : null) ?? this.perChannelFx.get(ch) ?? null;
  }

  // ── A channel's own slot ──────────────────────────────────────────
  //
  // A channel leaves the main mix through ONE slot, and everything that takes the whole channel (sidechain key, shape,
  // dub send) hangs on it. Each used to take a slot or an engine output of its own, past the inserts and in place of
  // the instrument slots: the effects were not heard there, or the channel played twice.

  private _ownSlotOf(ch: number): IsolationSlot | null {
    return this.slots.find(s => s && s.channels.length === 1 && s.channels[0] === ch) ?? null;
  }

  /** A key tap, shape insert or open dub send takes the whole channel, instruments with effects included. */
  holdsWholeChannel(ch: number): boolean {
    return this.sidechainTaps.has(ch) || this.shapeInserts.has(ch) || this.dubSendFeeds.has(ch);
  }

  private _hasInstrumentEffects(ch: number): boolean {
    return this.slottedInstruments.some(g => (g.channelMask & (1 << ch)) !== 0);
  }

  /**
   * Channels that need a slot of their own even without inserts: two of key and shape together, or either one on a
   * channel where an instrument with effects plays. `sends` adds the open dub sends of such channels.
   * `shared`: channels in a slot with others, where a shape has no place.
   */
  private _ownSlotChannels(effects: Iterable<EffectConfig[]>, sends: boolean, shared: ReadonlySet<number>): Set<number> {
    const keyed = new Set(this.sidechainConsumers.keys());
    for (const config of [...effects].flat()) {
      const source = Number(config.sidechainSource ?? config.parameters?.sidechainSource ?? -1);
      if (config.enabled && Number.isInteger(source) && source >= 0) keyed.add(source);
    }
    const own = new Set<number>();
    for (let ch = 0; ch < MAX_DUB_CHANNELS; ch++) {
      const shaped = this.getEffectiveChannelShape(ch).kind !== 'off';
      const uses = Number(keyed.has(ch)) + Number(shaped);
      if (uses === 2 || (shaped && shared.has(ch)) || (this._hasInstrumentEffects(ch) && (uses > 0 || (sends && this.channelDubSendValues[ch] > 0)))) own.add(ch);
    }
    return own;
  }

  /** A key, shape or send was turned on while the song plays: rebuild once if the channel now needs its own slot. */
  private _askOwnSlot(ch: number): void {
    const shared = new Set((this.getSlotForChannel(ch)?.channels.length ?? 0) > 1 ? [ch] : []);
    if (this.ownChannels.has(ch) || this._ownSlotOf(ch) || !this._ownSlotChannels([], true, shared).has(ch)) return;
    this.ownChannels = new Set([...this.ownChannels, ch]);
    scheduleWasmEffectRebuild();
  }

  /** One message naming the channels that found no free output, each channel once per song. */
  private _tellWithoutOutput(channels: readonly number[], what: 'effects' | 'send' | 'shape' = 'effects'): void {
    const fresh = channels.filter(ch => !this.toldWithoutOutput.has(`${what} ${ch}`)).sort((a, b) => a - b);
    if (fresh.length === 0) return;
    for (const ch of fresh) this.toldWithoutOutput.add(`${what} ${ch}`);
    const names = fresh.map(ch => ch + 1).join(', ');
    const result = {
      effects: `some effects are not heard on channel ${names}`,
      send: `the dub send leaves out the instrument effects on channel ${names}`,
      shape: `the dub shape is heard only in the dub send on channel ${names}`,
    }[what];
    notify.warning(`The player of this song has no free output left, so ${result}.`);
  }

  /** Shaped channels that got neither a slot of their own nor an insert at the last rebuild. */
  private _tellShapesOnSend(): void {
    const channels = (getMixerStoreRefOrNull()?.getState() as { channels?: MixerChannelState[] } | undefined)?.channels ?? [];
    this._tellWithoutOutput(channels.slice(0, MAX_DUB_CHANNELS).flatMap((c, ch) =>
      (c.dubShape ?? 'off') !== 'off' && !this.shapeInserts.has(ch) && !this._ownSlotOf(ch)?.shapeStage ? [ch] : []), 'shape');
  }

  /**
   * Connect a channel's dub send. A channel with its own slot sends what a synth channel's strip sends: the sound
   * behind its inserts and instrument effects. Any other channel is dry in its slot too, so the engine's copy is right.
   */
  private _feedDubSend(ch: number, gain: GainNode, worklet: AudioWorkletNode): boolean {
    const output = dubOutputBaseOf(worklet) + ch;
    const slot = this._ownSlotOf(ch);
    const was = this.dubSendFeeds.get(ch);
    try { worklet.disconnect(gain, output); } catch { /* not connected */ }
    if (slot) {
      if (!slot.sendOut) {
        slot.sendOut = slot.outputGain.context.createGain();
        connectAudio(slot.sendPoint, slot.sendOut);
      }
      slot.sendOut.connect(gain);
      // The engine need not render the channel a second time, unless a sidechain key listens to that copy.
      if (was !== 'slot' && !this._keyedOnCopy(ch)) worklet.port.postMessage(dubChannelMessage('dubChannelDisable', ch));
    } else {
      if (output >= worklet.numberOfOutputs) return false;
      worklet.port.postMessage(dubChannelMessage('dubChannelEnable', ch));
      worklet.connect(gain, output);
    }
    this.dubSendFeeds.set(ch, slot ? 'slot' : 'worklet');
    this._reshapeSend(ch);
    return true;
  }

  private _keyedOnCopy(ch: number): boolean {
    const tap = this.sidechainTaps.get(ch);
    return !!tap?.worklet && tap.slotIndex < 0;
  }

  /** The slots changed: move the sends whose channel got or lost its own slot. */
  private _refeedDubSends(worklet: AudioWorkletNode): void {
    for (const [ch, feed] of [...this.dubSendFeeds]) {
      const gain = this.channelDubGains[ch];
      if (!gain || (feed === 'worklet' && !this._ownSlotOf(ch))) continue;
      try { this._feedDubSend(ch, gain, worklet); } catch (e) { console.warn(`[ChannelRoutedEffects] ch${ch + 1} dub send reconnect failed:`, e); }
    }
  }

  private _reshapeSend(ch: number): void {
    const fx = this.perChannelFx.get(ch);
    if (fx) this._applyShapeTo(ch, fx);
  }

  // ── Shape slot as a channel insert ────────────────────────────────

  /**
   * A tap or shape insert plays its whole channel, so the instrument slots leave that channel to it:
   * rendered by both, the instrument would leave the main mix twice. The next rebuild gives such a channel a slot of
   * its own that the instrument slot plays into (ownSlotChannels).
   */
  private _fitInstrumentSlots(engine: Pick<IsolationCapableEngine, 'updateIsolationMask'>, joining?: number): void {
    let taken = joining === undefined ? 0 : 1 << joining;
    for (const [ch, tap] of this.sidechainTaps) if (tap.slotIndex >= 0) taken |= 1 << ch;
    for (const ch of this.shapeInserts.keys()) taken |= 1 << ch;
    for (const slot of this.slots) {
      if (!slot?.instruments) continue;
      const mask = slot.plannedMask & ~taken;
      if (mask === slot.channelMask) continue;
      slot.channelMask = mask;
      engine.updateIsolationMask?.(slot.slotIndex, mask);
    }
  }

  private _releaseShapeInsert(ch: number, engine?: Pick<IsolationCapableEngine, 'removeIsolation' | 'updateIsolationMask'>): void {
    const ins = this.shapeInserts.get(ch);
    if (!ins) return;
    this.shapeInserts.delete(ch);
    try { ins.worklet.disconnect(ins.tap, ins.slotIndex + 1); } catch { /* ok */ }
    ins.stage.dispose();
    try { ins.tap.disconnect(); } catch { /* ok */ }
    try { ins.out.disconnect(); } catch { /* ok */ }
    engine?.removeIsolation(ins.slotIndex);
    if (engine) this._fitInstrumentSlots(engine);
  }

  /** Put the channel's insert at the store's shape: built for a kind, released for Off (bypass). */
  private async _syncShapeInsert(ch: number, engine?: IsolationCapableEngine): Promise<void> {
    const { kind, value } = this.getEffectiveChannelShape(ch);
    // A channel alone in a mixer-insert slot gets the shape at the head of that slot (the owner's MOD case: every strip had inserts, so no channel got a shape insert).
    const own = this.slots.find(s => s?.shapeStage && s.channels[0] === ch);
    if (own?.shapeStage) { own.shapeStage.set(kind, value); return; }
    if (kind === 'off' && !this.shapeInserts.has(ch)) return;
    if (kind !== 'off' && _playingIsolationEngine?.switchForIsolation?.()) return; // the new engine's rebuild lands here again
    if (!engine) engine = (await getActiveIsolationEngine()) ?? undefined;
    const ins = this.shapeInserts.get(ch); // re-read: another sync may have run during the await
    if (ins) {
      if (kind === 'off') {
        this._releaseShapeInsert(ch, engine);
        // A key that listened to the insert needs its channel from somewhere else.
        const key = this.sidechainTaps.get(ch);
        if (key?.source === ins.tap) {
          key.outputGain.disconnect();
          this.sidechainTaps.delete(ch);
          await this._allocateSidechainSlot(ch, engine);
        }
      }
      else ins.stage.set(kind, value);
      return;
    }
    if (kind === 'off' || !engine?.isAvailable()) return;
    // shortcut: engines with no isolation slots (SunTronic...) cannot take the channel out of the mix, so the slot stays on the send there; upgrade with a slot-capable worklet.
    if (engine.supportsIsolationSlots?.() === false) return;
    // A channel another slot already isolates (mixer inserts, a sidechain key) keeps the shape on its send: a second slot
    // would bring it back twice. A keyed channel gets its own slot, with the shape in it, from the rebuild asked for here.
    this._askOwnSlot(ch);
    if (this.sidechainTaps.has(ch) || this.slots.some(s => s?.channels.includes(ch))) return;
    const worklet = engine.getWorkletNode();
    const ctx = engine.getAudioContext();
    const masterIn = getNativeAudioNode(this.masterEffectsInput);
    if (!worklet || !ctx || !masterIn) return;
    const used = new Set<number>();
    for (const s of this.slots) if (s) used.add(s.slotIndex);
    for (const t of this.sidechainTaps.values()) used.add(t.slotIndex);
    for (const i of this.shapeInserts.values()) used.add(i.slotIndex);
    let slotIndex = -1;
    for (let i = 0; i < (engine.maxIsolationSlots?.() ?? DEFAULT_ISOLATION_SLOTS); i++) if (!used.has(i)) { slotIndex = i; break; }
    if (slotIndex < 0) { console.warn(`[ChannelRoutedEffects] No free isolation slot for ch${ch + 1}'s shape insert; it stays on the send`); this._tellWithoutOutput([ch], 'shape'); return; }
    const tap = ctx.createGain();
    const out = ctx.createGain();
    const stage = new ChannelShapeStage(ctx, tap, out, out.gain);
    this._fitInstrumentSlots(engine, ch);
    engine.addIsolation(slotIndex, 1 << ch);
    try {
      worklet.connect(tap, slotIndex + 1);
      out.connect(masterIn);
    } catch (e) {
      console.warn(`[ChannelRoutedEffects] ch${ch + 1} shape insert connect failed:`, e);
      engine.removeIsolation(slotIndex);
      stage.dispose();
      try { tap.disconnect(); out.disconnect(); } catch { /* ok */ }
      return;
    }
    stage.set(kind, value);
    this.shapeInserts.set(ch, { slotIndex, tap, stage, out, worklet });
  }

  /** Every channel whose store shape is not Off gets its insert (after a rebuild freed the slots). */
  private async _syncAllShapeInserts(engine?: IsolationCapableEngine): Promise<void> {
    const channels = (getMixerStoreRefOrNull()?.getState() as { channels?: MixerChannelState[] } | undefined)?.channels ?? [];
    for (let ch = 0; ch < Math.min(channels.length, MAX_DUB_CHANNELS); ch++) {
      this._shapeStripMix(ch);
      if ((channels[ch]?.dubShape ?? 'off') !== 'off') await this._syncShapeInsert(ch, engine);
    }
  }

  private _teardownDubWiring(): void {
    for (const fx of this.perChannelFx.values()) { try { fx.dispose(); } catch { /* ok */ } }
    this.perChannelFx.clear();
    for (let ch = 0; ch < MAX_DUB_CHANNELS; ch++) {
      const g = this.channelDubGains[ch];
      if (g) {
        void this._tapStrip(ch, null);
        try { g.disconnect(); } catch { /* ok */ }
      }
      this.channelDubGains[ch] = null;
    }
    this.dubLifecycle.clear();
    this.dubSendFeeds.clear();
    for (const ch of [...this.stripShapes.keys()]) this._shapeStripSend(ch, 'off', 0);
    for (const slot of this.slots) if (slot?.sendOut) { slot.sendOut.disconnect(); }
    this.channelDubPendingActivation.clear();
    this.channelDubRetried.clear();
    this.dubBusInput = null;
    this.drySpringBus = null;
    this.dubBus = null;
  }

  /**
   * Set the dub-send level for tracker channel `ch`. Lazy activation: on first
   * non-zero call, asks the active isolation engine to start rendering this
   * channel into output[DUB_OUTPUT_BASE + ch], connects that output to the
   * per-channel GainNode, and registers the gain with DubBus so
   * openChannelTap (echoThrow) can address it. On return to zero, asks the
   * worklet to stop rendering + disconnects.
   *
   * Graceful fallback: if setupDubBusWiring hasn't run yet, or no isolation
   * engine is active, the call warns and returns — the UI knob continues to
   * move but no audio flows. Re-hydrated via rebuildDubConnections() when an
   * engine becomes available or restarts.
   */
  setChannelDubSend(channelIndex: number, amount: number): void {
    if (channelIndex < 0 || channelIndex >= MAX_DUB_CHANNELS) return;
    this.channelDubSendValues[channelIndex] = Math.max(0, Math.min(1, amount));
    this._applyDubSend(channelIndex);
  }

  /** Put the channel's tap at its effective send: gain, baseline and worklet slot. */
  private _applyDubSend(channelIndex: number): void {
    const effective = this.effectiveDubSendOf(channelIndex);
    const curved = dubSendToGain(effective);

    // Tell the bus where the fader now rests. A throw or solo that releases
    // later restores to this, never to a sampled tap value — sampling picks
    // up other moves' transients and ratchets the tap toward 1.0.
    void import('../dub/DubBus')
      .then(({ getActiveDubBus }) => getActiveDubBus()?.setChannelTapBaseline(channelIndex, curved))
      .catch(() => { /* bus not built yet — registration carries the baseline */ });

    if (!this.dubBusInput) {
      console.warn('[ChannelRoutedEffects] setChannelDubSend: dub wiring not set up — caller should invoke setupDubBusWiring first');
      return;
    }
    // A closed send on a channel never built has nothing to close.
    const gain = effective > 0 ? this._ensureDubChannel(channelIndex) : this.channelDubGains[channelIndex];
    if (!gain) return;

    // Always ramp the gain value — works even before the engine is available.
    const ctx = this.dubBusInput.context as AudioContext;
    const now = ctx.currentTime;
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(curved, now + DUB_SEND_RAMP_SEC);
    } catch (e) {
      console.warn('[ChannelRoutedEffects] setChannelDubSend ramp failed:', e);
    }

    // Lazy activation / deactivation of the worklet render path.
    //
    // Record the intent first and synchronously, so a transition already in
    // flight sees it when it lands. Then dispatch only when nothing is in
    // flight: the running transition reconciles against the recorded intent
    // itself when it finishes, and starting a second one alongside it is how
    // a channel ends up half-activated.
    const shouldBeActive = effective > 0;
    if (shouldBeActive && !this.dubLifecycle.isDesired(channelIndex)) this.channelDubRetried.delete(channelIndex);
    if (!shouldBeActive) {
      // A deferred activation is an intent too — cancel it, or the 500 ms
      // retry re-opens a send the user has already closed.
      this.channelDubPendingActivation.delete(channelIndex);
    }
    this._runDubAction(channelIndex, this.dubLifecycle.setDesired(channelIndex, shouldBeActive));
  }

  /**
   * Carry out whatever the lifecycle says is outstanding.
   *
   * Called after every intent change and at the end of every transition, so
   * a request that arrived mid-flight is honoured as soon as the path is
   * clear instead of being lost.
   */
  private _runDubAction(channelIndex: number, action: DubChannelAction): void {
    if (action === 'activate') void this._activateDubChannel(channelIndex);
    else if (action === 'deactivate') void this._deactivateDubChannel(channelIndex);
  }

  private async _activateDubChannel(channelIndex: number): Promise<void> {
    const gain = this.channelDubGains[channelIndex];
    if (!gain) return;
    this.dubLifecycle.begin(channelIndex);
    let outcome: DubActivation = 'cancelled';
    try {
      outcome = await this._activateDubChannelInner(channelIndex, gain);
    } finally {
      if (outcome === 'unavailable' || outcome === 'fallback') {
        // No path yet. Park rather than reconcile: reconciling a failed
        // activation answers 'activate' again at once, a retry loop per
        // channel (see DubChannelLifecycle.park). rebuildDubConnections
        // wires parked channels when an engine attaches.
        this.dubLifecycle.park(channelIndex);
        if (outcome === 'unavailable') this._scheduleDubRetry(channelIndex);
      } else {
        // The send may have closed while we were awaiting. Whoever finishes
        // last owns the reconciliation.
        this._runDubAction(channelIndex, this.dubLifecycle.finish(channelIndex, outcome === 'wired'));
      }
    }
  }

  /** One retry, 500 ms on, per parked request — the engine may still be initialising. */
  private _scheduleDubRetry(channelIndex: number): void {
    if (this.channelDubPendingActivation.has(channelIndex) || this.channelDubRetried.has(channelIndex)) return;
    this.channelDubPendingActivation.add(channelIndex);
    setTimeout(() => {
      if (!this.channelDubPendingActivation.delete(channelIndex)) return;
      this.channelDubRetried.add(channelIndex);
      if (this.dubLifecycle.isParked(channelIndex)) {
        this._runDubAction(channelIndex, this.dubLifecycle.unpark(channelIndex));
      }
    }, 500);
  }

  private async _activateDubChannelInner(channelIndex: number, gain: GainNode): Promise<DubActivation> {
    const engine = await getActiveIsolationEngine();
    // The user let go of the throw while we were resolving the engine. Do not
    // spin up a slot for a send that is already closed.
    if (!this.dubLifecycle.isDesired(channelIndex)) return 'cancelled';
    if (!engine?.isAvailable() || !engine.getWorkletNode() || engine.supportsDubSends?.() === false) {
      // An engine that will never expose per-channel outputs leaves the send
      // to the shared whole-mix tap; nothing to retry.
      try {
        const { getActiveDubBus } = await import('../dub/DubBus');
        if (getActiveDubBus()?.hasUsableWholeMixFallback()) {
          return 'fallback';
        }
      } catch { /* ok */ }
      return 'unavailable';
    }
    const worklet = engine.getWorkletNode()!;
    if (!this.dubLifecycle.isDesired(channelIndex)) return 'cancelled';

    // Engines declare only the dub outputs their voices can fill (each costs
    // audio-thread time, connected or not); a channel beyond them has no send.
    try {
      if (!this._feedDubSend(channelIndex, gain, worklet)) return 'unavailable';
    } catch (e) {
      console.warn(`[ChannelRoutedEffects] Failed to connect worklet output ${dubOutputBaseOf(worklet) + channelIndex}:`, e);
      return 'unavailable';
    }
    this._askOwnSlot(channelIndex);
    this.channelDubPendingActivation.delete(channelIndex);
    // The channel's synths play into its Tone strip, not the engine's dub
    // output: feed the strip in as well, or a synth channel sends silence.
    await this._tapStrip(channelIndex, this.stripShapes.get(channelIndex)?.input ?? gain);

    // Register with DubBus so echoThrow can find the tap — with the fader's
    // gain as the baseline, so a release lands on the fader, not on
    // whatever the node reads at the time.
    try {
      const { getDrumPadEngine } = await import('../../hooks/drumpad/useMIDIPadRouting');
      const bus = getDrumPadEngine()?.getDubBus();
      bus?.registerChannelTap(channelIndex, gain, dubSendToGain(this.effectiveDubSendOf(channelIndex)));
    } catch { /* DubBus not available */ }
    this.channelDubRetried.delete(channelIndex);
    console.log(`[ChannelRoutedEffects] Dub channel ${channelIndex} activated`);
    return 'wired';
  }

  /** Send the channel's Tone strip into its dub send too, or stop with null (setChannelStripDubTap). */
  private async _tapStrip(channelIndex: number, gain: GainNode | null): Promise<void> {
    try {
      const { getToneEngine } = await loadToneEngine();
      getToneEngine().setChannelStripDubTap(channelIndex, gain);
    } catch { /* engine not ready */ }
  }

  private async _deactivateDubChannel(channelIndex: number): Promise<void> {
    const gain = this.channelDubGains[channelIndex];
    if (!gain) return;
    this.dubLifecycle.begin(channelIndex);
    try {
      await this._deactivateDubChannelInner(channelIndex, gain);
    } finally {
      this._runDubAction(channelIndex, this.dubLifecycle.finish(channelIndex, false));
    }
  }

  private async _deactivateDubChannelInner(channelIndex: number, gain: GainNode): Promise<void> {
    this.channelDubPendingActivation.delete(channelIndex);
    const engine = await getActiveIsolationEngine();

    // Wait for the send's own 20ms ramp to land before cutting the wire.
    //
    // `setChannelDubSend` ramps the gain down over DUB_SEND_RAMP_SEC and then
    // dispatches this, which only had an `await import()` microtask in front of
    // it — effectively zero delay. So the worklet disconnect happened while the
    // gain was still near its OLD value: a hard cut on the dub path every time
    // a send fader crossed zero. Reported 2026-09-21 as choppy, cut-out audio.
    await new Promise<void>((r) => setTimeout(r, Math.ceil(DUB_SEND_RAMP_SEC * 1000) + 5));

    // The send may have been re-opened while we waited; the lifecycle is the
    // authority on what was actually wanted, so do not tear down against it.
    if (this.dubLifecycle.isDesired(channelIndex)) return;

    const worklet = engine?.getWorkletNode();
    if (worklet) {
      // A sidechain key tapping this channel's copy output keeps it running.
      if (!this._keyedOnCopy(channelIndex)) {
        worklet.port.postMessage(dubChannelMessage('dubChannelDisable', channelIndex));
      }
      try { worklet.disconnect(gain, dubOutputBaseOf(worklet) + channelIndex); } catch { /* ok */ }
    }
    try { this._ownSlotOf(channelIndex)?.sendOut?.disconnect(gain); } catch { /* ok */ }
    this.dubSendFeeds.delete(channelIndex);
    this._shapeStripSend(channelIndex, 'off', 0);
    await this._tapStrip(channelIndex, null);

    try {
      const { getDrumPadEngine } = await import('../../hooks/drumpad/useMIDIPadRouting');
      const bus = getDrumPadEngine()?.getDubBus();
      bus?.unregisterChannelTap(channelIndex);
    } catch { /* ok */ }
  }

  /**
   * Re-establish worklet→gain connections for every active dub channel.
   * Called after a new song loads (engine's worklet is reused but its play()
   * path resets module state). The GainNodes + send values are preserved, so
   * the effect is just re-firing dubChannelEnable + reconnect.
   */
  async rebuildDubConnections(): Promise<void> {
    if (!this.dubBusInput) return;

    // Drop what we believe the worklet has enabled, BEFORE anything can return
    // early.
    //
    // `dubLifecycle.active` describes state that lives in the WORKLET, and the
    // worklet's enable set does not survive the rebuild this method exists to
    // answer. Keeping the belief made `setDesired(ch, true)` return 'none' for
    // a channel the worklet no longer had enabled, so the enable was never
    // re-posted and that channel's dub send was dead for the rest of the
    // session — the fader moved, the store updated, the send gain ramped, and
    // no audio was ever split out.
    //
    // Measured 2026-09-21 on jennipha.ahx: channels 2 and 3 held sends of 0.5
    // and 0.15 with taps registered, `dubChannelEnabled` false for both, and
    // writing a DIFFERENT value changed nothing. Taking channel 3 to 0 and
    // back to 0.4 brought it straight back — a send transition was the only
    // thing that could reconcile the two.
    //
    // It has to happen before the early returns below, not after them: when no
    // engine is available yet, the stale belief is exactly what would stop the
    // next send write from activating once one appears.
    this.dubLifecycle.clear();

    const engine = await getActiveIsolationEngine();
    if (!engine?.isAvailable()) return;
    const worklet = engine.getWorkletNode();
    if (!worklet) return;

    // Engine is now available — drain the pending-activation set. Channels
    // whose sends are still non-zero will be re-activated below; those that
    // have since been turned off naturally fall out via the continue guard.
    this.channelDubPendingActivation.clear();

    // Take the send values from the MIXER STORE before deciding which channels
    // to reconnect.
    //
    // The loop below skips any channel whose `channelDubSendValues` entry is
    // zero, and that array is the ENGINE's own copy — only written when
    // `setChannelDubSend` is called. The store's values survive a song load and
    // a page reload; this copy does not. So a user whose sends were already up
    // got an engine that believed every send was zero, no channel tap was ever
    // opened, and nothing reached `bus.input` at all.
    //
    // That is invisible for moves which generate their own sound, and fatal for
    // the ones that CAPTURE the bus: reverseEcho, backwardReverb and
    // delayTimeThrow read a ring fed from `bus.input` and got 38400 frames of
    // silence. Reported 2026-09-21 as those three being dead, on every engine.
    try {
      const { useMixerStore } = await import('@stores/useMixerStore');
      const channels = useMixerStore.getState().channels;
      for (let ch = 0; ch < MAX_DUB_CHANNELS; ch++) {
        const stored = channels[ch]?.dubSend ?? 0;
        if (stored > 0 && this.channelDubSendValues[ch] <= 0) {
          this.channelDubSendValues[ch] = Math.max(0, Math.min(1, stored));
        }
        // And the GAIN, not only the bookkeeping. Re-hydrating the values
        // array made the loop below reconnect the channel while the node it
        // reconnected was still at zero — the taps registered, the slots
        // rendered, and nothing reached the bus (2026-09-23).
        const want = dubSendToGain(this.effectiveDubSendOf(ch));
        const g = want > 0 ? this._ensureDubChannel(ch) : this.channelDubGains[ch];
        if (g) {
          if (Math.abs(g.gain.value - want) > 1e-6) {
            // Ramped for the same reason the initial seed is: a rebuild lands
            // while the engine's worklet is restarting.
            const t = (this.dubBusInput!.context as AudioContext).currentTime;
            try {
              g.gain.setValueAtTime(g.gain.value, t);
              g.gain.linearRampToValueAtTime(want, t + DUB_SEND_SEED_RAMP_SEC);
            } catch { g.gain.value = want; }
          }
        }
      }
    } catch { /* store unavailable — fall back to whatever the engine holds */ }

    for (let ch = 0; ch < MAX_DUB_CHANNELS; ch++) {
      if (this.effectiveDubSendOf(ch) <= 0) continue;
      const gain = this._ensureDubChannel(ch);
      if (!gain) continue;
      try {
        if (!this._feedDubSend(ch, gain, worklet)) continue;
        void this._tapStrip(ch, this.stripShapes.get(ch)?.input ?? gain); // a send stored in the song was never opened by hand
        this.dubLifecycle.setDesired(ch, true);
        this.dubLifecycle.finish(ch, true);
        // Re-register with DubBus (channelTaps map is cleared on bus dispose)
        try {
          const { getDrumPadEngine } = await import('../../hooks/drumpad/useMIDIPadRouting');
          getDrumPadEngine()?.getDubBus()?.registerChannelTap(ch, gain, dubSendToGain(this.effectiveDubSendOf(ch)));
        } catch { /* ok */ }
      } catch (e) {
        console.warn(`[ChannelRoutedEffects] rebuildDubConnections: ch${ch} connect failed:`, e);
      }
    }
  }

  // ── Per-channel effect routing ──────────────────────────────────

  /** How rebuild reaches the channel strips (the Tone side, where synths on a channel play). */
  setStripRouter(router: ChannelStripRouter | null): void {
    this.stripRouter = router;
  }

  /**
   * Rebuild per-channel effect routing based on mixer store state.
   * Connects worklet outputs[1..4] → per-channel effect chains → masterEffectsInput.
   *
   * The worklet slot carries the channel's samples only. Synths replacing an
   * instrument play into the channel strip, which already runs the inserts
   * (ChannelEffectsManager), so the strip joins the chain after them, at the
   * first routed master effect: one effect instance processes the channel's
   * samples and synths together, and the inserts never run twice.
   *
   * @param channelEffects Map of channel index → mixer insert effects
   * @param engine The isolation-capable engine to route through (auto-detected if omitted)
   * @param routedEffects Map of channel index → master effects aimed at that channel
   * @param instrumentEffects Effect chains of the Samplers the module player sounds (groupInstrumentEffects)
   */
  async rebuild(
    channelEffects: Map<number, EffectConfig[]>,
    engine?: IsolationCapableEngine,
    routedEffects: ReadonlyMap<number, EffectConfig[]> = new Map(),
    routing?: SlotRouting,
    instrumentEffects: readonly InstrumentEffectGroup[] = [],
  ): Promise<void> {
    // One rebuild at a time. A rebuild is teardown + async effect creation +
    // slot assignment; two interleaved ones each tore down before the other
    // had stored its slots, so the overwritten slots' effects (a GuitarML
    // worklet each) were never disposed.
    const run = this.rebuildQueue.then(() => this.rebuildExclusive(channelEffects, engine, routedEffects, routing, instrumentEffects));
    this.rebuildQueue = run.catch(() => undefined);
    return run;
  }

  /** Tail of the rebuild queue; see rebuild(). */
  private rebuildQueue: Promise<void> = Promise.resolve();

  private async rebuildExclusive(
    channelEffects: Map<number, EffectConfig[]>,
    engine: IsolationCapableEngine | undefined,
    routedEffects: ReadonlyMap<number, EffectConfig[]>,
    routing: SlotRouting | undefined,
    instrumentEffects: readonly InstrumentEffectGroup[],
  ): Promise<void> {
    console.log(`[ChannelRoutedEffects] rebuild() called with ${channelEffects.size} channels:`,
      [...channelEffects.entries()].map(([ch, fx]) => `ch${ch}: ${fx.length} effects (${fx.filter(e=>e.enabled).length} enabled)`));

    // If no engine passed, try to find one
    if (!engine) {
      engine = await getActiveIsolationEngine() ?? undefined;
    }
    if (!engine) { console.warn('[ChannelRoutedEffects] No isolation-capable engine available'); return; }
    if (!engine.isAvailable()) { console.warn('[ChannelRoutedEffects] Engine not available'); return; }

    const workletNode = engine.getWorkletNode();
    if (!workletNode) { console.warn('[ChannelRoutedEffects] No worklet node'); return; }
    if (engine.supportsIsolationSlots?.() === false) {
      console.warn('[ChannelRoutedEffects] Engine has no isolation slots — per-channel effects stay on the master chain');
      return;
    }

    // The same slots for the same worklet: keep the effects. A play (or a
    // stop) destroys the worklet's slot modules, never the effect nodes or
    // their connections, so re-posting the masks is all a play needs. Tearing
    // them down made every play start the channels' effects cold (2026-10-22).
    this.slottedInstruments = engine.supportsInstrumentSlots?.() ? instrumentEffects : [];
    const slotCount = engine.maxIsolationSlots?.() ?? DEFAULT_ISOLATION_SLOTS;
    const effects = [...channelEffects.values(), ...routedEffects.values()];
    const shared = new Set(planIsolationSlots(channelEffects, routedEffects, routing?.routes).flatMap(p => p.channels.length > 1 ? p.channels : []));
    const wanted = this._ownSlotChannels(effects, true, shared);
    const planFor = (own: ReadonlySet<number>) => {
      const channels = planIsolationSlots(channelEffects, routedEffects, routing?.routes, own);
      // Taps and shape inserts on channels outside the plan take free slots after it: leave room for them.
      const outside = [...new Set([...this.sidechainConsumers.keys(), ...this.shapeInserts.keys()])].filter(ch => !channels.some(p => p.channels.includes(ch)));
      return { plan: [...channels, ...planInstrumentSlots(channels, this.slottedInstruments)], capacity: Math.max(slotCount - outside.length, 0), own };
    };
    // An effect in the mix comes before the same effect in a dub send, and before a shape on one of several channels
    // under a master effect: such a channel left without its slot would miss the master effect too.
    let fit = planFor(wanted);
    if (fit.plan.length > fit.capacity) fit = planFor(this._ownSlotChannels(effects, false, shared));
    if (fit.plan.length > fit.capacity) fit = planFor(new Set([...fit.own].filter(ch => !shared.has(ch))));
    const { plan, capacity } = fit;
    this.ownChannels = wanted;
    const left = plan.slice(capacity);
    this.channelsWithoutSlot = left.flatMap(p => p.channels);
    if (left.length > 0) {
      const dropped = left.flatMap(p => p.instruments ? p.instruments.ids.map(id => `instrument ${id}`) : p.channels.map(c => `ch${c + 1}`));
      console.warn(`[ChannelRoutedEffects] Only ${capacity} isolation slots available, no effects, sends or group on ${dropped.join(', ')}`);
    }
    // The pan column says so itself (patternMixFollower).
    const unheard = new Set(left.flatMap(p => p.instruments
      ? Array.from({ length: MAX_DUB_CHANNELS }, (_, ch) => ch).filter(ch => (p.channelMask & p.instruments!.channelMask & (1 << ch)) !== 0)
      : p.route?.pan && p.inserts.length + p.routed.length === 0 ? [] : p.channels));
    this._tellWithoutOutput([...unheard]);
    this._tellWithoutOutput([...wanted].filter(ch => !fit.own.has(ch) && !unheard.has(ch) && this._hasInstrumentEffects(ch) && this.channelDubSendValues[ch] > 0), 'send');
    if (this.reattachSlots(engine, workletNode, plan)) { this._refeedDubSends(workletNode); this._tellShapesOnSend(); return; }

    let slotIdx = 0;
    // Sidechain-keyed effects in the slots, wired once every slot is assigned
    // so their taps take free slots. Built without this, a routed
    // SidechainCompressor ignored its source channel and keyed on the channel
    // it sat on - "routing it to a channel kills it" (2026-09-29).
    const sidechainWiring: Array<{ node: Tone.ToneAudioNode; source: number }> = [];
    // Create every slot's effects BEFORE any channel leaves the main mix.
    // addIsolation mutes the channels in the main module at once; creating
    // the effects after it (WASM effects take a while each) left them silent
    // until their slot was wired, and the old slots were already torn down:
    // every Auto FX toggle cut channels out and back in (crackles,
    // AUTO-FX-TOGGLE-CRACKLE 2026-12-10). The swap below is synchronous.
    const built: Array<{ planned: (typeof plan)[number]; effectNodes: IsolationSlot['effectNodes']; nodeConfigs: EffectConfig[]; insertNodeCount: number; enabledEffects: EffectConfig[] }> = [];
    for (const planned of plan.slice(0, capacity)) {
      const enabledInserts = planned.inserts;
      const enabledEffects = [...planned.inserts, ...planned.routed];

      // Create effect nodes (may be Tone.js or native DevilboxSynth like BuzzmachineSynth)
      const effectNodes: IsolationSlot['effectNodes'] = [];
      const nodeConfigs: EffectConfig[] = [];
      let insertNodeCount = 0;
      for (const [i, config] of enabledEffects.entries()) {
        try {
          // The X/Y effect pad aimed at this channel is a node that already exists, not a registry effect.
          const node = ((config.type as string) === PAD_CHANNEL_EFFECT ? padChannelNode() : await createEffect(config)) as Tone.ToneAudioNode | { input: AudioNode; output: AudioNode; dispose(): void };
          if (node) {
            if (i < enabledInserts.length) insertNodeCount++;
            setEffectWet(node, config.wet / 100);
            effectNodes.push(node);
            nodeConfigs.push(config);
            const source = config.sidechainSource ?? Number(config.parameters?.sidechainSource);
            if ('getSidechainInput' in node && Number.isFinite(source)) {
              sidechainWiring.push({ node: node as Tone.ToneAudioNode, source });
            }
          }
        } catch (e) {
          console.warn(`[ChannelRoutedEffects] Failed to create ${config.type}:`, e);
          tellEffectNotLoaded(config.type);
        }
      }
      if (effectNodes.length > 0 || planned.route || planned.instruments?.gain !== undefined || (!planned.instruments && enabledEffects.length === 0)) built.push({ planned, effectNodes, nodeConfigs, insertNodeCount, enabledEffects });
    }

    // A new module slot parses the worklet's stored song bytes, which lag a live edit by the bridge's debounce: without
    // this the slot missed the very cell that asked for it.
    await (await import('../libopenmpt/OpenMPTEditBridge')).flush();
    // From here to the end of the loop nothing awaits: old slots out, new in.
    this.teardown(engine);
    this.slotsWorklet = workletNode;
    this.slotsEngine = engine;

    const slotOf = new Map<PlannedIsolationSlot, number>();
    for (const { planned, effectNodes, nodeConfigs, insertNodeCount, enabledEffects } of built) {
      const { channelMask, instruments } = planned;
      const channelIndex = planned.channels[0];
      const into = planned.into && slotOf.get(planned.into);
      const label = instruments ? `instrument ${instruments.ids.join('+')}` : `ch${planned.channels.map(c => c + 1).join('+')}`;
      const without = built.flatMap(b => b.planned.into === planned ? b.planned.instruments?.ids ?? [] : []);

      // Tell worklet to create isolation module for this channel
      if (instruments) engine.addIsolation(slotIdx, channelMask, { only: instruments.ids });
      else if (without.length > 0) engine.addIsolation(slotIdx, channelMask, { without });
      else engine.addIsolation(slotIdx, channelMask);

      // Create output gain for this slot
      const audioContext = engine.getAudioContext();
      if (!audioContext) {
        console.warn(`[ChannelRoutedEffects] ${engine.constructor.name} gave no AudioContext - ${label}'s effects are not playing`);
        engine.removeIsolation(slotIdx);
        for (const n of effectNodes) { try { n.dispose(); } catch { /* */ } }
        continue;
      }
      const outputGain = audioContext.createGain();
      outputGain.gain.value = planned.instruments?.gain ?? 1;

      // Connect worklet output[slotIdx+1] → outputGain → effect chain → masterEffectsInput
      const outputIndex = slotIdx + 1;
      try {
        workletNode.connect(outputGain, outputIndex);
        console.log(`[ChannelRoutedEffects] Connected worklet output[${outputIndex}] → outputGain → effects`);
      } catch (e) {
        console.warn(`[ChannelRoutedEffects] Failed to connect worklet output ${outputIndex}:`, e);
        engine.removeIsolation(slotIdx);
        for (const n of effectNodes) { try { n.dispose(); } catch { /* */ } }
        continue;
      }

      // Chain: outputGain → effect1 → effect2 → ... → masterEffectsInput
      // connectAudio bridges Tone.js ↔ native DevilboxSynth (Buzzmachine) nodes
      // addIsolation already took these channels out of the main mix: a chain
      // that fails to wire must hand them back, or they go silent.
      // The routed master effects are wired by the master chain's own graph, so
      // an effect aimed at a channel gets the level calibration and bass lock it
      // gets on the whole mix. Wired by hand they had neither: a SpringReverb at
      // 100 % wet sent the channel's bass into the springs and lost its +4.5 dB
      // ("the channel goes very quiet", MASTER-FX-CHANNEL-TARGET-QUIET).
      const routedNodes = effectNodes.slice(insertNodeCount);
      const graph = routedNodes.length > 0
        ? assembleMasterFxGraph(routedNodes.map((node, i) => ({ node: node as Tone.ToneAudioNode, config: nodeConfigs[insertNodeCount + i] })), 0)
        : null;
      const chain: IsolationSlot['effectNodes'] = [...effectNodes.slice(0, insertNodeCount), ...(graph ? [graph.input] : [])];
      // A slot shared by several channels has no per-channel point: a shaped channel plays into it from its own slot.
      const shapeOut = planned.channels.length === 1 ? audioContext.createGain() : null;
      const shapeStage = shapeOut ? new ChannelShapeStage(audioContext, outputGain, shapeOut, shapeOut.gain) : null;
      if (shapeStage) { const { kind, value } = this.getEffectiveChannelShape(planned.channels[0]); shapeStage.set(kind, value); }
      const { route } = planned;
      const delays: Tone.Delay[] = [];
      const alignBy = (sec: number): Tone.Delay[] => {
        if (sec <= 0) return [];
        const delay = new Tone.Delay({ delayTime: Math.min(sec, MAX_ALIGN_DELAY_SEC), maxDelay: MAX_ALIGN_DELAY_SEC });
        delays.push(delay);
        return [delay];
      };
      const panner = route?.pan ? audioContext.createStereoPanner() : null;
      const separation = panner ? new SongSeparationStage() : null;
      let sleeper: SlotSleeper | undefined;
      let sendPoint: IsolationSlot['sendPoint'] = shapeOut ?? outputGain;
      let exit: GainNode | null = null;
      if (panner) panner.pan.value = this.slotPans.get(channelIndex) ?? 0;
      try {
        const destination = (panner && routing?.pannedInput?.(route!.group))
          || (route && route.group !== null && routing?.groupInput(route.group))
          || (into !== undefined ? this.slots[into]!.outputGain : this.masterEffectsInput);
        const connectPath = (path: Parameters<typeof connectAudio>[0][]): void => {
          for (let i = 0; i < path.length - 1; i++) connectAudio(path[i], path[i + 1]);
        };
        const intoChain = [shapeOut ?? outputGain, ...alignBy(route?.preDelay ?? 0), ...chain];
        connectPath(intoChain);
        exit = instruments || (planned.channels.length === 1 && destination === this.masterEffectsInput) ? audioContext.createGain() : null;
        // The master effect graph is already wired from its input to its output.
        connectPath([graph ? graph.output : intoChain[intoChain.length - 1], ...alignBy(route?.postDelay ?? 0), ...(separation ? [separation.inputTone] : []), ...(panner ? [] : [exit ?? destination])]);
        if (separation && panner) { separation.outputTone.connect(panner); connectPath([panner, exit ?? destination]); }
        if (exit && !instruments) connectAudio(exit, destination);
        else if (exit) sleeper = createSlotSleeper(audioContext, workletNode, outputIndex, exit, destination);
        // Behind the inserts and in front of an aimed master effect, where the strip's own sends are.
        sendPoint = insertNodeCount > 0 ? effectNodes[insertNodeCount - 1] : delays.length > 0 && route!.preDelay > 0 ? delays[0] : shapeOut ?? outputGain;
        if (route?.sends) getSendBusManager().attachSource('slot', channelIndex, sendPoint);
      } catch (e) {
        console.warn(`[ChannelRoutedEffects] Failed to wire the effects of ${label}, channels back in the main mix:`, e);
        try { workletNode.disconnect(outputGain, outputIndex); } catch { /* */ }
        engine.removeIsolation(slotIdx);
        shapeStage?.dispose();
        try { shapeOut?.disconnect(); } catch { /* */ }
        try { panner?.disconnect(); } catch { /* */ }
        separation?.dispose();
        for (const n of [...effectNodes, ...(graph?.owned ?? []), ...delays]) { try { n.dispose(); } catch { /* */ } }
        continue;
      }

      // The strip (synths on this channel, inserts applied) joins at the first
      // routed effect. Inserts alone need no junction: the strip has them.
      let stripJunction: GainNode | null = null;
      if (graph && this.stripRouter) {
        stripJunction = audioContext.createGain();
        stripJunction.gain.value = 1;
        connectAudio(stripJunction, graph.input);
        for (const ch of planned.channels) this.stripRouter(ch, stripJunction);
      }

      this.slots[slotIdx] = {
        slotIndex: slotIdx,
        channels: planned.channels,
        channelMask,
        effectConfigs: enabledEffects,
        effectNodes,
        outputGain,
        worklet: workletNode,
        stripJunction,
        routedCount: planned.routed.length,
        graphNodes: graph?.owned ?? [],
        shapeStage,
        shapeOut,
        route,
        delays,
        panner,
        separation,
        sleeper,
        instruments,
        plannedMask: channelMask,
        into,
        sendPoint,
        exit: instruments ? null : exit,
      };
      slotOf.set(planned, slotIdx);
      if (sleeper) engine.onSongRow = this.followSongRow;

      console.log(`[ChannelRoutedEffects] Slot ${slotIdx}: ${label} → ${enabledEffects.map(e => e.type).join(' → ')} (mask=0x${channelMask.toString(16)}) via worklet output[${outputIndex}]`);
      slotIdx++;
    }
    this._refeedDubSends(workletNode);

    if (sidechainWiring.length > 0) {
      const { wireMasterSidechain, releaseSidechainTap } = await import('./MasterEffectsChain');
      releaseSidechainTapFn = releaseSidechainTap;
      for (const { node, source } of sidechainWiring) await wireMasterSidechain(node, source);
    }

    // Re-establish sidechain taps that were torn down
    if (this.sidechainConsumers.size > 0) {
      for (const channelIndex of this.sidechainConsumers.keys()) {
        await this._allocateSidechainSlot(channelIndex, engine);
      }
    }

    // Shape inserts take the slots left over, as the sidechain taps do.
    await this._syncAllShapeInserts(engine);
    this._tellShapesOnSend();

    // Request diagnostic from worklet after a short delay to let messages settle
    const activeSlots = slotIdx + this.sidechainTaps.size + this.shapeInserts.size;
    if (activeSlots > 0 && engine.diagIsolation) {
      const diagEngine = engine;
      setTimeout(() => diagEngine.diagIsolation!(), 200);
    }
  }

  /**
   * Update parameters for a specific effect on a specific channel without rebuilding.
   */
  updateEffectParams(channelIndex: number, effectIndex: number, config: EffectConfig): void {
    const slot = this.slots.find(s => s && s.channels.includes(channelIndex));
    if (!slot || effectIndex < 0 || effectIndex >= slot.effectNodes.length) return;

    this.applyEffectUpdate(slot, effectIndex, config);
  }

  /**
   * Update a master effect aimed at channels (selectedChannels / channelRole)
   * in every slot that runs it, without a rebuild. The master chain only holds
   * the whole-mix effects, so this is the routed effects' update path.
   * Returns whether any slot runs the effect.
   */
  updateRoutedMasterEffect(config: EffectConfig): boolean {
    let found = false;
    for (const slot of this.slots) {
      if (!slot) continue;
      slot.effectConfigs.forEach((c, i) => {
        if (c.id !== config.id || i >= slot.effectNodes.length) return;
        this.applyEffectUpdate(slot, i, config);
        found = true;
      });
    }
    return found;
  }

  /** Move the level of an instrument that has a slot to itself; false when it has none, and the slots must be rebuilt. */
  updateInstrumentSlotGain(instrumentId: number, gain: number): boolean {
    const slots = this.slots.filter((s): s is IsolationSlot => !!s?.instruments?.ids.includes(instrumentId));
    if (slots.length === 0 || slots.some(s => s.instruments!.ids.length > 1)) return false;
    for (const slot of slots) {
      slot.outputGain.gain.value = gain;
      slot.instruments = { ...slot.instruments!, gain };
    }
    return true;
  }

  /**
   * Update an effect of an instrument that plays from an isolation slot. Instruments with equal chains
   * share a slot, so a change to one of several rebuilds the slots, which gives it a slot of its own.
   */
  updateInstrumentSlotEffect(config: EffectConfig): void {
    const slot = this.slots.find(s => s?.instruments?.effectIds.includes(config.id));
    if (!slot) return;
    if (slot.instruments!.ids.length > 1) scheduleWasmEffectRebuild();
    else this.updateRoutedMasterEffect(config);
  }

  /**
   * The live node of a master effect aimed at channels, from the first slot
   * that runs it. Editors that drive the node itself (WAM native GUI, meters)
   * look here when the master chain does not hold the effect.
   */
  getRoutedMasterEffectNode(effectId: string): Tone.ToneAudioNode | null {
    return this.getSlotEffectNodes(effectId)[0] ?? null;
  }

  /** The node of an effect in every slot that runs it. */
  getSlotEffectNodes(effectId: string): Tone.ToneAudioNode[] {
    return this.slots.flatMap((slot) =>
      (slot?.effectNodes ?? []).filter((_, i) => slot!.effectConfigs[i]?.id === effectId) as Tone.ToneAudioNode[]);
  }

  /** Every effect playing here with its settings, for a tempo change (ToneEngine.updateBpmSyncedEffects). */
  forEachEffect(visit: (node: Tone.ToneAudioNode, config: EffectConfig) => void): void {
    for (const slot of this.slots) slot?.effectNodes.forEach((node, i) => visit(node as Tone.ToneAudioNode, slot.effectConfigs[i]));
  }

  private applyEffectUpdate(slot: IsolationSlot, effectIndex: number, config: EffectConfig): void {
    const node = slot.effectNodes[effectIndex];
    if (config.wet !== slot.effectConfigs[effectIndex].wet) setEffectWet(node, config.wet / 100);

    // Apply parameter diff
    const changed = changedEffectParameters(slot.effectConfigs[effectIndex], config);
    if (Object.keys(changed).length > 0) {
      applyEffectParametersDiff(node as Tone.ToneAudioNode, config.type, changed);
    }

    slot.effectConfigs[effectIndex] = config;
  }

  /**
   * Tear down all isolation slots and disconnect effects.
   * Sidechain consumer requests are preserved so taps are re-established on rebuild.
   */
  /** The worklet node the current slots are wired to; their effects can be kept only on it. */
  private slotsWorklet: AudioWorkletNode | null = null;
  /** The engine whose channels the slots hold. */
  private slotsEngine: IsolationCapableEngine | null = null;

  /**
   * When the wanted slots are exactly the ones built (same channels, same
   * effect configs, in slot order, on the same worklet node), re-post each
   * slot's channel mask and keep its effect nodes. The engine skips a mask
   * its worklet already has, so a running slot is never recreated. Sidechain
   * taps hold slots of their own and take the full rebuild.
   */
  /** Whether a built slot runs master effects aimed at channels: what the slots hold, not what a caller last asked for. */
  holdsRoutedMasterEffects(): boolean {
    return this.slots.some(s => (s?.routedCount ?? 0) > 0);
  }

  /** Channels whose effects, sends or group found no free slot at the last rebuild; they stay in the whole mix. */
  channelsWithoutSlot: readonly number[] = [];

  /** Channels with a pan of their own: each needs a slot, for a player engine mixes its channels itself. */
  pannedChannels(): ReadonlySet<number> { return new Set(this.slotPans.keys()); }

  /** A new song: channels at the centre need no slot any more, and what has no free output is told again. */
  forgetCentredSlotPans(): void {
    this.toldWithoutOutput.clear();
    for (const [ch, pan] of [...this.slotPans]) if (pan === 0) this.slotPans.delete(ch);
  }

  /** Pan of a channel's slot, -1..1. The first one off the centre gets the channel a slot; back at the centre it keeps it, so no note is cut. */
  setSlotPan(channelIndex: number, pan: number): void {
    const known = this.slotPans.has(channelIndex);
    if (pan === 0 && !known) return;
    this.slotPans.set(channelIndex, pan);
    if (!known && getPlayingIsolationEngine() && !this.slots.some((s) => s?.panner && s.channels[0] === channelIndex)) scheduleWasmEffectRebuild();
    for (const slot of this.slots) {
      if (slot?.panner && slot.channels[0] === channelIndex) slot.panner.pan.setTargetAtTime(pan, slot.panner.context.currentTime, 0.01);
    }
  }

  /** Wake the instrument slots the song is about to play, let the others sleep. */
  private followSongRow = (at: { position: number; row: number } | null): void => {
    const { patterns, patternOrder } = getTrackerStoreRef().getState() as { patterns: Parameters<typeof notesNear>[0]; patternOrder: number[] };
    for (const slot of this.slots) {
      if (slot?.sleeper && slot.instruments) slot.sleeper.setNear(!!at && notesNear(patterns, patternOrder, at.position, at.row, slot.instruments));
    }
  };

  private reattachSlots(
    engine: IsolationCapableEngine,
    workletNode: AudioWorkletNode,
    wanted: readonly PlannedIsolationSlot[],
  ): boolean {
    if (this.slotsWorklet !== workletNode || this.sidechainTaps.size > 0 || this.sidechainConsumers.size > 0 || this.shapeInserts.size > 0) return false;
    const built = this.slots.filter((s): s is IsolationSlot => s !== null);
    if (wanted.length === 0 || built.length !== wanted.length) return false;
    // A retarget changes only which channels a slot carries: compare the effects without their target.
    const untargeted = (effects: EffectConfig[]): string =>
      JSON.stringify(effects.map(({ selectedChannels: _s, channelRole: _r, ...rest }) => rest));
    for (const [i, w] of wanted.entries()) {
      const slot = this.slots[i];
      const effects = [...w.inserts, ...w.routed];
      if (!slot) return false;
      // Which instruments a slot plays, and where it plays them, is fixed when it is made.
      if (slot.instruments?.ids.join() !== w.instruments?.ids.join() || slot.into !== (w.into && wanted.indexOf(w.into))) return false;
      if (JSON.stringify(slot.route) !== JSON.stringify(w.route)) return false;
      // A send tap, a panner and a slot in front of a shared one belong to one channel.
      if ((slot.sendOut || (slot.into !== undefined && !slot.instruments)) && slot.channels.join() !== w.channels.join()) return false;
      if ((w.route?.sends || w.route?.pan) && slot.channels[0] !== w.channels[0]) return false;
      // Only a slot made for one channel has a shape stage.
      if ((w.channels.length === 1) !== !!slot.shapeStage && [...slot.channels, ...w.channels].some(ch => this.getEffectiveChannelShape(ch).kind !== 'off')) return false;
      if (effects.some(e => e.sidechainSource !== undefined || e.parameters?.sidechainSource !== undefined)) return false;
      if (untargeted(slot.effectConfigs) !== untargeted(effects)) return false;
    }
    // Retarget the running slots in place. A slot created mid-song is seeked by order/row and has
    // none of the notes struck on earlier rows, so recreating it on every channel click dropped the
    // retargeted channels until their next note (MASTERFX-RETARGET-DROPOUT).
    for (const [i, w] of wanted.entries()) {
      const slot = this.slots[i]!;
      if (slot.stripJunction) {
        for (const ch of slot.channels) if (!w.channels.includes(ch)) this.stripRouter?.(ch, null);
        for (const ch of w.channels) if (!slot.channels.includes(ch)) this.stripRouter?.(ch, slot.stripJunction);
      }
      slot.channels = [...w.channels];
      slot.channelMask = slot.plannedMask = w.channelMask;
      slot.instruments = w.instruments;
      slot.outputGain.gain.value = w.instruments?.gain ?? 1;
      slot.sleeper?.setNear(true); // a play follows: the first row may play it
      slot.effectConfigs = [...w.inserts, ...w.routed];
      if (engine.updateIsolationMask) engine.updateIsolationMask(slot.slotIndex, slot.channelMask);
      else engine.addIsolation(slot.slotIndex, slot.channelMask);
    }
    this.channelsWithoutSlot = [];
    return true;
  }

  /** Empty every slot. The engine the slots were built on takes its channels back into its own mix, also when the caller has none. */
  teardown(caller?: Pick<IsolationCapableEngine, 'removeIsolation' | 'updateIsolationMask'>): void {
    const engine = this.slotsEngine ?? caller;
    this.slotsEngine = null;
    // Tear down per-channel effect slots
    const disposedNodes: object[] = [];
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (!slot) continue;

      // Disconnect effects
      for (const node of slot.effectNodes) {
        disposedNodes.push(node);
        try { (node as any).disconnect?.(); } catch { /* */ }
        try { node.dispose(); } catch { /* */ }
      }
      for (const node of slot.graphNodes ?? []) {
        try { node.disconnect(); } catch { /* */ }
        try { node.dispose(); } catch { /* */ }
      }
      if (slot.route?.sends) getSendBusManager().detachSource('slot', slot.channels[0]);
      for (const delay of slot.delays ?? []) delay.dispose();
      try { slot.panner?.disconnect(); } catch { /* */ }
      slot.separation?.dispose();
      slot.sleeper?.dispose();
      slot.shapeStage?.dispose();
      try { slot.shapeOut?.disconnect(); } catch { /* */ }
      try { slot.exit?.disconnect(); } catch { /* */ }
      try { slot.sendOut?.disconnect(); } catch { /* */ }
      try { slot.outputGain.disconnect(); } catch { /* */ }
      // Drop the worklet -> outputGain edge too. Left in place, every Auto FX
      // toggle stacked one more dead GainNode on each slot output (8 toggles:
      // 9 gains per output, AUTO-FX-SILENCE 2026-12-10).
      try { slot.worklet.disconnect(slot.outputGain, slot.slotIndex + 1); } catch { /* */ }
      if (slot.stripJunction) {
        // Strip back to the master input before its effect goes.
        for (const ch of slot.channels) this.stripRouter?.(ch, null);
        try { slot.stripJunction.disconnect(); } catch { /* */ }
      }

      // Tell engine to remove the worklet isolation module
      if (engine) {
        engine.removeIsolation(i);
      }

      this.slots[i] = null;
    }

    // Tear down sidechain tap slots (but keep sidechainConsumers for rebuild)
    for (const [channelIndex, tap] of this.sidechainTaps) {
      try { tap.outputGain.disconnect(); } catch { /* */ }
      if (tap.slotIndex < 0) {
        // Copy tap: unhook it from the worklet; its output stays enabled for
        // the rebuild that follows (or for the channel's dub send).
        try { tap.worklet?.disconnect(tap.outputGain, dubOutputBaseOf(tap.worklet) + channelIndex); } catch { /* */ }
      } else {
        try { tap.worklet?.disconnect(tap.outputGain, tap.slotIndex + 1); } catch { /* */ }
        engine?.removeIsolation(tap.slotIndex);
      }
    }
    this.sidechainTaps.clear();
    for (const ch of [...this.shapeInserts.keys()]) this._releaseShapeInsert(ch, engine);
    // A disposed sidechain effect gives its key back, or the rebuild re-taps
    // its channel into a slot that plays past mute and solo. After the clear,
    // so the release only drops the consumer and frees no slot asynchronously.
    for (const node of disposedNodes) releaseSidechainTapFn?.(node as Tone.ToneAudioNode);
  }

  /** Whether any slots are active. */
  get hasActiveSlots(): boolean {
    return this.slots.some(s => s !== null);
  }

  /** Get the slot for a specific channel (if isolated). */
  getSlotForChannel(channelIndex: number): IsolationSlot | null {
    return this.slots.find(s => s && s.channels.includes(channelIndex)) ?? null;
  }

  async dispose(): Promise<void> {
    this.unsubscribeBleed();
    try {
      const engine = await getActiveIsolationEngine();
      if (engine) {
        this.teardown(engine);
      } else {
        this.teardown();
      }
    } catch {
      this.teardown();
    }
    // On dispose, also clear consumer requests (they won't survive a new manager)
    this.sidechainConsumers.clear();
    for (const ch of [...this.stripMixShapes.keys()]) this._dropStripMixShape(ch);
    this._teardownDubWiring();
  }
}

/**
 * Registry of engine resolvers keyed by editor mode.
 * Each resolver returns an IsolationCapableEngine if that engine is
 * currently active and available, or null otherwise.
 */
const engineResolversByMode: Record<string, () => Promise<IsolationCapableEngine | null>> = {
  classic: async () => {
    // libopenmpt is never claimed here: TrackerReplayer registers it as the
    // playing engine when it starts the song (setPlayingIsolationEngine), as
    // NativeEngineRouting does for the native engines. Asking its isPlaying()
    // flag instead claimed an idle instance left from an earlier MOD for a
    // Hippel song (2026-09-29). It also lost a playing one whenever the flag
    // fell false while audio went on (worklet 'end' or 'err' messages set it):
    // master effects aimed at channels then fell back to the whole mix, and
    // nothing rebuilt the chain to move them back (2026-10-20).
    // PreTracker only while one of its songs is loaded.
    const { useFormatStore } = await import('../../stores/useFormatStore');
    if (useFormatStore.getState().preTrackerFileData) {
      const { PreTrackerEngine } = await import('../pretracker/PreTrackerEngine');
      if (PreTrackerEngine.hasInstance()) {
        return PreTrackerEngine.getInstance() as IsolationCapableEngine;
      }
    }
    return null;
  },
  // Hardcoded resolvers for UADE/Hively/Furnace so the resolver map stays
  // consistent with the module instance returning it. The dynamic
  // `registerIsolationEngineResolver` path below still works (and
  // overwrites these if an engine registers itself) but hardcoding avoids
  // Vite HMR divergence where a re-imported engine module registers into
  // a different copy of this map than the store-side resolver reads from.
  tfmx: async () => {
    try {
      const { useFormatStore } = await import('../../stores/useFormatStore');
      if (useFormatStore.getState().tfmxFileData) {
        const { TFMXEngine } = await import('../tfmx/TFMXEngine');
        if (TFMXEngine.hasInstance()) return null;
      }
    } catch { /* fall through to UADEEngine */ }
    const { UADEEngine } = await import('../uade/UADEEngine');
    if (UADEEngine.hasInstance()) {
      const engine = UADEEngine.getInstance();
      if (engine.isAvailable()) return engine as unknown as IsolationCapableEngine;
    }
    return null;
  },
  hively: async () => {
    const { HivelyEngine } = await import('../hively/HivelyEngine');
    if (HivelyEngine.hasInstance()) {
      const engine = HivelyEngine.getInstance();
      if (engine.isAvailable()) return engine as unknown as IsolationCapableEngine;
    }
    return null;
  },
  furnace: async () => {
    const { FurnaceDispatchEngine } = await import('../furnace-dispatch/FurnaceDispatchEngine');
    if (FurnaceDispatchEngine.hasInstance()) {
      const engine = FurnaceDispatchEngine.getInstance();
      if (engine.isAvailable()) return engine as unknown as IsolationCapableEngine;
    }
    return null;
  },
};

/**
 * Register an engine resolver for per-channel isolation, keyed by editor mode.
 * Called by engines that implement IsolationCapableEngine during their module init.
 */
export function registerIsolationEngineResolver(
  resolver: () => Promise<IsolationCapableEngine | null>,
  editorMode?: string,
): void {
  if (editorMode) {
    engineResolversByMode[editorMode] = resolver;
  } else {
    // Legacy: add as fallback (checked after mode-specific resolver)
    _fallbackResolvers.push(resolver);
  }
}
const _fallbackResolvers: (() => Promise<IsolationCapableEngine | null>)[] = [];

/**
 * Detect which isolation-capable engine is currently active and available.
 * Uses the format store's editorMode to pick the right engine directly,
 * avoiding false positives from stale singleton instances.
 */
/**
 * The engine NativeEngineRouting started for the current song, when it can
 * isolate channels. Checked before the editor-mode resolvers: a mode names the
 * USUAL engine, not the one playing (classic mode plays libopenmpt and some
 * twenty native engines).
 */
let _playingIsolationEngine: IsolationCapableEngine | null = null;

export function getPlayingIsolationEngine(): IsolationCapableEngine | null {
  return _playingIsolationEngine;
}

export function setPlayingIsolationEngine(engine: IsolationCapableEngine | null): void {
  const changed = engine !== _playingIsolationEngine;
  _playingIsolationEngine = engine;
  if (changed) _engineRebuild = rebuildForNewEngine(engine !== null);
}

/** The master-chain rebuild the last engine change started (it never rejects). */
let _engineRebuild: Promise<void> = Promise.resolve();

/**
 * Put every effect aimed at channels where it plays before the engine renders
 * a sample: the master chain the last engine change rebuilds, then the
 * isolation slots and their effects, awaited. A play that rendered first ran
 * the whole mix through those effects, or the channels dry, for the 100-500 ms
 * the async build took (2026-10-22).
 */
export async function settleChannelIsolationBeforeRender(): Promise<void> {
  await _engineRebuild;
  const { rebuildWasmEffectsNow, useMixerStore } = await import('../../stores/useMixerStore');
  useMixerStore.getState().reapplyAllMutes(); // faders and mutes set before Play sound from the first sample
  await rebuildWasmEffectsNow();
}

/** While true no channel leaves the engine's own output (holdChannelIsolation). */
let _isolationHeld = false;

/**
 * Keep every channel in the engine's whole-mix output while a raw render records it: a channel in an effect slot is
 * missing from that output. Effects aimed at channels play on the whole mix until it is released.
 */
export async function holdChannelIsolation(held: boolean): Promise<void> {
  _isolationHeld = held;
  _engineRebuild = rebuildForNewEngine(true);
  await settleChannelIsolationBeforeRender();
}

/**
 * A song's engine started: effects aimed at channels move onto its isolation
 * slots. The master chain decides at each rebuild which effects stay on the
 * whole mix (no engine could isolate them) and which run in slots, and the
 * slots were built only then - so effects aimed at channels before the song
 * played stayed wrong until the chain was touched: on a Hively song the three
 * master effects aimed at channels 2-4 played nowhere (2026-09-30, with the
 * engine's context bug). Rebuild both now.
 */
async function rebuildForNewEngine(started: boolean): Promise<void> {
  try {
    const [{ useAudioStore }, { getToneEngine }, { scheduleWasmEffectRebuild }, { targetsChannels }] = await Promise.all([
      import('../../stores/useAudioStore'), loadToneEngine(), import('../../stores/useMixerStore'), import('./sidechainKey'),
    ]);
    await refreshChannelIsolation();
    const effects = useAudioStore.getState().masterEffects;
    // An engine going away puts the effects aimed at channels back on the
    // whole mix just as one starting takes them off it.
    if (effects.some((fx) => fx.enabled && targetsChannels(fx))) await getToneEngine().rebuildMasterEffects(effects);
    if (started) scheduleWasmEffectRebuild(); // mixer inserts, and the slots themselves
  } catch (e) {
    console.warn('[ChannelRoutedEffects] rebuild for the new engine failed:', e);
  }
}

/** Duck-typed: whether a started engine instance implements IsolationCapableEngine. */
export function asIsolationCapable(instance: unknown): IsolationCapableEngine | null {
  const e = instance as Partial<IsolationCapableEngine> | null;
  return e && typeof e.addIsolation === 'function' && typeof e.removeIsolation === 'function'
    && typeof e.getWorkletNode === 'function' && typeof e.getAudioContext === 'function'
    && typeof e.isAvailable === 'function'
    ? (e as IsolationCapableEngine) : null;
}

export async function getActiveIsolationEngine(): Promise<IsolationCapableEngine | null> {
  if (_playingIsolationEngine?.isAvailable()) return _playingIsolationEngine;

  // Get current editor mode from format store
  let editorMode = 'classic';
  try {
    const { useFormatStore } = await import('../../stores/useFormatStore');
    editorMode = useFormatStore.getState().editorMode;
  } catch { /* fallback to classic */ }

  // Try mode-specific resolver first
  const modeResolver = engineResolversByMode[editorMode];
  if (modeResolver) {
    try {
      const engine = await modeResolver();
      if (engine) return engine;
    } catch { /* resolver failed */ }
  }

  // Fallback: try all registered resolvers
  for (const resolver of _fallbackResolvers) {
    try {
      const engine = await resolver();
      if (engine) return engine;
    } catch { /* engine module not loaded */ }
  }
  return null;
}

/**
 * Whether channels can be taken out of the mix right now, and if not, why.
 *
 * ONE answer for everything that has to agree about it. The master chain
 * decides whether an effect aimed at channels leaves the whole-mix chain; the
 * slot builder (scheduleWasmEffectRebuild) decides whether it then lands in an
 * isolation slot; the panel decides whether the channel buttons work. They
 * each used to ask in their own way (a static editor-mode check, an engine
 * lookup, a hybrid-playback check made in only one of the two places, and
 * `supportsIsolationSlots` checked only by the slot builder), so the chain
 * could take an effect off the master that the slot builder then declined to
 * route: the effect was in neither place and played nowhere ("the master
 * effects still often die if i click the channel buttons", 2026-10-08).
 */
export interface ChannelIsolationStatus {
  /** The engine to route through, when channels can be isolated. */
  engine: IsolationCapableEngine | null;
  /** Why not, in words for the panel; null when isolation works. */
  reason: string | null;
  /** No engine yet, but the song starts on one that can: at Play, or as soon as an effect is aimed at a channel. */
  switches?: true;
}

const SWITCHES: ChannelIsolationStatus = { engine: null, reason: null, switches: true };

const NO_ISOLATION: ChannelIsolationStatus = {
  engine: null,
  reason: 'The song plays as normal. This effect works on the whole song: it cannot be set to one channel here.',
};

export async function resolveChannelIsolation(): Promise<ChannelIsolationStatus> {
  if (_isolationHeld) return NO_ISOLATION;
  let engine: IsolationCapableEngine | null = null;
  if (_playingIsolationEngine?.isAvailable()) {
    engine = _playingIsolationEngine;
  } else if (_playingIsolationEngine?.canSwitchForIsolation?.()) {
    return SWITCHES;
  } else {
    let editorMode = 'classic';
    try {
      const { useFormatStore } = await import('../../stores/useFormatStore');
      editorMode = useFormatStore.getState().editorMode;
    } catch { /* fallback to classic */ }
    // The mode check keeps a stale singleton of an engine that is not playing
    // from answering for a song it has nothing to do with.
    if (supportsChannelIsolation(editorMode)) engine = await getActiveIsolationEngine();
  }
  if (!engine || !engine.isAvailable() || !engine.getWorkletNode()) {
    // Before the first Play no engine is registered. What is set now is built into the slots before the first
    // sample (settleChannelIsolationBeforeRender), so the answer is the engine the song will start on.
    const { loadedSongEngine } = await import('../../lib/mixer/loadedSongEngine');
    return (await loadedSongEngine()).isolates ? SWITCHES : NO_ISOLATION;
  }
  if (engine.supportsIsolationSlots?.() === false) {
    return { engine: null, reason: 'This engine renders channels for the dub sends only, so an effect cannot be taken off one channel. It processes the whole mix.' };
  }
  // Synths replacing instruments bypass the worklet, but they play into the
  // channel strip, which rebuild sends into the same effect as the slot.
  return { engine, reason: null };
}

let _isolationSnapshot: ChannelIsolationStatus = NO_ISOLATION;
const _isolationListeners = new Set<() => void>();

/** The last answer of `refreshChannelIsolation`, for synchronous callers (UI, the fast path). */
export function getChannelIsolationSnapshot(): ChannelIsolationStatus {
  return _isolationSnapshot;
}

export function subscribeChannelIsolation(listener: () => void): () => void {
  _isolationListeners.add(listener);
  return () => { _isolationListeners.delete(listener); };
}

/** Ask again and publish the answer. */
export async function refreshChannelIsolation(): Promise<ChannelIsolationStatus> {
  const next = await resolveChannelIsolation();
  if (next.engine === _isolationSnapshot.engine && next.reason === _isolationSnapshot.reason && next.switches === _isolationSnapshot.switches) return _isolationSnapshot;
  _isolationSnapshot = next;
  for (const l of [..._isolationListeners]) l();
  return next;
}

/**
 * Editor modes that support per-channel isolation via multi-output worklet.
 * Used by UI to gate the channel routing selector.
 */
const ISOLATION_CAPABLE_MODES = new Set(['classic', 'furnace', 'hively', 'tfmx']);

/**
 * Check if the current format/editor mode supports per-channel isolation.
 * Returns true for formats with multi-output worklet engines.
 *
 * `hively` IS capable and has been since the Hively worklet grew multi-output
 * support: it renders 37 stereo outputs (main mix + 4 isolation slots + 32 dub
 * sends) and HivelyEngine implements IsolationCapableEngine. This comment used
 * to list Hively as single-output, which is how a whole-mix tap ended up
 * registered for it and shadowed the per-channel dub path entirely — see
 * `shouldFallBackToWholeMix` in DubBus.ts.
 *
 * Single-output engines (SID's ScriptProcessor path, most UADE replayers) are
 * the ones that genuinely have no per-channel audio to tap; they are absent
 * from the set and fall back to the whole-mix tap.
 */
export function supportsChannelIsolation(editorMode: string): boolean {
  return ISOLATION_CAPABLE_MODES.has(editorMode);
}

/**
 * What the editor mode ALONE says about per-channel outputs, for the dub bus's
 * whole-mix fallback before any engine has reported.
 *
 * `classic` is left out on purpose. It is the mixed-bag mode: libopenmpt (which
 * isolates, and only while it plays), but also the TypeScript tracker
 * (ProTracker and the other grid formats), plain UADE songs and a dozen native
 * engines, none of which expose a channel output. Presuming isolation there
 * silenced the whole-mix tap while no channel tap could ever open, so a send on
 * those songs fed the bus nothing ("the channel sends haven't worked for any
 * format", 2026-10-06). An engine that really isolates says so when its first
 * channel tap is wired (DubBus.registerChannelTap) or when it starts
 * (NativeEngineRouting); the other modes only exist for isolating engines.
 */
export function modeImpliesChannelIsolation(editorMode: string): boolean {
  return editorMode !== 'classic' && ISOLATION_CAPABLE_MODES.has(editorMode);
}

// Singleton
let routedEffectsInstance: ChannelRoutedEffectsManager | null = null;

export function getChannelRoutedEffectsManager(masterEffectsInput?: Tone.Gain): ChannelRoutedEffectsManager {
  if (!routedEffectsInstance && masterEffectsInput) {
    routedEffectsInstance = new ChannelRoutedEffectsManager(masterEffectsInput);
  }
  return routedEffectsInstance!;
}

export function disposeChannelRoutedEffectsManager(): void {
  if (routedEffectsInstance) {
    void routedEffectsInstance.dispose();
    routedEffectsInstance = null;
  }
}

registerRebuildDubConnections(() => { void getChannelRoutedEffectsManager()?.rebuildDubConnections(); });
