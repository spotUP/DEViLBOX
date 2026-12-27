/**
 * Mixer Store — 16-channel volume/pan/mute/solo state. Master volume is NOT
 * here: useAudioStore.masterVolume (dB) is its only owner.
 *
 * For WASM engines, per-channel audio routing doesn't exist — they output a
 * single mixed stream. We forward channel gain/mute to the active WASM engine:
 * - Furnace: per-channel mute via furnace_dispatch_mute()
 * - Hively, Klystrack, JamCracker, PreTracker, MA, Hippel: per-channel gain
 */

import { keepAcrossHmr } from '@/lib/dev/keepAcrossHmr';
import { registerMixerStore, registerScheduleWasmEffectRebuild } from './storeAccess';
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { getToneEngine } from '../engine/ToneEngine';
import { useFormatStore } from './useFormatStore';
import type { EffectConfig } from '@typedefs/instrument';
import { getChannelEffectsManager } from '../engine/ChannelEffectsManager';
import { createBatchedSet } from '@/utils/batchedSet';
import { generateEffectId, withUniqueEffectIds } from './instrument/effectsChainOps';
import { getSendBusManager } from '../engine/SendBusManager';
import { getChannelRoutedEffectsManager, type InstrumentEffectGroup } from '../engine/tone/ChannelRoutedEffects';
import { getActiveDubBus } from '../engine/dub/DubBus';
import { liveDubChannelCount } from '@/components/dub/dubTarget';
import { dubSendBaselines } from '@/lib/dub/channelSendBaseline';
import { CHANNEL_SHAPES, channelShapeNormFromValue, channelShapeValueFromNorm, clampChannelShapeValue, isChannelShapeKind, type ChannelShapeKind } from '@/lib/dub/channelShape';
import { migrateMixerChannelShape } from '@/lib/persistence/migrations';
import { isChannelSilenced } from '@/lib/tracker/channelDim';
import {
  MAX_INSERT_EFFECTS, MAX_MIXER_GROUPS, NUM_SEND_BUSES, anythingSoloed, chainKey, slotRoutes, withGroupMutes,
  type MixerChainTarget, type MixerGroupState,
} from '@/lib/mixer/mixerRouting';

/**
 * Who is writing a channel's dub send / mute.
 *
 * Default (omitted) is the user — a fader, a MIDI control, an MCP call — and
 * that write defines the resting value a dub move must hand the channel back
 * at. `transient: true` is a dub move borrowing the control; it changes what
 * you hear without changing what the channel rests at.
 */
export interface DubWriteOrigin {
  transient?: boolean;
  /**
   * 'lane' when automation is replaying this write. The recorder ignores
   * those, or a take would re-capture itself on every pass.
   */
  source?: 'live' | 'lane';
  /** A stored setting put back (shared session, undo), not a control being moved: kept for any mixer channel. */
  stored?: boolean;
}

/** A control for a channel the song does not have. A transient is a move handing back what it borrowed. */
const isMissingDubChannel = (ch: number, opts?: DubWriteOrigin): boolean =>
  !opts?.transient && !opts?.stored && ch >= liveDubChannelCount();

// Rebuild WASM per-channel effect routing after any insert-effect mutation
// or when a master effect's selectedChannels changes.
// Debounced to coalesce rapid changes (e.g. loading a preset adds 4 effects).
// A trigger that lands while a rebuild is running (the debounce only covers
// the wait before it starts) is remembered and runs once after it, so
// triggers 80 ms apart produce sequential rebuilds, never overlapping ones.
let _wasmRebuildTimer: ReturnType<typeof setTimeout> | null = null;
let _wasmRebuildRunning = false;
let _wasmRebuildAgain = false;
/** The rebuild running now, so an awaited one can queue behind it. */
let _wasmRebuildCurrent: Promise<void> = Promise.resolve();

export function scheduleWasmEffectRebuild(): void {
  if (_wasmRebuildTimer) clearTimeout(_wasmRebuildTimer);
  _wasmRebuildTimer = setTimeout(() => {
    _wasmRebuildTimer = null;
    if (_wasmRebuildRunning) { _wasmRebuildAgain = true; return; }
    void startWasmEffectRebuild();
  }, 50);
}

/**
 * Rebuild the per-channel slots now and resolve when they are built: a play
 * awaits this before its engine renders, so effects aimed at channels are in
 * their slots from the first sample. A pending debounced rebuild is folded in.
 */
export async function rebuildWasmEffectsNow(): Promise<void> {
  if (_wasmRebuildTimer) { clearTimeout(_wasmRebuildTimer); _wasmRebuildTimer = null; }
  while (_wasmRebuildRunning) await _wasmRebuildCurrent;
  _wasmRebuildAgain = false;
  await startWasmEffectRebuild();
}

type PlacedPatterns = readonly { channels: readonly { rows: readonly { instrument?: number }[] }[] }[];
/** The instrument groups of the last rebuild; their masks say on which channels the patterns used them then. */
let _slottedInstruments: readonly InstrumentEffectGroup[] = [];
let _watchingPlacements = false;

/**
 * A channel slot leaves an instrument's notes to the instrument's own slot only on channels where the patterns used it
 * at the last rebuild. Typed on another channel with a slot, the instrument stayed without its effects: rebuild then.
 */
function rebuildOnNewPlacement(patterns: PlacedPatterns, before: PlacedPatterns): void {
  if (_slottedInstruments.length === 0 || patterns === before) return;
  const mgr = getChannelRoutedEffectsManager();
  const placed = patterns.some((pattern, p) => pattern !== before[p] && pattern.channels.some((channel, ch) =>
    channel !== before[p]?.channels[ch] && (mgr?.getSlotForChannel(ch) || mgr?.holdsWholeChannel?.(ch)) && channel.rows.some(({ instrument }) =>
      !!instrument && _slottedInstruments.some((g) => (g.channelMask & (1 << ch)) === 0 && g.ids.includes(instrument)))));
  if (placed) scheduleWasmEffectRebuild();
}

function startWasmEffectRebuild(): Promise<void> {
  _wasmRebuildRunning = true;
  _wasmRebuildCurrent = (async () => {
      try {
        const { refreshChannelIsolation, groupInstrumentEffects } = await import('../engine/tone/ChannelRoutedEffects');
        // The same answer the master chain used to decide where each effect
        // lives (engine running, isolation slots).
        const { engine } = await refreshChannelIsolation();
        if (!engine) {
          _slottedInstruments = [];
          console.log('[MixerStore] scheduleWasmEffectRebuild: channels cannot be isolated - effects aimed at channels stay on the whole mix');
          // Empty the slots first: with no engine they cannot play, and while
          // they still claim routed master effects the chain rebuild below asks
          // for another slot rebuild, which lands here again - a loop that
          // created a fresh copy of every master effect each pass (250 Vocoder
          // instances until the tab ran out of Wasm memory, 2026-12-10).
          getChannelRoutedEffectsManager()?.teardown();
          // The chain may have taken them off the master while an engine was
          // still there. Rebuild it so they go back; with no engine it keeps
          // every effect global, so this cannot loop.
          const { useAudioStore } = await import('./useAudioStore');
          const { targetsChannels } = await import('../engine/tone/sidechainKey');
          const effects = useAudioStore.getState().masterEffects;
          if (effects.some((fx) => fx.enabled && targetsChannels(fx))) {
            const { getToneEngine } = await import('../engine/ToneEngine');
            await getToneEngine().rebuildMasterEffects(effects);
          }
          return;
        }

        const { getToneEngine } = await import('../engine/ToneEngine');
        const masterEffectsInput = getToneEngine().masterEffectsInput;
        const mgr = getChannelRoutedEffectsManager(masterEffectsInput);
        // Synths on a channel play into its strip, not the worklet slot.
        mgr.setStripRouter((ch, destination) => getToneEngine().setChannelStripDestination(ch, destination));

        const channelEffects = new Map<number, EffectConfig[]>();
        const routedEffects = new Map<number, EffectConfig[]>();

        // 1. Per-channel insert effects from mixer store
        const state = useMixerStore.getState();
        for (let ch = 0; ch < state.channels.length; ch++) {
          const effects = state.channels[ch].insertEffects;
          if (effects.length > 0) {
            channelEffects.set(ch, effects.map(e => ({ ...e, parameters: { ...e.parameters } })));
          }
        }

        // 2. Master effects aimed at channels (selectedChannels from the master
        //    FX panel, or a channelRole a preset gives, resolved for this song)
        const { useAudioStore } = await import('./useAudioStore');
        const { targetsChannels, channelRoleTargets } = await import('../engine/tone/sidechainKey');
        // The master FX quick switch bypasses these too, not only the global chain.
        const { masterEffects, masterEffectsBypassed } = useAudioStore.getState();
        for (const fx of masterEffectsBypassed ? [] : masterEffects) {
          if (fx.enabled && targetsChannels(fx)) {
            for (const ch of await channelRoleTargets(fx)) {
              const existing = routedEffects.get(ch) ?? [];
              existing.push({ ...fx, parameters: { ...fx.parameters } });
              routedEffects.set(ch, existing);
            }
          }
        }

        // 2b. The X/Y effect pad aimed at one channel: last in that channel's chain, not part of the song.
        const { padChannelTarget, PAD_CHANNEL_EFFECT } = await import('../engine/xypad/padSession');
        const padChannel = padChannelTarget();
        if (padChannel !== null) {
          routedEffects.set(padChannel, [...(routedEffects.get(padChannel) ?? []),
            { id: 'xy-pad', category: 'tonejs', type: PAD_CHANNEL_EFFECT as EffectConfig['type'], enabled: true, wet: 100, parameters: {} }]);
        }

        console.log(`[MixerStore] scheduleWasmEffectRebuild: rebuilding with ${channelEffects.size} channels having inserts, ${routedEffects.size} with routed master effects`);
        // 3. Groups, sends and delay compensation. Nothing in use: the same call as ever.
        const { useTrackerStore } = await import('./useTrackerStore');
        const { patternMixChannels } = await import('../lib/tracker/mixColumns');
        const { patterns } = useTrackerStore.getState();
        const mixCells = patternMixChannels(patterns);
        // Effects of the instruments the module player sounds; none leaves the calls below as they were.
        const { useInstrumentStore } = await import('./useInstrumentStore');
        const { enginePlaysInstrument } = await import('../engine/replayer/hybridInstruments');
        const { songVolumeGain } = await import('../engine/instrumentSongVolume');
        const { useFormatStore } = await import('./useFormatStore');
        const song = useFormatStore.getState();
        const { useAutomationStore } = await import('./useAutomationStore');
        const { instrumentFxWithLanes } = await import('../engine/automation/InstrumentFxAutomationParams');
        const instrumentEffects = groupInstrumentEffects(useInstrumentStore.getState().instruments, patterns,
          (instrument) => enginePlaysInstrument(instrument, song), instrumentFxWithLanes(useAutomationStore.getState().curves), songVolumeGain);
        const panned = mgr.pannedChannels?.() ?? new Set<number>();
        if (mixCells.size === 0 && panned.size === 0 && state.groups.length === 0 && !state.delayCompensation && !state.channels.some((c) => c.sendLevels.some((l) => l > 0))) {
          if (instrumentEffects.length > 0) await mgr.rebuild(channelEffects, engine, routedEffects, undefined, instrumentEffects);
          else await mgr.rebuild(channelEffects, engine, routedEffects);
        } else {
          const routes = slotRoutes(state, engine.getAudioContext()?.sampleRate ?? 48000, mixCells, panned);
          await mgr.rebuild(channelEffects, engine, routedEffects, { routes, groupInput: (id) => getToneEngine().mixerGroupInput(id), pannedInput: (group) => getToneEngine().pannedSlotInput(group) }, instrumentEffects);
        }
        _slottedInstruments = instrumentEffects;
        if (!_watchingPlacements) {
          _watchingPlacements = true;
          useTrackerStore.subscribe((s, prev) => rebuildOnNewPlacement(s.patterns, prev.patterns));
        }
        rebuildOnNewPlacement(useTrackerStore.getState().patterns, patterns); // edits made while the slots were built
        const channelsWithoutSlot = [...(mgr.channelsWithoutSlot ?? [])];
        if (channelsWithoutSlot.join() !== useMixerStore.getState().channelsWithoutSlot.join()) useMixerStore.setState({ channelsWithoutSlot });
      } catch (e) {
        console.warn('[MixerStore] Failed to rebuild WASM per-channel effects:', e);
      } finally {
        _wasmRebuildRunning = false;
        if (_wasmRebuildAgain) {
          _wasmRebuildAgain = false;
          scheduleWasmEffectRebuild();
        }
      }
    })();
  return _wasmRebuildCurrent;
}

