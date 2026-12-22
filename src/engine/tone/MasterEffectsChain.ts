import * as Tone from 'tone';
import { connectAudio } from './connectAudio';
import type { EffectConfig } from '@typedefs/instrument';
import { InstrumentFactory } from '../InstrumentFactory';
import { getNativeAudioNode } from '@utils/audio-context';
import { assembleMasterFxGraph } from './masterFxGraph';
import { refreshChannelIsolation, getChannelIsolationSnapshot, getChannelRoutedEffectsManager } from './ChannelRoutedEffects';
import { SIDECHAIN_KEY_DRUMS, resolveDrumKeyChannel, channelRoleTargets, onSongChange } from './sidechainKey';
import { tapWhileSounding } from '../audio/signalPresence';
import { SELF_TAPPED_EQ_TYPES } from '../audio/eqSpectrumTap';
import { setEffectWet } from './EffectParameterEngine';
import { withAmigaHead } from '@/constants/fxPresets';
import { isEightBitSongLoaded } from '@/lib/autoFx/loadedSongFamily';

export interface MasterEffectsContext {
  masterEffectsInput: Tone.Gain;
  blepInput: Tone.Gain;
  masterEffectsNodes: Tone.ToneAudioNode[];
  masterEffectConfigs: Map<string, { node: Tone.ToneAudioNode; config: EffectConfig }>;
  masterEffectAnalysers: Map<string, { pre: AnalyserNode; post: AnalyserNode; untap?: () => void }>;
  masterEffectsRebuildVersion: number;
  _isPlaying: boolean;
  _notifyNoiseEffectsPlaying: (playing: boolean) => void;
  applyEffectParametersDiff: (node: Tone.ToneAudioNode, type: string, changed: Record<string, number | string>) => void;
  updateBpmSyncedEffects: (bpm: number) => Promise<void>;
}

// Track previous external sidechain sources so we can disconnect them cleanly
const scExternalSources = new WeakMap<Tone.ToneAudioNode, AudioNode>();
// Track which sidechain effects use isolation taps (for cleanup on source change)
const scIsolationChannels = new WeakMap<Tone.ToneAudioNode, { channel: number; scInput: AudioNode }>();

// Lazy resolver for ToneEngine — avoids circular import deadlock
// (MasterEffectsChain is imported by ToneEngine, so dynamic import hangs)
type ChannelOutputGetter = (index: number) => { channel: Tone.Channel } | null;
type GainGetter = () => Tone.Gain;
let _getChannelOutput: ChannelOutputGetter | null = null;
let _getMasterEffectsInput: GainGetter | null = null;
let _getPostEffectsInput: GainGetter | null = null;

/** Called by ToneEngine during init to provide channel output access without circular import. */
export function registerSidechainResolver(
  getChannelOutput: ChannelOutputGetter,
  getMasterEffectsInput: GainGetter,
  getPostEffectsInput: GainGetter,
): void {
  _getChannelOutput = getChannelOutput;
  _getMasterEffectsInput = getMasterEffectsInput;
  _getPostEffectsInput = getPostEffectsInput;
}

/** Get the post-effects merge point (blepInput) for sidechain tap passthrough. */
export function getPostEffectsInput(): Tone.Gain | null {
  return _getPostEffectsInput?.() ?? null;
}

/**
 * The channels each channelRole effect resolved to at the last rebuild, by
 * effect id. An effect whose role finds no channel in this song (no drums
 * classified, or nothing but drums) runs on the whole mix instead of
 * vanishing.
 */
const roleTargets = new Map<string, number[]>();
/** The last rebuild handed effects to the isolation slots, so the next one must clear them even when it hands none. */
let slotsHoldMasterEffects = false;

/**
 * Whether the isolation slots hold master effects, or are about to: this
 * chain's hand-over (a slot build may still be pending) or the slots
 * themselves. The flag alone missed slots filled without this chain (a hot
 * reload of this module resets it), so a preset without channel effects left
 * the old ones running on their channels (2026-12-09).
 */
function slotsHoldOrAwaitMasterEffects(): boolean {
  return slotsHoldMasterEffects || (getChannelRoutedEffectsManager()?.holdsRoutedMasterEffects() ?? false);
}

/** Whether an effect runs on some channels (via isolation) rather than the whole mix. */
function isChannelTargeted(fx: EffectConfig): boolean {
  if (fx.channelRole !== undefined) return (roleTargets.get(fx.id)?.length ?? 0) > 0;
  return Array.isArray(fx.selectedChannels) && fx.selectedChannels.length > 0;
}