// Forward effective mute state to TrackerReplayer's channelMuteMask.
// This is essential for WASM synth engines (FC, TFMX, etc.) whose audio
// bypasses per-channel Tone.Channel nodes and routes through synthBus.

// ── Cached engine references for mute forwarding ───────────────────────────
// Resolved once via dynamic import, then reused synchronously.
// Each engine is a singleton — hasInstance() guards against calling before init.

interface MuteMaskEngine {
  hasInstance(): boolean;
  getInstance(): { setMuteMask(mask: number): void };
}

interface GainEngine {
  hasInstance(): boolean;
  getInstance(): { setChannelGain(ch: number, gain: number): void };
}

interface ChannelOnEngine {
  hasInstance(): boolean;
  getInstance(): { setChannelOn(ch: number, on: boolean): void };
}

const _muteMaskEngineCache = new Map<string, { Engine: MuteMaskEngine; chLimit?: number }>();
const _gainEngineCache = new Map<string, { Engine: GainEngine; maxCh: number }>();
const _channelOnEngineCache = new Map<string, { Engine: ChannelOnEngine; maxCh: number }>();
// rAF-batched dubSend state writes. During slider drag, setChannelDubSend
// is called ~60x/sec. Each zustand setState triggers DubDeckStrip to
// re-render (it subscribes to `channels`). To keep the main thread free
// for the SID ScriptProcessor, we batch drag writes into one setState
// per frame. Last value per channel wins within a frame.
const _pendingDubSends = new Map<number, number>();
let _pendingDubRaf = 0;
let _pendingDubTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * Whether a flush is already on its way.
 *
 * A separate flag rather than "is either handle set", because a frame callback
 * can run SYNCHRONOUSLY — that is exactly what `dubSendRatchet.test.ts` does to
 * assert the store right after a write — and then `flush` finishes before the
 * handles it is supposed to clear have even been assigned. Tracking the
 * intention separately makes the ordering irrelevant.
 */
let _dubFlushScheduled = false;
/**
 * Backstop for the frame callback.
 *
 * A browser suspends `requestAnimationFrame` in a hidden tab, and the flush
 * below is the only thing that moves a dub send from the audio graph into the
 * store. So with the tab in the background the sends changed what you HEARD
 * and never reached the state: the Dub Deck faders read stale on return, and a
 * project saved in the meantime recorded the wrong send positions. Measured
 * 2026-09-18 — channel 1 had a live tap in the bus while the store still said
 * `dubSend: 0`.
 *
 * Long enough that a foreground drag still coalesces on the frame callback
 * (which wins the race at ~16 ms), short enough that a backgrounded session
 * stays honest.
 */
const DUB_SEND_FLUSH_BACKSTOP_MS = 250;
function scheduleDubSendStoreWrite(
  ch: number,
  amount: number,
  setter: (fn: (state: any) => void) => void,
): void {
  _pendingDubSends.set(ch, amount);
  if (_dubFlushScheduled) return;
  _dubFlushScheduled = true;
  // Arm the backstop FIRST, so a frame callback that runs inline still finds
  // it and clears it.
  _pendingDubTimer = setTimeout(flush, DUB_SEND_FLUSH_BACKSTOP_MS);
  if (typeof requestAnimationFrame !== 'undefined') {
    const id = requestAnimationFrame(flush);
    // Only keep the handle if the frame has not already been served.
    if (_dubFlushScheduled) _pendingDubRaf = id;
  }
  function flush(): void {
    _dubFlushScheduled = false;
    if (_pendingDubRaf && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(_pendingDubRaf);
    }
    if (_pendingDubTimer !== null) clearTimeout(_pendingDubTimer);
    _pendingDubRaf = 0;
    _pendingDubTimer = null;
    if (_pendingDubSends.size === 0) return;
    const updates = Array.from(_pendingDubSends.entries());
    _pendingDubSends.clear();
    setter((state: any) => {
      for (const [c, v] of updates) {
        // Guard the ELEMENT, not just the index. A write can land a frame
        // after the store was replaced — loading a song, an MCP call arriving
        // mid-transition — and `channels[c]` is then undefined even though the
        // array's length says otherwise. Crashed live on 2026-09-18:
        // "Cannot set properties of undefined (setting 'dubSend')", which
        // then took out every later write in the same frame.
        if (c < 0 || c >= state.channels.length) continue;
        if (!state.channels[c]) continue;
        state.channels[c].dubSend = v;
      }
    });
  }
}

let _engineCacheWarmedUp = false;

// Cached singleton refs populated during warm-up (avoids require() in runtime paths)
let _trackerReplayerMod: { getTrackerReplayer(): any } | null = null;
let _furnaceDispatchEngineRef: any = null;
let _sunVoxEngineRef: any = null;

// Helper to register a bitmask engine (and optionally gain engine) in the cache
function _regBitmask(name: string, Engine: any, chLimit?: number): void {
  if (Engine?.hasInstance) {
    _muteMaskEngineCache.set(name, { Engine, chLimit });
    // Only add to gain cache if the engine class actually has setChannelGain
    if (Engine.prototype?.setChannelGain) {
      _gainEngineCache.set(name, { Engine: Engine as unknown as GainEngine, maxCh: chLimit ?? 32 });
    }
  }
}

let _sidEditorMutes: typeof import('../lib/mixer/sidEditorMutes') | null = null;
let _resolveMuteRegistryReady: () => void = () => {};
/** Resolves once every engine the mute mask can reach is registered (tests). */
export const muteRegistryReady: Promise<void> = new Promise((resolve) => { _resolveMuteRegistryReady = resolve; });
/** Registry names the mute mask reaches, bitmask engines first (tests). */
export function muteMaskEngineNames(): string[] {
  return [..._muteMaskEngineCache.keys()];
}

// Eagerly warm up all engine imports so mute is synchronous.
// Each import uses a STATIC string path so Vite can properly resolve them.
void (async () => {
  const promises: Promise<void>[] = [
    // ── Bitmask engines (setMuteMask) ──────────────────────────────────────
    import('../engine/libopenmpt/LibopenmptEngine').then(m => _regBitmask('LibopenmptEngine', m.LibopenmptEngine)).catch(() => {}),
    import('../engine/uade/UADEEngine').then(m => _regBitmask('UADEEngine', m.UADEEngine, 4)).catch(() => {}),
    import('../engine/fc/FCEngine').then(m => _regBitmask('FCEngine', m.FCEngine)).catch(() => {}),
    import('../engine/soundmon/SoundMonEngine').then(m => _regBitmask('SoundMonEngine', m.SoundMonEngine)).catch(() => {}),
    import('../engine/jamcracker/JamCrackerEngine').then(m => _regBitmask('JamCrackerEngine', m.JamCrackerEngine)).catch(() => {}),
    import('../engine/ma/MaEngine').then(m => _regBitmask('MaEngine', m.MaEngine)).catch(() => {}),
    import('../engine/tfmx/TFMXEngine').then(m => _regBitmask('TFMXEngine', m.TFMXEngine)).catch(() => {}),
    import('../engine/sonix/SonixEngine').then(m => _regBitmask('SonixEngine', m.SonixEngine)).catch(() => {}),
    import('../engine/pretracker/PreTrackerEngine').then(m => _regBitmask('PreTrackerEngine', m.PreTrackerEngine)).catch(() => {}),
    import('../engine/pumatracker/PumaTrackerEngine').then(m => _regBitmask('PumaTrackerEngine', m.PumaTrackerEngine)).catch(() => {}),
    import('../engine/artofnoise/ArtOfNoiseEngine').then(m => _regBitmask('ArtOfNoiseEngine', m.ArtOfNoiseEngine)).catch(() => {}),
    import('../engine/steveturner/SteveTurnerEngine').then(m => _regBitmask('SteveTurnerEngine', m.SteveTurnerEngine)).catch(() => {}),
    import('../engine/sidmon1/SidMon1ReplayerEngine').then(m => _regBitmask('SidMon1ReplayerEngine', m.SidMon1ReplayerEngine)).catch(() => {}),
    import('../engine/sidmon1/SidMon1Engine').then(m => _regBitmask('SidMon1Engine', m.SidMon1Engine)).catch(() => {}),
    import('../engine/sidmon2/Sd2Engine').then(m => _regBitmask('Sd2Engine', m.Sd2Engine)).catch(() => {}),
    import('../engine/bd/BdEngine').then(m => _regBitmask('BdEngine', m.BdEngine)).catch(() => {}),
    import('../engine/futureplayer/FuturePlayerEngine').then(m => _regBitmask('FuturePlayerEngine', m.FuturePlayerEngine)).catch(() => {}),
    import('../engine/robhubbard/RobHubbardEngine').then(m => _regBitmask('RobHubbardEngine', m.RobHubbardEngine)).catch(() => {}),
    import('../engine/davidwhittaker/DavidWhittakerEngine').then(m => _regBitmask('DavidWhittakerEngine', m.DavidWhittakerEngine)).catch(() => {}),
    import('../engine/octamed/OctaMEDEngine').then(m => _regBitmask('OctaMEDEngine', m.OctaMEDEngine)).catch(() => {}),
    import('../engine/startrekker-am/StartrekkerAMEngine').then(m => _regBitmask('StartrekkerAMEngine', m.StartrekkerAMEngine)).catch(() => {}),
    import('../engine/sc68/Sc68Engine').then(m => _regBitmask('Sc68Engine', m.Sc68Engine)).catch(() => {}),
    import('../engine/eupmini/EupminiEngine').then(m => _regBitmask('EupminiEngine', m.EupminiEngine)).catch(() => {}),
    import('../engine/ixalance/IxalanceEngine').then(m => _regBitmask('IxalanceEngine', m.IxalanceEngine)).catch(() => {}),
    import('../engine/cpsycle/CpsycleEngine').then(m => _regBitmask('CpsycleEngine', m.CpsycleEngine)).catch(() => {}),
    import('../engine/organya/OrganyaEngine').then(m => _regBitmask('OrganyaEngine', m.OrganyaEngine)).catch(() => {}),
    import('../engine/sawteeth/SawteethEngine').then(m => _regBitmask('SawteethEngine', m.SawteethEngine)).catch(() => {}),
    import('../engine/pxtone/PxtoneEngine').then(m => _regBitmask('PxtoneEngine', m.PxtoneEngine)).catch(() => {}),
    import('../engine/symphonie/SymphonieEngine').then(m => _regBitmask('SymphonieEngine', m.SymphonieEngine)).catch(() => {}),
    import('../engine/zxtune/ZxtuneEngine').then(m => _regBitmask('ZxtuneEngine', m.ZxtuneEngine)).catch(() => {}),
    import('../engine/sonic-arranger/SonicArrangerEngine').then(m => _regBitmask('SonicArrangerEngine', m.SonicArrangerEngine)).catch(() => {}),
    import('../engine/digmug/DigMugEngine').then(m => _regBitmask('DigMugEngine', m.DigMugEngine)).catch(() => {}),
    import('../engine/deltamusic1/DeltaMusic1Engine').then(m => _regBitmask('DeltaMusic1Engine', m.DeltaMusic1Engine)).catch(() => {}),
    import('../engine/deltamusic2/DeltaMusic2Engine').then(m => _regBitmask('DeltaMusic2Engine', m.DeltaMusic2Engine)).catch(() => {}),
    import('../engine/soundfx/SoundFxEngine').then(m => _regBitmask('SoundFxEngine', m.SoundFxEngine)).catch(() => {}),
    import('../engine/gmc/GmcEngine').then(m => _regBitmask('GmcEngine', m.GmcEngine)).catch(() => {}),
    import('../engine/voodoo/VoodooEngine').then(m => _regBitmask('VoodooEngine', m.VoodooEngine)).catch(() => {}),
    import('../engine/soundcontrol/SoundControlEngine').then(m => _regBitmask('SoundControlEngine', m.SoundControlEngine)).catch(() => {}),
    import('../engine/instereo1/InStereo1Engine').then(m => _regBitmask('InStereo1Engine', m.InStereo1Engine)).catch(() => {}),
    import('../engine/instereo2/InStereo2Engine').then(m => _regBitmask('InStereo2Engine', m.InStereo2Engine)).catch(() => {}),
    import('../engine/futurecomposer/FutureComposerEngine').then(m => _regBitmask('FutureComposerEngine', m.FutureComposerEngine)).catch(() => {}),
    import('../engine/quadracomposer/QuadraComposerEngine').then(m => _regBitmask('QuadraComposerEngine', m.QuadraComposerEngine)).catch(() => {}),
    import('../engine/actionamics/ActionamicsEngine').then(m => _regBitmask('ActionamicsEngine', m.ActionamicsEngine)).catch(() => {}),
    import('../engine/activisionpro/ActivisionProEngine').then(m => _regBitmask('ActivisionProEngine', m.ActivisionProEngine)).catch(() => {}),
    import('../engine/facethemusic/FaceTheMusicEngine').then(m => _regBitmask('FaceTheMusicEngine', m.FaceTheMusicEngine)).catch(() => {}),
    import('../engine/ronklaren/RonKlarenEngine').then(m => _regBitmask('RonKlarenEngine', m.RonKlarenEngine)).catch(() => {}),
    import('../engine/v2m/V2MEngine').then(m => _regBitmask('V2MEngine', m.V2MEngine, 16)).catch(() => {}),
    import('../engine/fmplayer/FmplayerEngine').then(m => _regBitmask('FmplayerEngine', m.FmplayerEngine, 10)).catch(() => {}),
    import('../engine/hippelcoso/HippelCoSoEngine').then(m => _regBitmask('HippelCoSoEngine', m.HippelCoSoEngine, 32)).catch(() => {}),

    // ── Gain-only engines (setChannelGain, no setMuteMask) ─────────────────
    // These are still cached for the legacy fallback path, but the primary
    // lookup uses a globalThis registry that the engine instance writes to
    // on creation. The cache class can differ from the actual playing
    // class under Vite's dev-mode module duplication, so we can't rely on
    // cache.Engine.hasInstance() for these.
    import('../engine/hively/HivelyEngine').then(({ HivelyEngine }) => { _gainEngineCache.set('HivelyEngine', { Engine: HivelyEngine as unknown as GainEngine, maxCh: 16 }); }).catch(() => {}),
    import('../engine/klystrack/KlysEngine').then(({ KlysEngine }) => { _gainEngineCache.set('KlysEngine', { Engine: KlysEngine as unknown as GainEngine, maxCh: 32 }); }).catch(() => {}),
    import('../engine/cinter4/Cinter4Engine').then(({ Cinter4Engine }) => { _gainEngineCache.set('Cinter4Engine', { Engine: Cinter4Engine as unknown as GainEngine, maxCh: 4 }); }).catch(() => {}),
    import('../engine/suntronic/SunTronicSongEngine').then(({ SunTronicSongEngine }) => { _gainEngineCache.set('SunTronicSongEngine', { Engine: SunTronicSongEngine as unknown as GainEngine, maxCh: 4 }); }).catch(() => {}),

    // ── Channel on/off engine ──────────────────────────────────────────────
    import('../engine/musicline/MusicLineEngine').then(({ MusicLineEngine }) => { _channelOnEngineCache.set('MusicLineEngine', { Engine: MusicLineEngine as unknown as ChannelOnEngine, maxCh: 8 }); }).catch(() => {}),

    // ── TrackerReplayer — main mute mask + SID forwarder ───────────────────
    import('../engine/TrackerReplayer').then((mod) => { _trackerReplayerMod = mod as any; }).catch(() => {}),

    // ── FurnaceDispatchEngine — per-channel mute ───────────────────────────
    import('../engine/furnace-dispatch/FurnaceDispatchEngine').then((mod) => { _furnaceDispatchEngineRef = mod.FurnaceDispatchEngine; }).catch(() => {}),

    // ── SID editors (GT Ultra, SF2, CheeseCutter) — their stores own the mutes ──
    import('../lib/mixer/sidEditorMutes').then((mod) => { _sidEditorMutes = mod; }).catch(() => {}),

    // ── SunVoxEngine — for VU polling ──────────────────────────────────────
    import('../engine/sunvox/SunVoxEngine').then((mod) => { _sunVoxEngineRef = mod.SunVoxEngine; }).catch(() => {}),
  ];

  await Promise.allSettled(promises);
  // One source: the engine registry. Every descriptor whose class can mute
  // joins the caches. The hand list above predates FredReplayer2, Oktalyzer,
  // Dss, Synthesis, SoundFactory2 and Asap - all with setMuteMask, none ever
  // handed a mask, so solo and mute did nothing on a Fred Editor song
  // (2026-10-03). Deduplicated by class: the list names classes, the registry
  // names descriptors, and one engine must not take the mask twice.
  try {
    // WASM_ENGINES lives in wasmEngineRegistry, which imports nothing that
    // leads back here. NativeEngineRouting re-exports it but sits on an import
    // cycle with this store, so its namespace can still be mid-evaluation
    // (WASM_ENGINES uninitialised) when this warm-up runs; importing the
    // defining module removes the cycle instead of polling for it.
    const { WASM_ENGINES } = await import('../engine/replayer/wasmEngineRegistry');
    const { collectMuteRegistrations } = await import('../lib/mixer/engineMuteRegistry');
    const known = new Set<unknown>([..._muteMaskEngineCache.values()].map(v => v.Engine));
    const knownGain = new Set<unknown>([..._gainEngineCache.values()].map(v => v.Engine));
    for (const r of await collectMuteRegistrations(WASM_ENGINES)) {
      if (r.bitmask && !known.has(r.Engine)) { _muteMaskEngineCache.set(r.key, { Engine: r.Engine as unknown as MuteMaskEngine }); known.add(r.Engine); }
      if (r.gain && !knownGain.has(r.Engine)) { _gainEngineCache.set(r.key, { Engine: r.Engine as unknown as GainEngine, maxCh: 32 }); knownGain.add(r.Engine); }
    }
  } catch (e) {
    console.warn('[Mixer] engine registry mute registration failed:', e);
  }
  _engineCacheWarmedUp = true;
  _resolveMuteRegistryReady();
})();


/** The mute mask the mixer's channel state means for a bitmask engine: bit N set = channel N audible (mute wins over solo). */
export function mixerAudibleMask(channels: ReadonlyArray<Pick<MixerChannelState, 'muted' | 'soloed'>>, isSoloing: boolean): number {
  let mask = 0;
  for (let i = 0; i < Math.min(channels.length, 32); i++) {
    const effectiveMute = isChannelSilenced(channels[i].muted, channels[i].soloed, isSoloing);
    if (!effectiveMute) mask |= (1 << i);
  }
  return mask;
}

function forwardReplayerMuteMask(channels: readonly MixerChannelState[], isSoloing: boolean): void {
  const mask = mixerAudibleMask(channels, isSoloing);

  // Forward to TrackerReplayer (affects ToneEngine note triggering)
  if (_trackerReplayerMod) {
    try {
      _trackerReplayerMod.getTrackerReplayer().setChannelMuteMask(mask);
    } catch (e: any) {
      console.warn('[Mixer] TrackerReplayer.setChannelMuteMask error:', e?.message);
    }
  } else {
    console.warn('[Mixer] _trackerReplayerMod is null — warm-up not complete?');
  }

  if (!_engineCacheWarmedUp) {
    console.warn('[Mixer] engine cache not warmed up yet');
    return;
  }

  // Bitmask engines (setMuteMask)
  for (const [, { Engine, chLimit }] of _muteMaskEngineCache) {
    try {
      if (Engine.hasInstance()) {
        const m = chLimit ? mask & ((1 << chLimit) - 1) : mask;
        Engine.getInstance().setMuteMask(m);
      }
    } catch (e: any) {
      console.warn('[Mixer] setMuteMask error:', e?.message);
    }
  }

  // Gain-based engines (setChannelGain)
  // Globally-registered active engines take precedence — bypasses Vite
  // module duplication where the cached class differs from the one playing.
  type GainOnly = { setChannelGain(ch: number, gain: number): void };
  const g = globalThis as {
    __devilboxActiveHivelyEngine?: GainOnly | null;
    __devilboxActiveKlysEngine?: GainOnly | null;
    __devilboxActiveCinter4Engine?: GainOnly | null;
  };
  const broadcasted = new Set<GainOnly>();
  const broadcast = (inst: GainOnly, maxCh: number) => {
    if (broadcasted.has(inst)) return;
    broadcasted.add(inst);
    for (let ch = 0; ch < maxCh; ch++) {
      const gain = (mask & (1 << ch)) !== 0 ? 1.0 : 0.0;
      inst.setChannelGain(ch, gain);
    }
  };
  if (g.__devilboxActiveHivelyEngine) broadcast(g.__devilboxActiveHivelyEngine, 16);
  if (g.__devilboxActiveKlysEngine) broadcast(g.__devilboxActiveKlysEngine, 32);
  if (g.__devilboxActiveCinter4Engine) broadcast(g.__devilboxActiveCinter4Engine, 4);
  for (const [, { Engine, maxCh }] of _gainEngineCache) {
    try {
      if (Engine.hasInstance()) {
        const inst = Engine.getInstance() as GainOnly;
        broadcast(inst, maxCh);
      }
    } catch (e: any) {
      console.warn('[Mixer] setChannelGain error:', e?.message);
    }
  }

  // Channel on/off engines
  for (const [, { Engine, maxCh }] of _channelOnEngineCache) {
    try {
      if (Engine.hasInstance()) {
        const inst = Engine.getInstance();
        for (let ch = 0; ch < maxCh; ch++) {
          inst.setChannelOn(ch, (mask & (1 << ch)) !== 0);
        }
      }
    } catch (e: any) {
      console.warn('[Mixer] setChannelOn error:', e?.message);
    }
  }

  if (_sidEditorMutes) {
    try {
      _sidEditorMutes.forwardSidEditorMutes(useFormatStore.getState().editorMode, mask);
    } catch (e: any) {
      console.warn('[Mixer] SID editor mute error:', e?.message);
    }
  }

  // C64 SID: instance-based (not singleton), access via replayer
  if (_trackerReplayerMod) {
    try {
      const sidEngine = _trackerReplayerMod.getTrackerReplayer().getC64SIDEngine();
      if (sidEngine) {
        sidEngine.setMuteMask(mask); // 3 voices per SID chip (C64SIDEngine takes the song's)
      }
    } catch { /* replayer not initialized */ }
  }
}