/** Nodes keyed on SIDECHAIN_KEY_DRUMS, re-resolved when a song loads. */
const autoKeyedNodes = new Set<Tone.ToneAudioNode>();
let songWatchInstalled = false;
/** Whether the last rebuild saw an 8-bit song (and so built the Amiga head). */
let lastEightBit = false;

/**
 * When the song changes, point every "Drums (auto)" key at its new drum
 * channel, and re-route effects aimed at a channel role.
 */
function watchSongForAutoRouting(): void {
  if (songWatchInstalled) return;
  songWatchInstalled = true;
  onSongChange(() => {
    for (const node of [...autoKeyedNodes]) {
      if ((node as { disposed?: boolean }).disposed) { autoKeyedNodes.delete(node); continue; }
      void wireMasterSidechain(node, SIDECHAIN_KEY_DRUMS);
    }
    // A channel role resolves differently per song, and may move its
    // effect between the whole mix and the channel-routed set.
    void Promise.all([import('../../stores/useAudioStore'), import('../ToneEngine')])
      .then(([{ useAudioStore }, { getToneEngine }]) => {
        const effects = useAudioStore.getState().masterEffects;
        // An 8-bit song gains the Amiga head, any other loses it.
        const eightBitChanged = isEightBitSongLoaded() !== lastEightBit;
        if (eightBitChanged || effects.some((fx) => fx.enabled && fx.channelRole !== undefined)) void getToneEngine().rebuildMasterEffects(effects);
      });
  });
}

/**
 * Give back the isolation tap a sidechain effect keyed on. A tap holds an
 * isolation slot, and a slot plays its channel straight to the mix, so a tap
 * left behind by a disposed effect keeps that channel past mute and solo.
 */
export function releaseSidechainTap(node: Tone.ToneAudioNode): void {
  const prevIso = scIsolationChannels.get(node);
  if (!prevIso) return;
  scIsolationChannels.delete(node);
  getChannelRoutedEffectsManager()?.removeSidechainTap(prevIso.channel, prevIso.scInput);
}

/**
 * Key a sidechain-capable effect (SidechainCompressor, …) on a tracker channel,
 * or on its own input when `sourceChannel` < 0. Used by the master chain and by
 * channel-routed effects (ChannelRoutedEffects.rebuild).
 */
export async function wireMasterSidechain(node: Tone.ToneAudioNode, sourceChannel: number): Promise<void> {
  if (!('getSidechainInput' in node)) return;

  // "Drums (auto)": key on whichever channel the classifier calls the drums,
  // and look again when the song changes.
  // Only an explicit "Own input" (-1) keys the effect on itself. A channel or
  // drums key that cannot be tapped (nothing playing yet, no drum channel)
  // leaves the key SILENT: self-keying there turned a kick ducker with a
  // 150 Hz key filter into a permanent bass compressor (-11.4 dB at 100 Hz,
  // measured 2026-09-29).
  const ownInput = sourceChannel < 0 && sourceChannel !== SIDECHAIN_KEY_DRUMS;
  if (sourceChannel === SIDECHAIN_KEY_DRUMS) {
    autoKeyedNodes.add(node);
    watchSongForAutoRouting();
    sourceChannel = await resolveDrumKeyChannel();
  } else {
    autoKeyedNodes.delete(node);
  }

  const scInput = (node as any).getSidechainInput() as Tone.Gain;
  const rawScInput = getNativeAudioNode(scInput);
  if (!rawScInput) return;

  // Disconnect previous external source (Tone.js channel output)
  const prevSource = scExternalSources.get(node);
  if (prevSource) {
    try { prevSource.disconnect(rawScInput); } catch { /* already disconnected */ }
    scExternalSources.delete(node);
  }

  // Release previous isolation tap (WASM channel isolation)
  releaseSidechainTap(node);

  // Enable/disable self-route (input→sidechain) based on mode
  if ('setSelfSidechain' in node) {
    (node as any).setSelfSidechain(ownInput);
  }

  if (sourceChannel < 0 || isNaN(sourceChannel)) return;

  let connected = false;

  // Try 1: the playing engine's per-channel outputs - an isolation slot, or the
  // channel's copy output on engines without slots (ChannelRoutedEffects
  // addSidechainTap). WASM engines mix all channels inside the worklet; their
  // Tone.js channel outputs exist but carry no audio. Asked whatever the editor
  // mode: the engine that is PLAYING decides, and the manager answers false
  // when there is none.
  {
    try {
      const { getChannelRoutedEffectsManager: getMgr } = await import('./ChannelRoutedEffects');
      const masterIn = _getMasterEffectsInput?.();
      const manager = masterIn ? getMgr(masterIn) : getMgr();
      if (manager) {
        const success = await manager.addSidechainTap(sourceChannel, rawScInput);
        if (success) {
          scIsolationChannels.set(node, { channel: sourceChannel, scInput: rawScInput });
          connected = true;
        }
      }
    } catch { /* isolation not available */ }
  }

  // Try 2: Tone.js channel outputs (fallback — sampler-based playback)
  if (!connected && _getChannelOutput) {
    const sourceOutput = _getChannelOutput(sourceChannel);
    if (sourceOutput) {
      const rawSource = getNativeAudioNode(sourceOutput.channel);
      if (rawSource) {
        rawSource.connect(rawScInput);
        scExternalSources.set(node, rawSource);
        connected = true;
      }
    }
  }

  // Not connected yet: the manager keeps this key registered and connects it
  // when the channel's engine starts (ChannelRoutedEffects.rebuild). Until
  // then the key is silent - no ducking - never the effect's own input.
  if (!connected) {
    console.info('[wireMasterSidechain] Channel', sourceChannel, 'not playing yet - key waits for it');
  }
}