// ── SunVox mute bridge ─────────────────────────────────────────────────────
// Instead of require() (which can return wrong module instances in Vite ESM),
// the SunVox engine registers itself here when a song loads.
let _sunVoxMuteBridge: {
  engine: { muteModule(h: number, m: number): void; unmuteModule(h: number, m: number): void; setModuleMuteState(h: number, u: number[], m: number[]): void };
  getHandle: () => number;
  getInstruments: () => any[];
  /** Generators whose instrument was swapped for another synth: hybrid playback sounds their notes. */
  getSwappedModules: () => number[];
  getPattern: () => any | null;
} | null = null;
/** Swapped generators the song handle was last told to mute, so that a swap back can sound again. */
let _mutedSwappedModules: number[] = [];

// ── SunVox VU meter polling ────────────────────────────────────────────────
// Polls module scope data at ~15Hz and feeds per-channel RMS levels into
// ToneEngine's realtime channel levels (picked up by mixer VU meters).
let _sunVoxVuInterval: ReturnType<typeof setInterval> | null = null;
let _sunVoxVuInFlight = false;

function startSunVoxVuPolling(): void {
  if (_sunVoxVuInterval) return;
  _sunVoxVuInterval = setInterval(pollSunVoxLevels, 67); // ~15Hz
}

function stopSunVoxVuPolling(): void {
  if (_sunVoxVuInterval) {
    clearInterval(_sunVoxVuInterval);
    _sunVoxVuInterval = null;
  }
  _sunVoxVuInFlight = false;
}

function pollSunVoxLevels(): void {
  if (_sunVoxVuInFlight || !_sunVoxMuteBridge) return;
  const bridge = _sunVoxMuteBridge;
  const handle = bridge.getHandle();
  if (handle < 0) return;

  // Build channel→moduleId mapping
  const pattern = bridge.getPattern();
  if (!pattern) return;
  const instruments = bridge.getInstruments();
  const channels = pattern.channels as { instrumentId?: number }[];
  const moduleIds: number[] = [];
  const channelMap: number[] = []; // index into moduleIds → channel index

  for (let i = 0; i < channels.length; i++) {
    const instrId = channels[i]?.instrumentId;
    const inst = instruments.find((ins: { id: number }) => ins.id === instrId);
    const modId = inst?.sunvox?.noteTargetModuleId as number | undefined;
    if (modId !== undefined && modId >= 0) {
      // Check if this moduleId is already in the list
      let existing = moduleIds.indexOf(modId);
      if (existing === -1) {
        existing = moduleIds.length;
        moduleIds.push(modId);
      }
      channelMap[i] = existing;
    } else {
      channelMap[i] = -1;
    }
  }

  if (moduleIds.length === 0) return;

  _sunVoxVuInFlight = true;

  // Use cached SunVox engine ref from warm-up
  try {
    if (!_sunVoxEngineRef || !_sunVoxEngineRef.hasInstance()) { _sunVoxVuInFlight = false; return; }
    const engine = _sunVoxEngineRef.getInstance();
    engine.getModuleLevels(handle, moduleIds).then((levels: Float32Array) => {
      _sunVoxVuInFlight = false;
      if (!_sunVoxMuteBridge || levels.length === 0) return;
      // Map module levels back to per-channel levels
      const chLevels: number[] = new Array(channels.length).fill(0);
      for (let i = 0; i < channels.length; i++) {
        const idx = channelMap[i];
        if (idx >= 0 && idx < levels.length) {
          chLevels[i] = levels[idx];
        }
      }
      try {
        getToneEngine().updateRealtimeChannelLevels(chLevels);
      } catch { /* ToneEngine not ready */ }
    }).catch(() => {
      _sunVoxVuInFlight = false;
    });
  } catch {
    _sunVoxVuInFlight = false;
  }
}

/** Called by SunVoxModularSynth when a song loads to register the mute bridge */
export function registerSunVoxMuteBridge(bridge: typeof _sunVoxMuteBridge): void {
  _sunVoxMuteBridge = bridge;
  _mutedSwappedModules = [];
  startSunVoxVuPolling();
}

/** Called when SunVox song is unloaded */
export function unregisterSunVoxMuteBridge(): void {
  stopSunVoxVuPolling();
  _sunVoxMuteBridge = null;
}

function hasActiveSunVoxSong(): boolean {
  return _sunVoxMuteBridge !== null && _sunVoxMuteBridge.getHandle() >= 0;
}

// Lazy reference to Furnace engine — uses cached ref from warm-up
function getFurnaceDispatchEngine(): any {
  return _furnaceDispatchEngineRef;
}

/**
 * Get the active WASM engine instance that supports setChannelGain, if any.
 * Iterates the warm-up cache — only one engine will have an active instance at a time.
 */
export function getActiveGainEngine(): { setChannelGain(ch: number, gain: number): void } | null {
  // Prefer the globally-registered active instance — bypasses Vite module
  // duplication where the cached Engine class differs from the one that
  // actually plays the song, leaving Engine.hasInstance() permanently false.
  const g = globalThis as {
    __devilboxActiveHivelyEngine?: { setChannelGain(ch: number, gain: number): void } | null;
    __devilboxActiveKlysEngine?: { setChannelGain(ch: number, gain: number): void } | null;
    __devilboxActiveCinter4Engine?: { setChannelGain(ch: number, gain: number): void } | null;
  };
  if (g.__devilboxActiveHivelyEngine) return g.__devilboxActiveHivelyEngine;
  if (g.__devilboxActiveKlysEngine) return g.__devilboxActiveKlysEngine;
  if (g.__devilboxActiveCinter4Engine) return g.__devilboxActiveCinter4Engine;
  if (!_engineCacheWarmedUp) return null;
  for (const [, { Engine }] of _gainEngineCache) {
    try {
      if (Engine.hasInstance()) return Engine.getInstance() as any;
    } catch { /* not ready */ }
  }
  return null;
}

/**
 * Forward effective channel gain to the active WASM engine.
 * Computes gain from volume + mute/solo state and sends to the engine.
 */
function forwardSunVoxModuleMute(channels: readonly MixerChannelState[], isSoloing: boolean): void {
  try {
    if (!_sunVoxMuteBridge) return;
    const bridge = _sunVoxMuteBridge;
    const engine = bridge.engine;
    const handle = bridge.getHandle();
    if (handle < 0) return;

    const swapped = bridge.getSwappedModules();
    for (const id of _mutedSwappedModules) if (!swapped.includes(id)) engine.unmuteModule(handle, id);
    _mutedSwappedModules = swapped;
    // The generator alone, not its chain: other generators can share the effects behind it.
    const muteSwapped = () => { for (const id of swapped) engine.muteModule(handle, id); };

    const pattern = bridge.getPattern();
    if (!pattern) { muteSwapped(); return; }
    const instruments = bridge.getInstruments();

    // Collect SunVox root module IDs into unmuted/muted lists.
    // The worklet walks the graph downstream from each root to mute entire signal chains.
    // Shared modules (e.g. reverb used by multiple channels) stay unmuted if ANY chain is active.
    const unmutedRoots: number[] = [];
    const mutedRoots: number[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < pattern.channels.length; i++) {
      const ch = channels[i];
      if (!ch) continue;
      const instrId = pattern.channels[i]?.instrumentId;
      const inst = instruments.find((ins: { id: number }) => ins.id === instrId);
      if (!inst?.sunvox?.noteTargetModuleId && inst?.sunvox?.noteTargetModuleId !== 0) continue;
      const modId = inst.sunvox.noteTargetModuleId as number;
      if (seen.has(modId)) continue; // Already handled by a previous channel
      seen.add(modId);
      const effectiveMute = isChannelSilenced(ch.muted, ch.soloed, isSoloing);
      // Check if ANY channel targeting this module is unmuted
      let anyUnmuted = !effectiveMute;
      if (!anyUnmuted) {
        for (let j = i + 1; j < pattern.channels.length; j++) {
          const ch2 = channels[j];
          if (!ch2) continue;
          const instrId2 = pattern.channels[j]?.instrumentId;
          const inst2 = instruments.find((ins: { id: number }) => ins.id === instrId2);
          if (inst2?.sunvox?.noteTargetModuleId !== modId) continue;
          const mute2 = isChannelSilenced(ch2.muted, ch2.soloed, isSoloing);
          if (!mute2) { anyUnmuted = true; break; }
        }
      }
      if (anyUnmuted) unmutedRoots.push(modId);
      else mutedRoots.push(modId);
    }

    // Send full mute state to worklet — it walks the graph and handles shared modules
    engine.setModuleMuteState(handle, unmutedRoots, mutedRoots);
    muteSwapped(); // last: a generator can sit in the chain of an audible one
  } catch (err) {
    console.warn('[Mixer] forwardSunVoxModuleMute error:', err);
  }
}

export function muteUsesMuteMaskOnly(editorMode: string): boolean {
  return editorMode === 'classic';
}

function forwardWasmChannelGain(ch: number, channels: readonly MixerChannelState[], isSoloing: boolean): void {
  const fmt = useFormatStore.getState();

  // Furnace uses mute API (binary on/off)
  if (fmt.editorMode === 'furnace') {
    try {
      const eng = getFurnaceDispatchEngine();
      if (eng) {
        const c = channels[ch];
        const effectiveMute = isChannelSilenced(c.muted || c.volume <= 0, c.soloed, isSoloing);
        eng.getInstance().mute(ch, effectiveMute);
      }
    } catch (e: any) {
      console.warn('[Mixer] Furnace mute error:', e?.message);
    }
    return;
  }

  // SunVox songs: mute/unmute at the module level inside the WASM
  if (hasActiveSunVoxSong()) {
    forwardSunVoxModuleMute(channels, isSoloing);
    return;
  }

  // LibOpenMPT / classic tracker formats mute through TrackerReplayer's
  // channel mask path (forwardReplayerMuteMask), not through a gain-only API.
  // Warning here only creates noise during intentional channel mutes.
  if (muteUsesMuteMaskOnly(fmt.editorMode)) return;

  // Other WASM engines use gain API (0.0 - 1.0)
  const gainEngine = getActiveGainEngine();
  if (gainEngine) {
    try {
      const c = channels[ch];
      const effectiveMute = isChannelSilenced(c.muted, c.soloed, isSoloing);
      const gain = effectiveMute ? 0 : c.volume;
      gainEngine.setChannelGain(ch, gain);
    } catch (e: any) {
      console.warn('[Mixer] setChannelGain error:', e?.message);
    }
  } else {
    console.warn(`[Mixer] forwardWasmChannelGain ch${ch}: no active gain engine — mute may not reach WASM`);
  }
}

/**
 * Forward all channel gains/mutes to the active WASM engine.
 */
function forwardAllWasmChannelGains(channels: readonly MixerChannelState[], isSoloing: boolean): void {
  const fmt = useFormatStore.getState();

  // Furnace uses mute API
  if (fmt.editorMode === 'furnace') {
    try {
      const eng = getFurnaceDispatchEngine();
      if (eng) {
        const engine = eng.getInstance();
        channels.forEach((c, i) => {
          const effectiveMute = isChannelSilenced(c.muted || c.volume <= 0, c.soloed, isSoloing);
          engine.mute(i, effectiveMute);
        });
      }
    } catch (e: any) {
      console.warn('[Mixer] Furnace mute-all error:', e?.message);
    }
    return;
  }

  // SunVox songs: mute/unmute at the module level
  if (hasActiveSunVoxSong()) {
    forwardSunVoxModuleMute(channels, isSoloing);
    return;
  }

  // Other WASM engines use gain API
  const gainEngine = getActiveGainEngine();
  if (gainEngine) {
    try {
      channels.forEach((c, i) => {
        const effectiveMute = isChannelSilenced(c.muted, c.soloed, isSoloing);
        const gain = effectiveMute ? 0 : c.volume;
        gainEngine.setChannelGain(i, gain);
      });
    } catch (e: any) {
      console.warn('[Mixer] setChannelGain-all error:', e?.message);
    }
  }
}

// ── Sync mute/solo state to pattern channels for visual rendering ──────────
// useMixerStore is the single source of truth for mute/solo.
// Pattern channel .muted/.solo are read-only mirrors used for rendering.
function syncMuteToPatternChannels(): void {
  // Use dynamic import to avoid circular dependency at module scope.
  // Both useMixerStore and useTrackerStore import each other — direct import would deadlock.
  import('./useTrackerStore').then(({ useTrackerStore }) => {
    const { channels } = useMixerStore.getState();
    const trackerState = useTrackerStore.getState();
    const numChannels = channels.length;

    const pattern = trackerState.patterns[trackerState.currentPatternIndex];
    if (!pattern) return;

    let needsUpdate = false;
    for (let i = 0; i < Math.min(pattern.channels.length, numChannels); i++) {
      if (pattern.channels[i].muted !== channels[i].muted ||
          pattern.channels[i].solo !== channels[i].soloed) {
        needsUpdate = true;
        break;
      }
    }
    if (!needsUpdate) return;

    useTrackerStore.setState((state: any) => {
      for (const pat of state.patterns) {
        for (let i = 0; i < Math.min(pat.channels.length, numChannels); i++) {
          pat.channels[i].muted = channels[i].muted;
          pat.channels[i].solo = channels[i].soloed;
        }
      }
    });
  }).catch(() => {
    // TrackerStore not ready
  });
}

export interface MixerChannelState {
  volume: number;   // 0–1, 1 = unity (0 dB)
  pan: number;      // -1..1
  muted: boolean;
  soloed: boolean;
  name: string;
  effects: [string | null, string | null]; // 2 FX slots: effect type name or null (legacy)
  insertEffects: EffectConfig[]; // Full insert effect chain. By hand up to MAX_INSERT_EFFECTS; a loaded preset or song keeps its whole chain
  sendLevels: number[]; // Send levels per return bus (0-1), indexed by bus number
  /** The mixer group this channel plays into, or null for the master. */
  outputGroup: number | null;
  dubSend: number;  // 0–1 send into shared DubBus (0 = no send, 1 = full send)
  dubRole: string | null; // User-set channel role override for AutoDub targeting. null = use classifier.
  /** Per-channel sound-shaping slot on the dub send (lib/dub/channelShape.ts). Replaced dubFilterMode. */
  dubShape: ChannelShapeKind;
  /** The slot's main parameter, in the kind's own unit (Hz, bits, ms, drive). Replaced dubFilterHz. */
  dubShapeValue: number;
  dubReverbSend: number;    // 0–1 dry spring send (bypasses echo, feeds spring directly)
  dubSweepAmount: number;   // 0–1 per-channel comb sweep wet level
  dubSweepRateHz: number;   // Comb sweep LFO rate (Hz)
  dubSweepDepthMs: number;  // Comb sweep LFO depth (ms)
  dubSweepFeedback: number; // Comb sweep feedback (0–0.9)
}

function defaultChannels(count = 16): MixerChannelState[] {
  return Array.from({ length: count }, (_, i) => ({
    volume: 1,
    pan: 0,
    muted: false,
    soloed: false,
    name: `CH ${i + 1}`,
    effects: [null, null],
    insertEffects: [],
    sendLevels: new Array<number>(NUM_SEND_BUSES).fill(0),
    outputGroup: null,
    dubSend: 0,               // dub bus send (0 = off)
    dubRole: null,            // auto — use classifier
    dubShape: 'off',
    dubShapeValue: CHANNEL_SHAPES.off.defaultValue,
    dubReverbSend: 0,
    dubSweepAmount: 0,
    dubSweepRateHz: 0.8,
    dubSweepDepthMs: 8,
    dubSweepFeedback: 0.5,
  }));
}

/** Convert 0-1 linear to dB: 0 → -60 dB, 0.5 → ≈-6 dB, 1 → 0 dB */
function toDb(v: number): number {
  return v <= 0 ? -60 : 20 * Math.log10(v);
}

/** Silently call ToneEngine — swallows errors when engine is not yet ready (e.g. in tests). */
function applyToEngine(fn: () => void): void {
  try {
    fn();
  } catch {
    // Engine not ready — ignore (tests, SSR, early init)
  }
}

export interface SendBusState {
  name: string;
  volume: number;    // 0-1 return level
  muted: boolean;
  effects: EffectConfig[];  // Return bus effect chain
}

function defaultSendBuses(): SendBusState[] {
  return Array.from({ length: NUM_SEND_BUSES }, (_, i) => ({ name: `Send ${String.fromCharCode(65 + i)}`, volume: 1, muted: false, effects: [] }));
}

/** Values read back from a song file. */
const finite = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
/** `ids`: the effect ids the song has used so far, over all its chains. */
const restoredChain = (fx: unknown, ids: Set<string>): EffectConfig[] => (Array.isArray(fx) ? withUniqueEffectIds(fx as EffectConfig[], ids) : []);

function restoredGroups(saved: MixerSnapshot['groups'], ids: Set<string>): MixerGroupState[] {
  const groups: MixerGroupState[] = [];
  for (const g of Array.isArray(saved) ? saved : []) {
    if (!g || typeof g.id !== 'number' || !Number.isInteger(g.id) || g.id < 1 || g.id > MAX_MIXER_GROUPS || groups.some((o) => o.id === g.id)) continue;
    groups.push({
      id: g.id,
      name: g.name || `Group ${g.id}`,
      volume: finite(g.volume, 1),
      pan: finite(g.pan, 0),
      muted: g.muted === true,
      soloed: g.soloed === true,
      insertEffects: restoredChain(g.insertEffects, ids),
    });
  }
  return groups;
}

interface MixerStoreState {
  channels: MixerChannelState[];
  sendBuses: SendBusState[];
  groups: MixerGroupState[];
  /** Delay the faster paths so all arrive together (lib/mixer/effectLatency for what is known). */
  delayCompensation: boolean;
  /** Channels the playing engine had no isolation slot left for: their effects, sends and group are not heard. Not saved. */
  channelsWithoutSlot: number[];
  domPanelVisible: boolean;
  isSoloing: boolean;
}

interface MixerStoreActions {
  setChannelVolume: (ch: number, vol: number) => void;
  setChannelPan: (ch: number, pan: number) => void;
  setChannelMute: (ch: number, muted: boolean, opts?: DubWriteOrigin) => void;
  setChannelSolo: (ch: number, soloed: boolean) => void;
  setChannelEffect: (ch: number, slot: 0 | 1, type: string | null) => void;
  toggleDomPanel: () => void;
  getInitialState: () => MixerStoreState;

  // Per-channel insert effects
  addChannelInsertEffect: (ch: number, effect: EffectConfig) => void;
  removeChannelInsertEffect: (ch: number, effectIndex: number) => void;
  toggleChannelInsertEffect: (ch: number, effectIndex: number) => void;
  updateChannelInsertEffect: (ch: number, effectIndex: number, updates: Partial<EffectConfig>) => void;

  // Dub bus send
  setChannelDubSend: (ch: number, amount: number, opts?: DubWriteOrigin) => void;
  /**
   * Move EVERY channel's dub send to one value — the master send.
   *
   * One action rather than a loop over `setChannelDubSend`, because moving the
   * master is one gesture. Driving it per channel meant sixteen dispatches,
   * sixteen whole-array scans and thirty-two dynamic `import()` calls for each
   * CC the fader sent, roughly a hundred times a second, and the fader was
   * "super laggy" (2026-09-23).
   */
  setAllChannelDubSends: (amount: number, opts?: DubWriteOrigin) => void;

  // Manual dub role override (null = auto, string = ChannelRole)
  setChannelDubRole: (ch: number, role: string | null) => void;

  // Per-channel dub mini-chain controls
  /**
   * Choose a channel's sound-shaping slot. `value` omitted = keep the current
   * value when the kind is unchanged, else the new kind's default.
   */
  setChannelDubShape: (ch: number, kind: ChannelShapeKind, value?: number, opts?: DubWriteOrigin) => void;
  setChannelDubReverbSend: (ch: number, amount: number) => void;
  setChannelDubSweepAmount: (ch: number, amount: number) => void;
  setChannelDubSweepParams: (ch: number, rateHz: number, depthMs: number, feedback: number) => void;
  /** Apply a full ChannelFxConfig to a channel (used by character preset loading). */
  applyChannelFxConfig: (ch: number, cfg: import('@/types/dub').ChannelFxConfig) => void;

  // Send levels
  setChannelSendLevel: (ch: number, sendIndex: number, level: number) => void;

  // Send bus return controls
  setSendBusVolume: (busIndex: number, volume: number) => void;
  setSendBusMute: (busIndex: number, muted: boolean) => void;

  // Insert chains of channels, groups and send buses
  addChainEffect: (target: MixerChainTarget, effect: EffectConfig) => void;
  removeChainEffect: (target: MixerChainTarget, effectIndex: number) => void;
  toggleChainEffect: (target: MixerChainTarget, effectIndex: number) => void;
  moveChainEffect: (target: MixerChainTarget, fromIndex: number, toIndex: number) => void;
  updateChainEffect: (target: MixerChainTarget, effectIndex: number, updates: Partial<EffectConfig>) => void;