/**
 * Rebuild entire master effects chain from config array (now async for neural effects)
 * Called when effects are added, removed, or reordered
 */
const READY_FLAGS = ['isWasmReady', 'isReady', '_wasmReady'] as const;
const READY_TIMEOUT_MS = 2000;

function isEffectReady(node: unknown): boolean {
  const n = node as Record<string, unknown>;
  return READY_FLAGS.every((flag) => !(flag in n) || n[flag] === true);
}

/**
 * Resolve once every node's worklet reports ready, the rebuild is superseded, or
 * READY_TIMEOUT_MS passes (a failed worklet stays on passthrough, as before).
 * shortcut: polls the effects' own ready flags every 10 ms; a shared ready
 * promise on every effect class would replace the poll.
 */
export async function waitForEffectsReady(nodes: readonly unknown[], superseded: () => boolean): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (!nodes.every(isEffectReady) && !superseded() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** Chain inputs whose dry link is cut while their first effects are being built. */
const heldSilent = new WeakSet<Tone.Gain>();

export async function rebuildMasterEffects(ctx: MasterEffectsContext, effects: EffectConfig[]): Promise<void> {
  // Version guard: taken before the first await, so every call - the fast path
  // included - supersedes a rebuild still in flight. Otherwise a fast path
  // compared against the chain that in-flight rebuild was about to replace,
  // and the stale chain landed last (Auto FX toggled quickly, 2026-12-10).
  const myVersion = ++ctx.masterEffectsRebuildVersion;
  // The "old chain" kept live during a rebuild may be the bare dry link: after
  // a page load the store is empty at mount (that build wires the dry link),
  // and the restored project's effects arrive later, then wait for the context
  // to resume and the WASM to compile. Play pressed meanwhile played loud and
  // unprocessed (MASTER-FX-RELOAD-2). With nothing playing, silence costs
  // nothing: cut the dry link now; every terminal path below reconnects the
  // input through teardownOldChain. While a song plays the dry link stays, so
  // adding the first effect live does not drop the audio.
  if (ctx.masterEffectsNodes.length === 0 && !ctx._isPlaying && effects.some((fx) => fx.enabled)) {
    heldSilent.add(ctx.masterEffectsInput);
    try { ctx.masterEffectsInput.disconnect(ctx.blepInput); } catch { /* not connected */ }
  }
  // 8-bit songs get the preset's Amiga curve in front, in the built chain only:
  // the store (and the user's saved chain) never holds it.
  lastEightBit = isEightBitSongLoaded();
  effects = withAmigaHead(effects, lastEightBit);
  // Master FX quick switch: the built chain is empty, the store's effects (and
  // their `enabled` flags) stay as they are, so switching back restores them.
  const { useAudioStore: audioStore } = await import('../../stores/useAudioStore');
  const bypassed = audioStore.getState().masterEffectsBypassed === true;
  if (bypassed) effects = [];
  watchSongForAutoRouting();
  // Ask first: the fast path below compares against where each effect lives,
  // which depends on whether channels can be isolated right now.
  const aimsChannels = (await refreshChannelIsolation()).engine !== null
    && effects.some(fx => fx.enabled && isChannelTargeted(fx));
  if (myVersion !== ctx.masterEffectsRebuildVersion) return;
  // Fast path: if only parameters changed (no add/remove/reorder), just update params.
  // Not when the slots change hands: the global chain can be empty both before
  // and after (an effect only on channels, then No FX), yet the slots must fill or empty.
  if (!heldSilent.has(ctx.masterEffectsInput) && aimsChannels === slotsHoldOrAwaitMasterEffects() && canUseParameterUpdatePath(ctx, effects)) {
    updateEffectParameters(ctx, effects);
    return;
  }

  // Debug log only (verbose in StrictMode due to double-invocation)
  // console.log('[ToneEngine] rebuildMasterEffects v' + myVersion + ', effects:', effects.map(e => `${e.type}(${e.id})`));

  // Clone effects to avoid Immer proxy revocation during async operations.
  // Shallow-clone each effect + its parameters object (avoids structuredClone overhead).
  const effectsCopy = effects.map(e => ({
    ...e,
    parameters: { ...e.parameters },
    selectedChannels: e.selectedChannels ? [...e.selectedChannels] : undefined,
  })) as EffectConfig[];

  // Snapshot old chain so we can tear it down AFTER the new chain is fully built.
  // This eliminates the audio gap that occurred when we disconnected before the async
  // effect-creation work — audio flows through the old chain until the last possible moment.
  const oldNodes = ctx.masterEffectsNodes.slice();
  const oldAnalysers = new Map(ctx.masterEffectAnalysers);
  const oldConfigs = ctx.masterEffectConfigs;

  // Filter to only enabled effects
  const enabledEffects = effectsCopy.filter((fx) => fx.enabled);

  // Whether channels can be taken out of the mix: ONE answer shared with the
  // slot builder and the panel (resolveChannelIsolation). When it says no -
  // no multi-output engine, an engine without isolation slots, or hybrid
  // playback with native synths - every effect stays in the global chain and
  // its channel selection is ignored; otherwise it would leave this chain for
  // slots that never get built and vanish.
  const isolationAvailable = (await refreshChannelIsolation()).engine !== null;

  // Separate global effects from channel-targeted effects.
  // When isolation isn't available, treat all effects as global (ignore selectedChannels).
  // A channelRole is resolved against the song, and again when one loads.
  const resolved = new Map<string, number[]>();
  for (const fx of enabledEffects) {
    if (fx.channelRole !== undefined) resolved.set(fx.id, await channelRoleTargets(fx));
  }
  roleTargets.clear();
  for (const [id, chs] of resolved) roleTargets.set(id, chs);
  if (resolved.size > 0) watchSongForAutoRouting();
  const globalEffects = isolationAvailable
    ? enabledEffects.filter(fx => !isChannelTargeted(fx))
    : enabledEffects;
  const hasChannelTargeted = isolationAvailable && enabledEffects.some(isChannelTargeted);

  // Channel-targeted effects are handled by the WASM isolation system. When
  // the chain stops aiming any (No FX, a preset without channels) the slots
  // still hold the old effects and must be rebuilt empty, or they keep playing.
  const clearSlots = slotsHoldOrAwaitMasterEffects() && !hasChannelTargeted;
  slotsHoldMasterEffects = hasChannelTargeted;
  if (hasChannelTargeted || clearSlots) {
    import('../../stores/useMixerStore').then(({ scheduleWasmEffectRebuild }) => {
      scheduleWasmEffectRebuild();
    }).catch(() => { /* mixer store not available */ });
  }

  /** Tear down the old chain that was snapshotted before we started async work. */
  const teardownOldChain = () => {
    heldSilent.delete(ctx.masterEffectsInput); // every caller connects the input right after
    ctx.masterEffectsInput.disconnect();
    oldNodes.forEach((node) => {
      releaseSidechainTap(node);
      try { node.disconnect(); node.dispose(); } catch { /* already disposed */ }
    });
    ctx.masterEffectsNodes = ctx.masterEffectsNodes.filter(n => !oldNodes.includes(n));
    // Clear the OLD config map (snapshotted), not the current one
    oldConfigs.clear();
    oldAnalysers.forEach(({ pre, post, untap }) => {
      untap?.();
      try { pre.disconnect(); } catch { /* */ }
      try { post.disconnect(); } catch { /* */ }
    });
    oldAnalysers.forEach((_, id) => ctx.masterEffectAnalysers.delete(id));
  };

  if (globalEffects.length === 0) {
    // A newer rebuild already decided otherwise (it saw different isolation
    // state): this one is stale, and tearing the chain down now would drop the
    // effects that rebuild just put there.
    if (myVersion !== ctx.masterEffectsRebuildVersion) return;
    // No global effects — tear down old chain and connect directly to BLEP input
    teardownOldChain();
    ctx.masterEffectsInput.connect(ctx.blepInput);
    return;
  }

  // Ensure AudioContext is running before creating worklet-based effects (BitCrusher, etc.)
  if (Tone.getContext().state === 'suspended') {
    try { await Tone.start(); } catch { /* user gesture required */ }
  }

  // Check if a newer rebuild superseded us
  if (myVersion !== ctx.masterEffectsRebuildVersion) {
    // Debug: console.log('[ToneEngine] rebuildMasterEffects v' + myVersion + ' aborted (superseded by v' + ctx.masterEffectsRebuildVersion + ')');
    // Old chain is still live — leave it connected; the superseding rebuild will swap it out.
    return;
  }

  // Create effect nodes individually — skip any that fail (e.g. worklet on suspended context)
  const successNodes: Tone.ToneAudioNode[] = [];
  const successConfigs: EffectConfig[] = [];
  for (const config of globalEffects) {
    try {
      const node = await InstrumentFactory.createEffect(config) as Tone.ToneAudioNode;
      // Check again after each async operation
      if (myVersion !== ctx.masterEffectsRebuildVersion) {
        // Debug: console.log('[ToneEngine] rebuildMasterEffects v' + myVersion + ' aborted mid-create');
        // Dispose the node we just created since we're aborting
        try { node.disconnect(); node.dispose(); } catch { /* */ }
        // Dispose any previously created nodes in this batch
        successNodes.forEach(n => { try { n.disconnect(); n.dispose(); } catch { /* */ } });
        // Old chain is still live — leave it for the superseding rebuild to tear down
        return;
      }
      successNodes.push(node);
      successConfigs.push(config);
    } catch (error) {
      console.warn(`[ToneEngine] Failed to create effect ${config.type}, skipping:`, error);
    }
  }

  // WASM effects pass audio through dry until their worklet posts 'ready'. Keep
  // the old chain live until the new one processes, or every rebuild (play start,
  // preset switch) plays a loud, unprocessed burst.
  await waitForEffectsReady(successNodes, () => myVersion !== ctx.masterEffectsRebuildVersion);

  // Last await of the rebuild: it must sit before the final version check, so
  // check, teardown and connect run in one synchronous block. After the check a
  // superseded rebuild (Auto on, then Auto off at once) wired its stale chain in
  // over the newer one.
  const { useAudioStore: getAudioStore } = await import('../../stores/useAudioStore');

  // Final version check before connecting
  if (myVersion !== ctx.masterEffectsRebuildVersion) {
    // Debug: console.log('[ToneEngine] rebuildMasterEffects v' + myVersion + ' aborted before connect');
    successNodes.forEach(n => { try { n.disconnect(); n.dispose(); } catch { /* */ } });
    return;
  }

  // New chain is fully built — atomically tear down old chain and connect new one.
  // This is the point where audio is momentarily re-routed; the gap is now a single
  // synchronous disconnect+connect block rather than the entire async creation period.
  // Build new config map BEFORE teardown so updateMasterEffectParams never sees an empty map.
  const newConfigs = new Map<string, { node: Tone.ToneAudioNode; config: EffectConfig }>();
  successNodes.forEach((node, index) => {
    const config = successConfigs[index];
    newConfigs.set(config.id, { node, config });
  });
  ctx.masterEffectConfigs = newConfigs;
  teardownOldChain();

  if (successNodes.length === 0) {
    // All effects failed — direct connection to BLEP input
    ctx.masterEffectsInput.connect(ctx.blepInput);
    return;
  }

  successNodes.forEach((node, index) => {
    const config = successConfigs[index];
    ctx.masterEffectsNodes.push(node);
    ctx.masterEffectConfigs.set(config.id, { node, config });

    // Sidechain source can be at top-level or in parameters (UI stores it in parameters)
    const scSource = config.sidechainSource ?? Number(config.parameters?.sidechainSource);
    if (typeof scSource === 'number' && (scSource >= 0 || scSource === SIDECHAIN_KEY_DRUMS) && !isNaN(scSource)) {
      void wireMasterSidechain(node, scSource);
    }
  });

  // The chain itself - level calibrations, preset make-up, bass lock - is the
  // one every view builds (masterFxGraph.ts):
  //   masterEffectsInput → graph.input → [fx → comp?]… → [presetComp?] → graph.output → blepInput
  const presetCompDb = bypassed ? 0 : getAudioStore.getState().presetGainCompensationDb;
  try {
    const graph = assembleMasterFxGraph(
      successNodes.map((node, i) => ({ node, config: successConfigs[i] })),
      presetCompDb,
    );
    ctx.masterEffectsNodes.push(...graph.owned); // tracked for disposal
    connectAudio(ctx.masterEffectsInput, graph.input);
    connectAudio(graph.output, ctx.blepInput);
    console.log('[MasterEffectsChain] Chain connected:', successConfigs.map(c => c.type).join(' → '),
      graph.bassLocked ? '(bass lock)' : '');
  } catch (e) {
    console.error('[MasterEffectsChain] Chain connection failed:', e);
    // Fallback: bypass effects entirely
    ctx.masterEffectsInput.connect(ctx.blepInput);
  }

  // Create pre/post AnalyserNode taps for each effect (side-branch, non-destructive)
  const rawCtx = Tone.getContext().rawContext as AudioContext;
  for (let i = 0; i < successNodes.length; i++) {
    const config = successConfigs[i];
    if (SELF_TAPPED_EQ_TYPES.has(config.type)) continue;

    const pre = rawCtx.createAnalyser();
    pre.fftSize = 2048;
    pre.smoothingTimeConstant = 0.8;

    const post = rawCtx.createAnalyser();
    post.fftSize = 2048;
    post.smoothingTimeConstant = 0.8;

    // Pre-tap: tap the signal feeding into effect[i]
    // For effect[0]: source is masterEffectsInput; for others: source is the OUTPUT of the previous effect
    const preSourceToneNode = i === 0
      ? ctx.masterEffectsInput
      : successNodes[i - 1];
    const preOutputNode = i === 0
      ? undefined
      : (successNodes[i - 1] as unknown as { output?: unknown }).output;
    const preNative = preOutputNode
      ? getNativeAudioNode(preOutputNode)
      : getNativeAudioNode(preSourceToneNode);
    // Both taps join the graph only while the app sounds (tapWhileSounding):
    // an analyser is processed every quantum whether its scope is open or not.
    const untaps: Array<() => void> = [];
    if (preNative) {
      untaps.push(tapWhileSounding(() => preNative.connect(pre), () => preNative.disconnect(pre)));
    } else {
      // Some effect types don't expose their internal AudioNode — analyser won't display
      console.debug('[ToneEngine] Pre-analyser: could not get native node for effect', config.id);
    }

    // Post-tap: tap the output of effect[i]
    const postOutputNode = (successNodes[i] as unknown as { output?: unknown }).output;
    const postNative = postOutputNode
      ? getNativeAudioNode(postOutputNode)
      : getNativeAudioNode(successNodes[i]);
    if (postNative) {
      untaps.push(tapWhileSounding(() => postNative.connect(post), () => postNative.disconnect(post)));
    } else {
      console.debug('[ToneEngine] Post-analyser: could not get native node for effect', config.id);
    }

    ctx.masterEffectAnalysers.set(config.id, { pre, post, untap: () => untaps.forEach((u) => u()) });
  }

  // Sync playback state into freshly created noise-generating nodes
  ctx._notifyNoiseEffectsPlaying(ctx._isPlaying);
}

export function canUseParameterUpdatePath(ctx: MasterEffectsContext, newEffects: EffectConfig[]): boolean {
  // Filter to enabled effects (like rebuild does)
  const enabledNew = newEffects.filter((fx) => fx.enabled);
  // For the fast path, compare GLOBAL effects (no selectedChannels) against current chain.
  // If selectedChannels changed, we need a full rebuild to move effects between
  // the global serial chain and the per-channel WASM isolation system.
  // The answer is the one the last rebuild took (rebuildMasterEffects refreshes
  // it first), so both agree on where an effect lives.
  const isolationAvailable = getChannelIsolationSnapshot().engine !== null;
  const globalNew = isolationAvailable
    ? enabledNew.filter(fx => !isChannelTargeted(fx))
    : enabledNew;
  const currentIds = Array.from(ctx.masterEffectConfigs.keys());

  // Different number of global effects - need full rebuild
  if (globalNew.length !== currentIds.length) {
    return false;
  }

  // Check if IDs and order match
  for (let i = 0; i < globalNew.length; i++) {
    if (globalNew[i].id !== currentIds[i]) {
      return false; // Order changed or different effect
    }

    const current = ctx.masterEffectConfigs.get(currentIds[i]);
    if (!current) return false;

    // Type changed - need rebuild
    if (globalNew[i].type !== current.config.type) {
      return false;
    }
  }

  return true; // Only parameters changed - safe for fast path
}

/**
 * Update effect parameters without rebuilding the chain (fast path).
 */
export function updateEffectParameters(ctx: MasterEffectsContext, newEffects: EffectConfig[]): void {
  const enabledNew = newEffects.filter((fx) => fx.enabled);

  for (const newConfig of enabledNew) {
    const existing = ctx.masterEffectConfigs.get(newConfig.id);
    if (!existing) continue;

    // Update parameters on the existing node
    Object.entries(newConfig.parameters || {}).forEach(([key, value]) => {
      const nodeAny = existing.node as any;
      // Prefer setParam() dispatch method (WASM effects use this)
      if (typeof nodeAny.setParam === 'function') {
        nodeAny.setParam(key, value as number);
      } else if (key in existing.node) {
        // Handle Tone.js Signal/Param types
        if (nodeAny[key]?.value !== undefined) {
          nodeAny[key].value = value;
        } else {
          nodeAny[key] = value;
        }
      }
    });

    // Update wet level — respect the user's configured value (0-100 → 0-1)
    if ('wet' in existing.node && existing.config.wet !== newConfig.wet) {
      const wetValue = newConfig.wet / 100;
      const node = existing.node as any;
      if (node.wet instanceof Tone.Signal) {
        node.wet.rampTo(wetValue, 0.02);
      } else if (typeof node.wet === 'number') {
        node.wet = wetValue;
      }
    }

    // Update stored config
    existing.config = newConfig;
  }
}

/**
 * Get the audio node for a master effect by ID (used by WAM GUI rendering)
 */
export function getMasterEffectNode(ctx: MasterEffectsContext, effectId: string): Tone.ToneAudioNode | null {
  // A master effect aimed at channels lives in an isolation slot, not in the chain.
  return ctx.masterEffectConfigs.get(effectId)?.node
    ?? getChannelRoutedEffectsManager()?.getRoutedMasterEffectNode(effectId)
    ?? null;
}

/**
 * Lane playback: move one master effect parameter from `v0` at `t0` to `v1` at
 * `t0 + dur` on the audio node itself, with no store write. AudioParams (Tone
 * Filter frequency / Q / gain, every Tone `wet`) get a real ramp; DSP driven by
 * messages or setters (WASM worklets, Moog / Dub filter) gets `v0` at the row
 * start. The stored config follows the node, so a later knob diff stays right.
 * `wet` is 0-100 like EffectConfig.wet. Returns the value the node holds after
 * the row, or null when the effect is not in this chain (aimed at channels, or
 * not built yet); the caller then falls back to the store.
 */
export function rampMasterEffectParam(
  ctx: MasterEffectsContext,
  effectId: string,
  key: string,
  v0: number,
  v1: number,
  t0: number,
  dur: number,
  exponential: boolean,
): number | null {
  const data = ctx.masterEffectConfigs.get(effectId);
  if (!data) return null;
  const inner = ((data.node as { _innerEffect?: object })._innerEffect ?? data.node) as Record<string, unknown>;
  const isWet = key === 'wet';
  const scale = isWet ? 0.01 : 1;
  const target = isWet || data.config.type === 'Filter' ? inner[key] : undefined;
  let applied = v0;
  if (target instanceof Tone.Param || target instanceof Tone.Signal) {
    const a = v0 * scale;
    const b = v1 * scale;
    target.cancelScheduledValues(t0);
    target.setValueAtTime(a, t0);
    if (exponential && a > 0 && b > 0) target.exponentialRampToValueAtTime(b, t0 + dur);
    else target.linearRampToValueAtTime(b, t0 + dur);
    applied = v1;
  } else if (isWet) {
    setEffectWet(inner, v0 / 100);
  } else {
    ctx.applyEffectParametersDiff(data.node, data.config.type, { [key]: v0 });
  }
  data.config = isWet
    ? { ...data.config, wet: applied }
    : { ...data.config, parameters: { ...data.config.parameters, [key]: applied } };
  return applied;
}

/**
 * Returns the pre/post AnalyserNodes for a master effect by ID.
 * Pre-analyser receives the signal before the effect; post receives after.
 * Returns null if the effect ID is not found (effect disabled or not yet built).
 */
export function getMasterEffectAnalysers(ctx: MasterEffectsContext, id: string): { pre: AnalyserNode; post: AnalyserNode } | null {
  return ctx.masterEffectAnalysers.get(id) ?? null;
}

/**
 * Update parameters for a single master effect
 * Called when effect parameters change (wet, specific params)
 */
export function updateMasterEffectParams(ctx: MasterEffectsContext, effectId: string, config: EffectConfig): void {
  const effectData = ctx.masterEffectConfigs.get(effectId);
  if (!effectData) {
    // Aimed at channels: it runs in the isolation slots, not this chain.
    if (getChannelRoutedEffectsManager()?.updateRoutedMasterEffect(config)) return;
    // Suppress during async chain rebuild — the effect will appear once the rebuild completes.
    // Only warn when no rebuild is in progress (version stable) and the map is non-empty.
    if (ctx.masterEffectConfigs.size > 0) {
      console.warn('[ToneEngine] Effect not found for update:', effectId, 'available:', [...ctx.masterEffectConfigs.keys()]);
    }
    return;
  }

  const { node, config: prevConfig } = effectData;
  // Unwrap gain-compensation wrapper to reach the real effect for wet/sidechain updates
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const innerNode = (node as any)._innerEffect ?? node;

  try {
    // Only update wet if it actually changed
    if (config.wet !== prevConfig.wet) {
      const wetValue = config.wet / 100;
      setEffectWet(innerNode, wetValue);
    }

    // Compute which parameters actually changed
    const changedParams: Record<string, number | string> = {};
    for (const [key, value] of Object.entries(config.parameters)) {
      if (prevConfig.parameters[key] !== value) {
        changedParams[key] = value;
      }
    }

    // Re-wire sidechain routing if sidechainSource changed
    if ('sidechainSource' in changedParams && 'getSidechainInput' in innerNode) {
      void wireMasterSidechain(innerNode as Tone.ToneAudioNode, Number(changedParams.sidechainSource));
    }

    // Strip routing params before sending to DSP
    const dspParams = { ...changedParams };
    delete dspParams.sidechainSource;

    // Only apply effect params if something actually changed
    if (Object.keys(dspParams).length > 0) {
      ctx.applyEffectParametersDiff(node, config.type, dspParams);

      // If bpmSync or syncDivision changed, immediately recompute synced params
      if ('bpmSync' in changedParams || 'syncDivision' in changedParams) {
        const currentBpm = Tone.getTransport().bpm.value;
        ctx.updateBpmSyncedEffects(currentBpm).catch(() => {});
      }
    }

    // Update stored config
    effectData.config = config;

  } catch (error) {
    console.error('[ToneEngine] Failed to update effect params:', error);
  }
}

/**
 * Update parameters for a per-instrument effect in real-time
 */
export function updateInstrumentEffectParams(
  instrumentEffectNodes: Map<string, { node: Tone.ToneAudioNode; config: EffectConfig }>,
  applyDiff: (node: Tone.ToneAudioNode, type: string, changed: Record<string, number | string>) => void,
  effectId: string,
  config: EffectConfig
): void {
  // The registry is keyed `${chainKey}:${effectId}`; one effect id lives in
  // every instance chain of its instrument (shared plus one per channel).
  const suffix = `:${effectId}`;
  for (const [registryKey, effectData] of instrumentEffectNodes) {
    if (!registryKey.endsWith(suffix)) continue;
    updateOneInstrumentEffectNode(effectData, applyDiff, config);
  }
}

function updateOneInstrumentEffectNode(
  effectData: { node: Tone.ToneAudioNode; config: EffectConfig },
  applyDiff: (node: Tone.ToneAudioNode, type: string, changed: Record<string, number | string>) => void,
  config: EffectConfig
): void {
  const { node, config: prevConfig } = effectData;
  // Unwrap gain-compensation wrapper for wet/param updates
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const innerNode = (node as any)._innerEffect ?? node;

  try {
    // Only update wet if it actually changed
    if (config.wet !== prevConfig.wet) {
      const wetValue = config.wet / 100;
      setEffectWet(innerNode, wetValue);
    }

    // Compute which parameters actually changed
    const changedParams: Record<string, number | string> = {};
    for (const [key, value] of Object.entries(config.parameters)) {
      if (prevConfig.parameters[key] !== value) {
        changedParams[key] = value;
      }
    }

    // Only apply effect params if something actually changed
    if (Object.keys(changedParams).length > 0) {
      applyDiff(node, config.type, changedParams);
    }

    effectData.config = config;
  } catch (error) {
    console.error('[ToneEngine] Failed to update instrument effect params:', error);
  }
}