  // Group buses
  addGroup: () => void;
  /** Its channels go back to the master. */
  removeGroup: (id: number) => void;
  updateGroup: (id: number, updates: Partial<Pick<MixerGroupState, 'name' | 'volume' | 'pan' | 'muted' | 'soloed'>>) => void;
  setChannelOutput: (ch: number, group: number | null) => void;
  setDelayCompensation: (on: boolean) => void;

  // Effect presets
  loadChannelInsertPreset: (ch: number, effects: EffectConfig[]) => void;

  /**
   * New patterns are in the tracker store: grow the strip list to `channelCount` (a 17-channel Neo Geo ext-FM
   * song must be mutable too) and put the mixer's mutes and solos on them. Clears nothing.
   */
  fitStrips: (channelCount: number) => void;
  /** Every channel's volume, pan, mute, solo, name and dub settings back to neutral (a new song). */
  resetChannelStrips: () => void;
  reapplyAllMutes: () => void;

  // Bulk load mixer state from saved project
  loadMixerState: (snapshot: MixerSnapshot) => void;
  /** Zero every channel's dub send — see the implementation for why. */
  resetDubSends: () => void;
  /** Clear every channel's performer dub role: an override belongs to one song. */
  resetDubRoles: () => void;
  /** Clear inserts, sends, send buses and groups (a new song starts with none; a .dbx restores its own). */
  resetInsertEffects: () => void;
}

/** Serializable mixer snapshot for .dbx persistence */
export interface MixerSnapshot {
  channels: Partial<MixerChannelState>[];
  /**
   * Written by saves made before 2026-10-20 and ignored on load. Master volume
   * belongs to useAudioStore.masterVolume alone; these saves almost always
   * carry the untouched default 1 (0 dB), and applying it reset the engine's
   * master to 0 dB behind the store, so the slider and the output disagreed.
   */
  master?: { volume: number };
  sendBuses?: Partial<SendBusState>[];
  /** Absent in saves made before 2026-12-22: no groups, no compensation. */
  groups?: Partial<MixerGroupState>[];
  delayCompensation?: boolean;
}

type MixerStore = MixerStoreState & MixerStoreActions;

function buildInitialState(): MixerStoreState {
  return {
    channels: defaultChannels(),
    sendBuses: defaultSendBuses(),
    groups: [],
    delayCompensation: false,
    channelsWithoutSlot: [],
    domPanelVisible: false,
    isSoloing: false,
  };
}

export const useMixerStore = create<MixerStore>()(
  immer((set, get) => {
    // Batched set for continuous controls (knobs/faders) — audio engine
    // updates happen immediately; only the Zustand state write is deferred
    // so React doesn't re-render 50+ subscribers on every mouse-move frame.
    const batch = createBatchedSet<MixerStore>(set as any);

    /** The channels as they sound: their group's mute and solo folded in. */
    const strips = (): { channels: readonly MixerChannelState[]; isSoloing: boolean } => {
      const { channels, groups, isSoloing } = get();
      return { channels: withGroupMutes(channels, groups), isSoloing };
    };

    /** Groups, outputs, sends and delay compensation into the audio graph. */
    const applyRouting = (): void => applyToEngine(() => getToneEngine().applyMixerRouting(get()));

    /** Every channel's stored dub reverb, sweep and shape into the dub chains already built. */
    const applyDubChains = (): void => applyToEngine(() => {
      const manager = getChannelRoutedEffectsManager();
      if (!manager) return;
      get().channels.forEach((_, ch) => {
        const fx = manager.getPerChannelFx(ch);
        if (fx) manager.seedPerChannelFx(ch, fx);
        manager.applyChannelShape(ch);
      });
    });

    const chainOf = (state: MixerStoreState, t: MixerChainTarget): EffectConfig[] | undefined =>
      t.kind === 'channel' ? state.channels[t.channel]?.insertEffects
        : t.kind === 'group' ? state.groups.find((g) => g.id === t.id)?.insertEffects
          : state.sendBuses[t.bus]?.effects;

    /** An effect came, went or was switched: channels have a second copy in the engine's slots, and the delays may differ. */
    const chainChanged = (t: MixerChainTarget): void => {
      const compensating = get().delayCompensation;
      if (compensating) applyRouting();
      if (t.kind === 'channel' || compensating) scheduleWasmEffectRebuild();
    };

    const clearChain = (t: MixerChainTarget): void => {
      const mgr = getChannelEffectsManager();
      for (let i = mgr.getEffects(chainKey(t)).length - 1; i >= 0; i--) mgr.removeEffect(chainKey(t), i);
    };

    return {
    ...buildInitialState(),

    getInitialState(): MixerStoreState {
      return buildInitialState();
    },

    setChannelVolume(ch: number, vol: number): void {
      // Immediate audio update
      applyToEngine(() => {
        getToneEngine().setMixerChannelVolume(ch, toDb(vol));
      });
      const { channels, isSoloing } = strips();
      forwardWasmChannelGain(ch, channels, isSoloing);
      // Batched store write
      batch(`ch${ch}-vol`, (state) => {
        state.channels[ch].volume = vol;
      });
    },

    setChannelPan(ch: number, pan: number): void {
      applyToEngine(() => {
        getToneEngine().setMixerChannelPan(ch, pan);
      });
      batch(`ch${ch}-pan`, (state) => {
        state.channels[ch].pan = pan;
      });
    },

    setChannelMute(ch: number, muted: boolean, opts?: DubWriteOrigin): void {
      // A move borrows the mute; the user OWNS it. Only a user write moves the
      // baseline a dub transient will restore to (see channelSendBaseline.ts).
      if (opts?.transient) dubSendBaselines.noteMoveMute(ch, muted);
      else dubSendBaselines.noteUserMute(ch, muted);
      set((state) => {
        state.channels[ch].muted = muted;
      });
      applyToEngine(() => {
        const { channels: chans, isSoloing: soloing } = strips();
        const effectiveMute = isChannelSilenced(chans[ch].muted, chans[ch].soloed, soloing);
        getToneEngine().setChannelMute(ch, effectiveMute);
      });
      const { channels: chans, isSoloing: soloing } = strips();
      forwardWasmChannelGain(ch, chans, soloing);
      forwardReplayerMuteMask(chans, soloing);
      syncMuteToPatternChannels();
    },

    setChannelSolo(ch: number, soloed: boolean): void {
      set((state) => {
        // Exclusive solo: soloing a channel clears every other solo (tracker
        // convention). Unsoloing touches only `ch`, so a loop that writes
        // `false` to the other channels (MCP solo_channel, export restore,
        // unmuteAllChannels) leaves the active solo in place.
        if (soloed) {
          state.channels.forEach((c, i) => {
            if (i !== ch) c.soloed = false;
          });
          for (const g of state.groups) g.soloed = false;
        }
        state.channels[ch].soloed = soloed;
        // Invariant: isSoloing is true exactly when some channel or group is soloed.
        state.isSoloing = anythingSoloed(state.channels, state.groups);
      });

      // Recompute effective mutes for all channels based on solo state
      get().reapplyAllMutes();
      if (get().groups.length > 0) applyRouting();
      syncMuteToPatternChannels();
    },

    fitStrips(channelCount: number): void {
      if (channelCount > get().channels.length) {
        set((state) => { state.channels.push(...defaultChannels(channelCount).slice(state.channels.length)); });
      }
      get().reapplyAllMutes();
      if (get().groups.length > 0) applyRouting();
      syncMuteToPatternChannels();
    },

    reapplyAllMutes(): void {
      const { channels, isSoloing } = strips();
      applyToEngine(() => {
        channels.forEach((c, i) => {
          const effectiveMute = isChannelSilenced(c.muted, c.soloed, isSoloing);
          try { getToneEngine().setChannelMute(i, effectiveMute); } catch { /* ok */ }
        });
      });
      forwardAllWasmChannelGains(channels, isSoloing);
      forwardReplayerMuteMask(channels, isSoloing);
    },

    setChannelEffect(ch: number, slot: 0 | 1, type: string | null): void {
      set((state) => {
        if (state.channels[ch]) {
          state.channels[ch].effects[slot] = type;
        }
      });
    },

    toggleDomPanel(): void {
      set((state) => {
        state.domPanelVisible = !state.domPanelVisible;
      });
    },

    // Per-channel insert effects
    addChannelInsertEffect(channel, effect): void { get().addChainEffect({ kind: 'channel', channel }, effect); },
    removeChannelInsertEffect(channel, effectIndex): void { get().removeChainEffect({ kind: 'channel', channel }, effectIndex); },
    toggleChannelInsertEffect(channel, effectIndex): void { get().toggleChainEffect({ kind: 'channel', channel }, effectIndex); },
    updateChannelInsertEffect(channel, effectIndex, updates): void { get().updateChainEffect({ kind: 'channel', channel }, effectIndex, updates); },

    addChainEffect(t, effect): void {
      const chain = chainOf(get(), t);
      if (!chain || chain.length >= MAX_INSERT_EFFECTS) return;
      const added = { ...effect, id: generateEffectId() };
      set((state) => { chainOf(state, t)!.push(added); });
      void getChannelEffectsManager().addEffect(chainKey(t), added);
      chainChanged(t);
    },

    removeChainEffect(t, effectIndex): void {
      if (!chainOf(get(), t)?.[effectIndex]) return;
      set((state) => { chainOf(state, t)!.splice(effectIndex, 1); });
      getChannelEffectsManager().removeEffect(chainKey(t), effectIndex);
      chainChanged(t);
    },

    toggleChainEffect(t, effectIndex): void {
      if (!chainOf(get(), t)?.[effectIndex]) return;
      set((state) => {
        const fx = chainOf(state, t)![effectIndex];
        fx.enabled = !fx.enabled;
      });
      getChannelEffectsManager().toggleEffect(chainKey(t), effectIndex);
      chainChanged(t);
    },

    moveChainEffect(t, fromIndex, toIndex): void {
      const chain = chainOf(get(), t);
      if (!chain?.[fromIndex] || !chain[toIndex]) return;
      set((state) => {
        const arr = chainOf(state, t)!;
        arr.splice(toIndex, 0, ...arr.splice(fromIndex, 1));
      });
      getChannelEffectsManager().moveEffect(chainKey(t), fromIndex, toIndex);
      chainChanged(t);
    },

    updateChainEffect(t, effectIndex, updates): void {
      const before = chainOf(get(), t)?.[effectIndex];
      if (!before) return;
      if (updates.enabled !== undefined && updates.enabled !== before.enabled) get().toggleChainEffect(t, effectIndex);
      if (updates.parameters === undefined && updates.wet === undefined) return;
      set((state) => {
        const fx = chainOf(state, t)![effectIndex];
        if (updates.parameters) fx.parameters = { ...fx.parameters, ...updates.parameters };
        if (updates.wet !== undefined) fx.wet = updates.wet;
      });

      // Push parameter/wet changes to both engines in real-time
      const chain = chainOf(get(), t)!;
      const cloned = structuredClone(chain[effectIndex]) as EffectConfig;
      getChannelEffectsManager().updateEffectParams(chainKey(t), effectIndex, cloned);
      if (t.kind === 'channel' && cloned.enabled) {
        // The slot holds the enabled effects only.
        const slotIndex = chain.slice(0, effectIndex).filter((fx) => fx.enabled).length;
        try {
          const mgr = getChannelRoutedEffectsManager();
          if (mgr?.hasActiveSlots) mgr.updateEffectParams(t.channel, slotIndex, cloned);
        } catch { /* manager not initialized yet */ }
      }
      if (cloned.parameters?.bpmSync === 1) {
        applyToEngine(() => { const engine = getToneEngine(); void engine.updateBpmSyncedEffects(engine.getBPM()); });
      }
      if (get().delayCompensation) chainChanged(t);
    },

    addGroup(): void {
      const { groups } = get();
      if (groups.length >= MAX_MIXER_GROUPS) return;
      let id = 1;
      while (groups.some((g) => g.id === id)) id++;
      set((state) => {
        state.groups.push({ id, name: `Group ${id}`, volume: 1, pan: 0, muted: false, soloed: false, insertEffects: [] });
      });
      applyRouting();
    },

    removeGroup(id): void {
      if (!get().groups.some((g) => g.id === id)) return;
      set((state) => {
        state.groups = state.groups.filter((g) => g.id !== id);
        for (const c of state.channels) if (c.outputGroup === id) c.outputGroup = null;
        state.isSoloing = anythingSoloed(state.channels, state.groups);
      });
      applyRouting();
      get().reapplyAllMutes();
      scheduleWasmEffectRebuild();
    },

    updateGroup(id, updates): void {
      if (!get().groups.some((g) => g.id === id)) return;
      set((state) => {
        if (updates.soloed) {
          // Exclusive, as on the channels.
          for (const g of state.groups) g.soloed = false;
          for (const c of state.channels) c.soloed = false;
        }
        Object.assign(state.groups.find((g) => g.id === id)!, updates);
        state.isSoloing = anythingSoloed(state.channels, state.groups);
      });
      applyRouting();
      if (updates.muted === undefined && updates.soloed === undefined) return;
      get().reapplyAllMutes();
      syncMuteToPatternChannels();
    },

    setChannelOutput(ch, group): void {
      const { channels, groups } = get();
      if (!channels[ch] || (group !== null && !groups.some((g) => g.id === group))) return;
      set((state) => { state.channels[ch].outputGroup = group; });
      applyRouting();
      get().reapplyAllMutes();
      scheduleWasmEffectRebuild();
    },

    setDelayCompensation(on): void {
      set((state) => { state.delayCompensation = on; });
      applyRouting();
      scheduleWasmEffectRebuild();
    },

    // Dub bus send — routes through the multi-output WASM worklet via
    // ChannelRoutedEffects. Tracker worklets (LibOpenMPT/Furnace/Hively/UADE)
    // dedicate outputs [5..36] to per-channel dub taps; the manager owns
    // those 32 GainNodes and lazily activates them as needed.
    //
    // Audio update fires immediately (smooth gain ramp). Zustand state
    // write is rAF-batched so rapid drag (60 calls/sec) produces at most
    // one React re-render per frame — prevents main-thread stalls that
    // cause SID ScriptProcessor audio stutter during slider drag.
    setChannelDubSend(ch: number, amount: number, opts?: DubWriteOrigin): void {
      if (isMissingDubChannel(ch, opts)) return;
      const clamped = Math.max(0, Math.min(1, amount));

      // Same rule as the mute above: a transient write is a move borrowing the
      // send, so it must not become the value the next move restores to. This
      // is what stopped sends ratcheting to 1.0 and pinning the Dub Deck's
      // master fader (which reads max-of-sends) at 100%.
      if (!opts?.transient) dubSendBaselines.noteUserSend(ch, clamped);

      // Audio update FIRST — immediate, never deferred.
      // SID mode: route to per-voice taps on the dub bus directly.
      let handledBySid = false;
      try {
        const dubBus = getActiveDubBus();
        if (dubBus?.setSidVoiceDubSend(ch, clamped)) {
          handledBySid = true;
        }
      } catch { /* not in SID mode or dub bus not ready */ }

      if (!handledBySid) {
        try {
          getChannelRoutedEffectsManager()?.setChannelDubSend(ch, clamped);
        } catch (e) {
          console.warn('[MixerStore] setChannelDubSend: manager unavailable', e);
        }
        try {
          getActiveDubBus()?.setWholeMixDubSend(ch, clamped);
        } catch { /* whole-mix fallback not active */ }
      }

      // Last send closing → drain the delay lines. DubBus.drainEchoContent()
      // was written for exactly this transition ("drain within one cycle
      // instead of sustaining indefinitely") but had no caller, so pulling
      // every send back to zero left whatever was circulating to circulate.
      // Read against the live store and treat `ch` as already written, since
      // the state update below is rAF-batched.
      try {
        if (clamped <= 0) {
          const chans = get().channels;
          const allClosed = chans.every((c, i) => i === ch || (c?.dubSend ?? 0) <= 0);
          if (allClosed) getActiveDubBus()?.drainEchoContent();
        }
      } catch { /* dub bus not ready */ }

      // Announce the write so the recorder can capture a fader ride.
      //
      // Only the user's own writes. A transient is a move BORROWING the send
      // and is already recorded as that move; recording it again here would
      // write a second, contradictory account of the same gesture (X5).
      if (!opts?.transient) {
        void import('@/lib/dub/channelSendStream').then(async ({ publishChannelSend }) => {
          // Same clock the router stamps its fires with, so a ride and the
          // moves around it line up on one timeline.
          const { getCurrentRow } = await import('@/engine/dub/dubGrid');
          publishChannelSend({
            channelId: ch,
            value: clamped,
            row: getCurrentRow(),
            source: opts?.source ?? 'live',
          });
        }).catch(() => { /* dub subsystem not loaded — nothing is listening */ });
      }

      // State update — rAF-batched so drag doesn't cause 60 re-renders/sec.
      scheduleDubSendStoreWrite(ch, clamped, set);
    },

    setAllChannelDubSends(amount: number, opts?: DubWriteOrigin): void {
      const clamped = Math.max(0, Math.min(1, amount));
      const strips = get().channels.length;
      // Closing reaches every strip, so a send left open by a wider pattern closes too.
      const count = clamped <= 0 ? strips : Math.min(strips, liveDubChannelCount());

      for (let ch = 0; ch < count; ch++) {
        if (!opts?.transient) dubSendBaselines.noteUserSend(ch, clamped);

        let handledBySid = false;
        try {
          if (getActiveDubBus()?.setSidVoiceDubSend(ch, clamped)) handledBySid = true;
        } catch { /* not in SID mode or dub bus not ready */ }

        if (!handledBySid) {
          try {
            getChannelRoutedEffectsManager()?.setChannelDubSend(ch, clamped);
          } catch (e) {
            console.warn('[MixerStore] setAllChannelDubSends: manager unavailable', e);
          }
          try {
            getActiveDubBus()?.setWholeMixDubSend(ch, clamped);
          } catch { /* whole-mix fallback not active */ }
        }

        scheduleDubSendStoreWrite(ch, clamped, set);
      }

      // Every send closed at once, so the check is a single comparison rather
      // than the per-channel scan `setChannelDubSend` has to do.
      if (clamped <= 0) {
        try { getActiveDubBus()?.drainEchoContent(); } catch { /* not ready */ }
      }

      // ONE publish, as the master (channelId -1). Publishing per channel
      // recorded the same ride into every channel's lane, so empty channels
      // showed copies of the drum channel's curve (2026-12-06). The recorder
      // writes it to the global lane, which replays through this action.
      if (!opts?.transient && count > 0) {
        void (async () => {
          const { publishChannelSend } = await import('@/lib/dub/channelSendStream');
          const { getCurrentRow } = await import('@/engine/dub/dubGrid');
          publishChannelSend({ channelId: -1, value: clamped, row: getCurrentRow(), source: opts?.source ?? 'live' });
        })().catch(() => { /* dub subsystem not loaded — nothing is listening */ });
      }
    },

    setChannelDubRole(ch: number, role: string | null): void {
      set((state) => {
        if (ch < 0 || ch >= state.channels.length) return;
        state.channels[ch].dubRole = role;
      });
    },

    setChannelDubShape(ch: number, kind: ChannelShapeKind, value?: number, opts?: DubWriteOrigin): void {
      const cur = get().channels[ch];
      if (!cur || !isChannelShapeKind(kind) || isMissingDubChannel(ch, opts)) return;
      // Off holds the amount (0..1) the knob shows while Off: an effect set Off
      // leaves its position there, and the next effect chosen from Off starts at it.
      const carried = kind === cur.dubShape ? cur.dubShapeValue
        : kind === 'off' ? channelShapeNormFromValue(cur.dubShape, cur.dubShapeValue)
        : cur.dubShape === 'off' ? channelShapeValueFromNorm(kind, cur.dubShapeValue)
        : undefined;
      const next = clampChannelShapeValue(kind, value ?? carried);
      // A lane replays its step every tick; an unchanged slot is not a write.
      if (kind === cur.dubShape && next === cur.dubShapeValue) return;
      set((state) => {
        state.channels[ch].dubShape = kind;
        state.channels[ch].dubShapeValue = next;
      });
      // The manager applies it; a channelShape move turns the slot through here too.
      try { getChannelRoutedEffectsManager()?.applyChannelShape(ch); } catch { /* engine not ready */ }
      if (!opts?.transient) {
        void (async () => {
          const { publishChannelShape } = await import('@/lib/dub/channelSendStream');
          const { getCurrentRow } = await import('@/engine/dub/dubGrid');
          publishChannelShape({ channelId: ch, kind, value: next, row: getCurrentRow(), source: opts?.source ?? 'live' });
        })().catch(() => { /* dub subsystem not loaded — nothing is listening */ });
      }
    },

    setChannelDubReverbSend(ch: number, amount: number): void {
      const clamped = Math.max(0, Math.min(1, amount));
      set((state) => {
        if (ch < 0 || ch >= state.channels.length) return;
        state.channels[ch].dubReverbSend = clamped;
      });
      try {
        const fx = getChannelRoutedEffectsManager()?.getPerChannelFx(ch);
        fx?.setReverbSend(clamped);
      } catch { /* ok */ }
    },

    setChannelDubSweepAmount(ch: number, amount: number): void {
      const clamped = Math.max(0, Math.min(1, amount));
      set((state) => {
        if (ch < 0 || ch >= state.channels.length) return;
        state.channels[ch].dubSweepAmount = clamped;
      });
      try {
        const fx = getChannelRoutedEffectsManager()?.getPerChannelFx(ch);
        fx?.setSweepAmount(clamped);
      } catch { /* ok */ }
    },

    setChannelDubSweepParams(ch: number, rateHz: number, depthMs: number, feedback: number): void {
      set((state) => {
        if (ch < 0 || ch >= state.channels.length) return;
        state.channels[ch].dubSweepRateHz = rateHz;
        state.channels[ch].dubSweepDepthMs = depthMs;
        state.channels[ch].dubSweepFeedback = feedback;
      });
      try {
        const fx = getChannelRoutedEffectsManager()?.getPerChannelFx(ch);
        if (fx) { fx.setSweepRate(rateHz); fx.setSweepDepth(depthMs); fx.setSweepFeedback(feedback); }
      } catch { /* ok */ }
    },

    applyChannelFxConfig(ch: number, cfg: import('@/types/dub').ChannelFxConfig): void {
      get().setChannelDubShape(ch, cfg.shape, cfg.shapeValue);
      get().setChannelDubReverbSend(ch, cfg.reverbSend);
      get().setChannelDubSweepAmount(ch, cfg.sweepAmount);
      if (cfg.sweepRateHz !== undefined || cfg.sweepDepthMs !== undefined || cfg.sweepFeedback !== undefined) {
        const cur = get().channels[ch];
        get().setChannelDubSweepParams(
          ch,
          cfg.sweepRateHz  ?? cur?.dubSweepRateHz  ?? 0.8,
          cfg.sweepDepthMs ?? cur?.dubSweepDepthMs ?? 8,
          cfg.sweepFeedback ?? cur?.dubSweepFeedback ?? 0.5,
        );
      }
    },

    // Send levels
    setChannelSendLevel(ch: number, sendIndex: number, level: number): void {
      const previous = get().channels[ch]?.sendLevels[sendIndex];
      if (previous === undefined || !Number.isFinite(level)) return;
      const clamped = Math.max(0, Math.min(1, level));
      set((state) => { state.channels[ch].sendLevels[sendIndex] = clamped; });
      applyToEngine(() => getSendBusManager().setSendLevel(ch, sendIndex, clamped));
      if ((previous > 0) === (clamped > 0)) return;
      // The first send gives the channel a path of its own in an engine that mixes itself; the last one gives it back.
      if (get().delayCompensation) applyRouting();
      scheduleWasmEffectRebuild();
    },

    // Send bus return controls
    setSendBusVolume(busIndex: number, volume: number): void {
      const clamped = Math.max(0, Math.min(1, volume));
      set((state) => {
        if (busIndex < 0 || busIndex >= state.sendBuses.length) return;
        state.sendBuses[busIndex].volume = clamped;
      });
      try { getSendBusManager().setBusVolume(busIndex, clamped); } catch { /* engine not ready */ }
    },

    setSendBusMute(busIndex: number, muted: boolean): void {
      set((state) => {
        if (busIndex < 0 || busIndex >= state.sendBuses.length) return;
        state.sendBuses[busIndex].muted = muted;
      });
      try { getSendBusManager().setBusMute(busIndex, muted); } catch { /* engine not ready */ }
    },

    // Effect presets — load a full effect chain onto a channel
    loadChannelInsertPreset(ch: number, effects: EffectConfig[]): void {
      if (!get().channels[ch]) return;
      const target: MixerChainTarget = { kind: 'channel', channel: ch };
      clearChain(target);
      const added = effects.map((fx) => ({ ...fx, id: generateEffectId() }));
      set((state) => { state.channels[ch].insertEffects = added; });
      for (const fx of added) void getChannelEffectsManager().addEffect(chainKey(target), fx);
      chainChanged(target);
    },

    /**
     * Put every channel's dub send back to zero.
     *
     * A send is a fader position on the desk for THIS song, and loading a new
     * one used to inherit whatever the last song left behind. Worse, the sends
     * are written back into the store from the AUDIO GRAPH by the ratchet
     * flush above, so what carried over was often not even a position anyone
     * chose — it was the residue of a move that rode the fader and stopped
     * somewhere.
     *
     * Reported 2026-09-22: opening the Dub Deck on a freshly loaded
     * jennipha.ahx, before pressing play, showed 45% / 25% / 43% / 25% on
     * channels nobody had touched. A dub producer starts with the sends down
     * and brings them up; the deck should open that way.
     *
     * The `.dbx` restore path is unaffected — it calls `loadMixerState` with
     * the sends the user saved, which is a position they DID choose.
     */
    resetDubSends(): void {
      set((state) => {
        for (const ch of state.channels) {
          if (ch) ch.dubSend = 0;
        }
      });
      dubSendBaselines.clear();
    },

    /**
     * Put every channel's dub role back to auto (classifier). The role select
     * is per channel index, so a song inherited the last song's overrides:
     * 2026-12-05 sleng teng (Kick, Sub Bass, Channel 3, Chords) showed
     * Skank / Skank / Lead / Drums. `.dbx` restore still brings back saved
     * roles through `loadMixerState`, which runs after this.
     */
    resetDubRoles(): void {
      set((state) => {
        for (const ch of state.channels) {
          if (ch) ch.dubRole = null;
        }
      });
    },

    /**
     * Put every channel strip back to neutral: a song without mixer data kept the volume, pan,
     * mute and solo of the song before it (MIXER-LEVELS-INHERITED, 2026-12-23). Runs before
     * resetInsertEffects, which takes the chains, sends and groups out of the audio. The mutes reach
     * the pattern channels when the new patterns land (fitStrips), never the outgoing song's.
     */
    resetChannelStrips(): void {
      batch.flush(); // a fader write still waiting for its frame would land on the new song
      set((state) => {
        state.channels = defaultChannels(state.channels.length).map((neutral, i) => {
          const { insertEffects, sendLevels, outputGroup } = state.channels[i];
          return { ...neutral, insertEffects, sendLevels, outputGroup };
        });
        state.isSoloing = anythingSoloed(state.channels, state.groups);
      });
      applyToEngine(() => {
        const engine = getToneEngine();
        get().channels.forEach((c, i) => {
          engine.setMixerChannelVolume(i, toDb(c.volume));
          engine.setMixerChannelPan(i, c.pan);
        });
      });
      get().reapplyAllMutes();
      applyDubChains();
    },

    /**
     * Clear every insert chain, send and group. Inserts sit on a channel index, so a
     * song inherited the last song's: 2026-12-10 SWINGIN1.MON (3 tracks) held
     * four chains the retired channel-insert Auto FX had written, every track
     * went into an isolation slot and a master effect aimed at track 1 seemed
     * not to take it out of the mix.
     */
    resetInsertEffects(): void {
      applyToEngine(() => getChannelRoutedEffectsManager()?.forgetCentredSlotPans?.());
      const { channels, groups, sendBuses, delayCompensation } = get();
      const inUse = groups.length > 0 || delayCompensation
        || channels.some((c) => c.insertEffects.length > 0 || c.sendLevels.some((l) => l > 0))
        || sendBuses.some((b) => b.effects.length > 0 || b.muted || b.volume !== 1);
      if (!inUse) return;
      channels.forEach((c, channel) => {
        if (c.insertEffects.length > 0) clearChain({ kind: 'channel', channel });
        c.sendLevels.forEach((l, bus) => { if (l > 0) applyToEngine(() => getSendBusManager().setSendLevel(channel, bus, 0)); });
      });
      sendBuses.forEach((b, bus) => {
        if (b.effects.length > 0) clearChain({ kind: 'send', bus });
        applyToEngine(() => { getSendBusManager().setBusVolume(bus, 1); getSendBusManager().setBusMute(bus, false); });
      });
      set((state) => {
        for (const c of state.channels) { c.insertEffects = []; c.sendLevels = c.sendLevels.map(() => 0); c.outputGroup = null; }
        state.sendBuses = defaultSendBuses();
        state.groups = [];
        state.delayCompensation = false;
        state.isSoloing = anythingSoloed(state.channels, []);
      });
      applyRouting();
      scheduleWasmEffectRebuild();
    },

    loadMixerState(snapshot: MixerSnapshot): void {
      get().resetInsertEffects(); // the outgoing chains leave the audio before the new ones come
      set((state) => {
        const effectIds = new Set<string>();
        state.groups = restoredGroups(snapshot.groups, effectIds);
        state.delayCompensation = snapshot.delayCompensation === true;
        // Merge saved channels over defaults (partial — older saves may lack newer fields)
        const defaults = defaultChannels();
        for (let i = 0; i < Math.min(snapshot.channels.length, state.channels.length); i++) {
          const base = defaults[i < defaults.length ? i : 0];
          const saved: Record<string, unknown> = { ...migrateMixerChannelShape(snapshot.channels[i]) };
          // A level saved as null/NaN (JSON writes NaN as null) keeps the default, never a silent 0.
          for (const k of Object.keys(saved)) {
            if (typeof (base as unknown as Record<string, unknown>)[k] === 'number' && !Number.isFinite(saved[k])) delete saved[k];
          }
          const channel = { ...base, ...(saved as Partial<MixerChannelState>) };
          channel.sendLevels = base.sendLevels.map((_, bus) => finite(channel.sendLevels?.[bus], 0));
          channel.insertEffects = restoredChain(channel.insertEffects, effectIds);
          if (!state.groups.some((g) => g.id === channel.outputGroup)) channel.outputGroup = null;
          state.channels[i] = channel;
        }
        if (snapshot.sendBuses) {
          const defaultBuses = defaultSendBuses();
          for (let i = 0; i < Math.min(snapshot.sendBuses.length, state.sendBuses.length); i++) {
            const bus = { ...defaultBuses[i], ...snapshot.sendBuses[i] };
            state.sendBuses[i] = { ...bus, volume: finite(bus.volume, 1), effects: restoredChain(bus.effects, effectIds) };
          }
        }
        state.isSoloing = anythingSoloed(state.channels, state.groups);
      });
      // Apply loaded state to audio engine
      const { channels, isSoloing } = strips();
      applyToEngine(() => {
        const engine = getToneEngine();
        channels.forEach((c, i) => {
          engine.setMixerChannelVolume(i, toDb(c.volume));
          engine.setMixerChannelPan(i, c.pan);
          const effectiveMute = isChannelSilenced(c.muted, c.soloed, isSoloing);
          try { engine.setChannelMute(i, effectiveMute); } catch { /* ok */ }
        });
      });
      forwardAllWasmChannelGains(channels, isSoloing);
      forwardReplayerMuteMask(channels, isSoloing);
      syncMuteToPatternChannels();
      applyDubChains();

      const loaded = get();
      const fill = (target: MixerChainTarget): void => {
        for (const fx of chainOf(loaded, target) ?? []) void getChannelEffectsManager().addEffect(chainKey(target), fx);
      };
      loaded.channels.forEach((c, channel) => {
        fill({ kind: 'channel', channel });
        c.sendLevels.forEach((l, bus) => { if (l > 0) applyToEngine(() => getSendBusManager().setSendLevel(channel, bus, l)); });
      });
      loaded.sendBuses.forEach((b, bus) => {
        fill({ kind: 'send', bus });
        applyToEngine(() => { getSendBusManager().setBusVolume(bus, b.volume); getSendBusManager().setBusMute(bus, b.muted); });
      });
      for (const g of loaded.groups) fill({ kind: 'group', id: g.id });
      applyRouting();
      scheduleWasmEffectRebuild();
    },
  };
  })
);

/**
 * Dev only: carry this store's data over a hot reload.
 *
 * Without it, editing anything the store imports transitively rebuilds the
 * store at its defaults and the loaded song disappears mid-session. See
 * `lib/dev/keepAcrossHmr.ts`.
 */
keepAcrossHmr(import.meta.hot, useMixerStore, 'mixer');

// Late binding for engine-layer readers. See `storeAccess.ts` for why this is
// a registry and not an import.
registerMixerStore(useMixerStore);
registerScheduleWasmEffectRebuild(scheduleWasmEffectRebuild);
