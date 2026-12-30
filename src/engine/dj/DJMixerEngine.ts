/**
 * DJMixerEngine - Crossfader, master gain, master FX chain, and limiter
 *
 * Audio graph:
 *   Deck A channelGain ──> inputA (crossfader) ──┐
 *                                                  ├──> masterGain ──> [master FX] ──> limiter ──> mainOut
 *   Deck B channelGain ──> inputB (crossfader) ──┘
 *   Deck C channelGain ──> inputC (thru, no xfader) ──┘
 *   Sampler (DrumPads) ──> samplerInput (thru) ──────┘
 *
 * Master FX preset effects (reverb, delay, chorus, etc.) are inserted between
 * masterGain and limiter via rebuildMasterEffects().
 *
 * Crossfader curves:
 *   - linear: gainA = 1-pos, gainB = pos
 *   - cut: hard cut at ~5% from each end (DJ battle style)
 *   - smooth: constant-power (cos/sin)
 *
 * Deck C bypasses the crossfader entirely — always audible at channel volume.
 * Sampler input also bypasses the crossfader — always at unity gain.
 */

import { connectAudio } from '../tone/connectAudio';
import * as Tone from 'tone';
import { InstrumentFactory } from '@/engine/InstrumentFactory';
import { tellEffectNotLoaded } from '@/engine/factories/effectLoadNotice';
import type { EffectConfig } from '@typedefs/instrument';
import type { DJCueEngine } from './DJCueEngine';
import type { DeckId } from './DeckEngine';
import { applyEffectParametersDiff, setEffectWet } from '../tone/EffectParameterEngine';
import { changedEffectParameters, followTempo } from '../tone/liveEffectParameters';
import { getActiveBpm, onActiveBpmChange } from '../dub/DubActions';
import { songBeatBpm } from '../songClock';
import { assembleMasterFxGraph, type MasterFxGraph } from '../tone/masterFxGraph';
import { noteMixMoveLands } from './stopPlayerNow';
import { createSafetyLimiter, type SafetyLimiter } from './djLimiter';
import { HEARD_DELAY_MAX_SEC, syncHeardDelay, type LatencySource } from '../audioLatency';
import { tapWhileSounding } from '../audio/signalPresence';

export type CrossfaderCurve = 'linear' | 'cut' | 'smooth';

/**
 * Pure gain calculation for the three crossfader curves. Extracted so tests
 * can pin the math without spinning up Tone.js / an AudioContext — a
 * frequent regression surface (164 DJ fixes in 3 months, April 2026).
 *
 * @param position — 0 (full A) to 1 (full B).
 * @param curve    — 'linear' | 'cut' | 'smooth'.
 * @returns        — [gainA, gainB] multipliers in [0, 1].
 */
export function computeCrossfaderGains(
  position: number,
  curve: CrossfaderCurve,
): [number, number] {
  switch (curve) {
    case 'linear':
      return [1 - position, position];
    case 'cut': {
      const cutThreshold = 0.05;
      return [
        position > 1 - cutThreshold ? 0 : 1,
        position < cutThreshold ? 0 : 1,
      ];
    }
    case 'smooth':
    default:
      return [
        Math.cos(position * Math.PI / 2),
        Math.sin(position * Math.PI / 2),
      ];
  }
}

/** The AudioParam calls a scheduled crossfader sweep needs (a Tone Param or a test fake). */
export interface ScheduledGainParam {
  cancelAndHoldAtTime(time: number): unknown;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
}

/** Points a scheduled sweep passes through: enough that the active curve, not a straight line, shapes the gains. */
const SCHEDULED_SWEEP_STEPS = 8;

/**
 * Schedules a crossfader sweep from `from` to `to` on the audio clock, from t0 to t1 (AUTO-DJ-CROSSFADER-LATE):
 * the gains pass through the curve's values at each step, so the move is heard at the time it was planned
 * for, not when a timer or a frame got round to it. Events after t0 are replaced; what plays before t0 holds.
 */
export function scheduleCrossfaderSweep(
  gainA: ScheduledGainParam, gainB: ScheduledGainParam, from: number, to: number, curve: CrossfaderCurve, t0: number, t1: number,
): void {
  const [a0, b0] = computeCrossfaderGains(from, curve);
  gainA.cancelAndHoldAtTime(t0); gainA.setValueAtTime(a0, t0);
  gainB.cancelAndHoldAtTime(t0); gainB.setValueAtTime(b0, t0);
  for (let i = 1; i <= SCHEDULED_SWEEP_STEPS; i++) {
    const k = i / SCHEDULED_SWEEP_STEPS;
    const [a, b] = computeCrossfaderGains(from + (to - from) * k, curve);
    const t = t0 + (t1 - t0) * k;
    gainA.linearRampToValueAtTime(a, t);
    gainB.linearRampToValueAtTime(b, t);
  }
}

export class DJMixerEngine {
  // Crossfader inputs — Deck engines connect to these
  readonly inputA: Tone.Gain;
  readonly inputB: Tone.Gain;
  // Deck C thru input — bypasses crossfader, always at unity
  readonly inputC: Tone.Gain;
  // Sampler thru input — bypasses crossfader, for DrumPadEngine in DJ mode
  readonly samplerInput: GainNode;

  // Master chain
  private masterGain: Tone.Gain;
  private duckGain: Tone.Gain; // separate from masterGain — for mic ducking
  private limiter: SafetyLimiter;
  readonly masterMeter: Tone.Meter;
  private readonly masterMeterDelay: DelayNode;
  /** Holds the master back by the headphone cue path's extra latency, so cue and speakers play the same sample together. */
  private readonly cueSyncDelay: DelayNode;
  private untapMasterMeter: (() => void) | null = null;

  // Master FX chain (inserted between masterGain and duckGain)
  // Each chain is wrapped in a chainGain for crossfading:
  //   masterGain → chainGain → [FX nodes] → duckGain
  // When no FX: masterGain → chainGain → duckGain
  private chainGain: Tone.Gain;
  private masterEffectsNodes: Tone.ToneAudioNode[] = [];
  /** The settings of the first nodes of masterEffectsNodes, in order; the graph's own nodes follow them. */
  private masterEffectsConfigs: EffectConfig[] = [];
  private masterEffectsRebuildVersion = 0;
  private crossfadeCleanupTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly offTempo = onActiveBpmChange(() => this.followHeardTempo());

  // Cue engine (injected from DJEngine)
  private cueEngine: DJCueEngine | null = null;
  
  // PFL connections: deck input → cue output (pre-fader tap)
  private pflConnections = new Map<DeckId, Tone.Gain>();

  // State
  private position = 0.5;
  private curve: CrossfaderCurve = 'smooth';
  /** A sweep scheduled on the audio clock: the positions it passes through, and when it lands. */
  private scheduled: { lo: number; hi: number; endSec: number } | null = null;

  constructor() {
    this.inputA = new Tone.Gain(1);
    this.inputB = new Tone.Gain(1);
    this.inputC = new Tone.Gain(1);

    // Raw Web Audio GainNode for DrumPadEngine (which uses raw Web Audio, not Tone.js)
    const ctx = Tone.getContext().rawContext;
    this.samplerInput = (ctx as AudioContext).createGain();
    this.samplerInput.gain.value = 1;

    this.masterGain = new Tone.Gain(1);
    this.duckGain = new Tone.Gain(1);
    this.chainGain = new Tone.Gain(1);

    // Safety limiter (djLimiter.ts): brick-wall at -1 dBFS, unity below it.
    // Attack 1ms catches crossfader transient spikes (10ms ramps).
    this.limiter = createSafetyLimiter(Tone.getContext().rawContext as unknown as BaseAudioContext);

    this.masterMeter = new Tone.Meter({ smoothing: 0.8 });
    this.masterMeterDelay = (Tone.getContext().rawContext as unknown as BaseAudioContext).createDelay(HEARD_DELAY_MAX_SEC);
    syncHeardDelay(this.masterMeterDelay, Tone.getContext().rawContext as unknown as LatencySource);
    this.cueSyncDelay = (Tone.getContext().rawContext as unknown as BaseAudioContext).createDelay(HEARD_DELAY_MAX_SEC);
    this.cueSyncDelay.delayTime.value = 0;

    // Wire: inputs → masterGain → limiter → destination + meter
    try {
      this.inputA.connect(this.masterGain);
      this.inputB.connect(this.masterGain);
      this.inputC.connect(this.masterGain);  // thru — no crossfader

      // Connect raw Web Audio sampler input to Tone.js master gain
      const masterGainRaw = this.masterGain.input as AudioNode;
      this.samplerInput.connect(masterGainRaw);

      this.masterGain.connect(this.chainGain);
      this.chainGain.connect(this.duckGain);
      Tone.connect(this.duckGain, this.limiter.input);

      // Connect limiter to Destination INPUT (not .toDestination())
      // This allows DJ FX to tap from Destination OUTPUT
      Tone.connect(this.limiter.output, this.cueSyncDelay);
      Tone.connect(this.cueSyncDelay, Tone.getDestination().input as any);
      // The master meter reads the heard signal (delayed by the output latency).
      Tone.connect(this.masterMeterDelay, this.masterMeter);
      // The meter joins only while the app sounds (tapWhileSounding).
      this.untapMasterMeter = tapWhileSounding(
        () => Tone.connect(this.cueSyncDelay, this.masterMeterDelay),
        () => Tone.disconnect(this.cueSyncDelay, this.masterMeterDelay),
      );
    } catch (err) {
      console.error('[DJMixerEngine] audio graph wiring failed:', err);
    }

    // Apply initial crossfader position
    this.applyCrossfader();
  }

  // ==========================================================================
  // CROSSFADER
  // ==========================================================================

  setCrossfader(position: number): void {
    const p = Math.max(0, Math.min(1, position));
    // The on-screen fader following a scheduled sweep (a juggle cut) is shown, not applied again: the audio
    // clock already holds that move, and a ramp now would cancel it. Any other position (a hand) wins.
    const s = this.scheduled;
    if (s && Tone.now() <= s.endSec + 0.1 && p >= s.lo - 1e-6 && p <= s.hi + 1e-6) return;
    this.scheduled = null;
    this.position = p;
    this.applyCrossfader();
  }

  /**
   * Sweeps the crossfader to `position` on the audio clock, the sweep's midpoint `centreInSec` after Tone.now()
   * (the timeline the deck positions are read on), over `durSec`. The store's fader follows it on screen.
   */
  scheduleCrossfader(position: number, centreInSec: number, durSec: number): void {
    const to = Math.max(0, Math.min(1, position));
    const now = Tone.now();
    const t0 = Math.max(now, now + centreInSec - durSec / 2);
    const t1 = t0 + Math.max(0.002, durSec);
    scheduleCrossfaderSweep(this.inputA.gain, this.inputB.gain, this.position, to, this.curve, t0, t1);
    this.scheduled = { lo: Math.min(this.position, to), hi: Math.max(this.position, to), endSec: t1 };
    this.position = to;
    noteMixMoveLands(t1);
  }

  getCrossfader(): number {
    return this.position;
  }

  setCurve(curve: CrossfaderCurve): void {
    this.curve = curve;
    this.scheduled = null;
    this.applyCrossfader();
  }

  getCurve(): CrossfaderCurve {
    return this.curve;
  }

  private applyCrossfader(): void {
    const [gainA, gainB] = computeCrossfaderGains(this.position, this.curve);
    // The move lands one lookAhead ahead (rampTo starts at Tone.now()) plus its longest ramp (0.01 s):
    // deck actions that follow it (stops, sends, seeks) wait for it (stopPlayerNow.afterPendingMix).
    noteMixMoveLands(Tone.now() + 0.01);

    // Smooth ramp to avoid clicks — use a very short ramp even for zero
    // (2ms is fast enough to feel instant but avoids audible clicks during fast scratches)
    if (gainA < 0.001) {
      this.inputA.gain.rampTo(0, 0.002);
    } else {
      this.inputA.gain.rampTo(gainA, 0.01);
    }
    if (gainB < 0.001) {
      this.inputB.gain.rampTo(0, 0.002);
    } else {
      this.inputB.gain.rampTo(gainB, 0.01);
    }
  }

  // ==========================================================================
  // MASTER
  // ==========================================================================

  setMasterVolume(value: number): void {
    this.masterGain.gain.rampTo(Math.max(0, Math.min(1.5, value)), 0.02);
  }

  getMasterVolume(): number {
    return this.masterGain.gain.value;
  }

  /** Duck the music (reduce master by ~8dB). Fast attack, slow release. */
  duck(): void {
    this.duckGain.gain.rampTo(0.4, 0.05); // 50ms attack → -8dB
  }

  /** Unduck — restore full volume smoothly */
  unduck(): void {
    this.duckGain.gain.rampTo(1.0, 0.3); // 300ms release — smooth fade back
  }

  getMasterLevel(): number | number[] {
    syncHeardDelay(this.masterMeterDelay, Tone.getContext().rawContext as unknown as LatencySource);
    return this.masterMeter.getValue();
  }

  /** Delay the master by the cue path's extra latency (DJCueEngine.cueAlignmentDelays); 0 when no headphones cue. */
  setCueSyncDelay(sec: number): void {
    const want = Math.min(Math.max(0, sec), HEARD_DELAY_MAX_SEC);
    if (Math.abs(this.cueSyncDelay.delayTime.value - want) > 0.002) this.cueSyncDelay.delayTime.value = want;
  }

  /** The node that feeds the speakers (split output re-routes it). */
  getOutputNode(): AudioNode {
    return this.cueSyncDelay;
  }

  /** Get the master gain node (for PFL/cue routing) */
  getMasterGain(): Tone.Gain {
    return this.masterGain;
  }

  /** Inject the cue engine (called from DJEngine constructor) */
  setCueEngine(engine: DJCueEngine): void {
    this.cueEngine = engine;
  }

  /**
   * Public accessor for the cue bus input — lets other engines (Modland
   * preview, one-shot preview, etc.) route audio straight to headphones
   * without ever hitting the master bus. Returns null before
   * setCueEngine() has been called. Consumers should check for null and
   * either fall back or wait.
   */
  getCueInput(): Tone.Gain | null {
    return this.cueEngine?.getCueInput() ?? null;
  }

  /** Enable/disable PFL for a deck (pre-fader listen to headphones) */
  setPFL(deck: DeckId, enabled: boolean): void {
    if (!this.cueEngine) {
      console.warn('[DJMixerEngine] Cannot set PFL: cue engine not initialized');
      return;
    }

    const input = this.getInputForDeck(deck);
    if (!input) return;

    if (enabled) {
      // Create a gain node to tap the signal pre-fader
      let tapGain = this.pflConnections.get(deck);
      if (!tapGain) {
        tapGain = new Tone.Gain(1);
        this.pflConnections.set(deck, tapGain);
        
        // Connect deck input → tap gain → cue engine
        input.connect(tapGain);
        tapGain.connect(this.cueEngine.getCueInput());
      }
    } else {
      // Disconnect and remove the tap
      const tapGain = this.pflConnections.get(deck);
      if (tapGain) {
        tapGain.disconnect();
        tapGain.dispose();
        this.pflConnections.delete(deck);
      }
    }

    // Update cue engine PFL state
    this.cueEngine.setPFL(deck, enabled);
  }

  /** Get the input node for a specific deck */
  private getInputForDeck(deck: DeckId): Tone.Gain | null {
    switch (deck) {
      case 'A': return this.inputA;
      case 'B': return this.inputB;
      case 'C': return this.inputC;
      default: return null;
    }
  }

  /**
   * Get a post-EQ/pre-crossfader tap of a deck's signal for external listeners
   * (e.g. the drumpad Dub Bus for King Tubby-style dub throws).
   *
   * The tap is read-only — connections made to the returned node do NOT affect
   * the deck's main signal path. Callers connect this node into their own
   * processing chain and modulate gain to capture deck audio on demand.
   *
   * Returns the existing deck input (a Tone.Gain); downstream `.connect(x)`
   * calls add parallel paths without disturbing the crossfader/master flow.
   */
  getDeckTap(deck: DeckId): Tone.Gain | null {
    return this.getInputForDeck(deck);
  }

  /**
   * Mute a deck's contribution to the main mix briefly — used by dub-mute pads
   * to silence the dry deck signal while its echo tail plays.
   *
   * Uses a 200 ms fade-out (not a brick-wall cut). The slow fade is key to
   * the King Tubby mute-and-dub feel: as the dry deck rings down, its last
   * 200 ms of audio is ALSO streaming through the open dub tap into the
   * echo — so the echo's delay line has ~200 ms of content to repeat by
   * the time dry is silent. Without this, at rate=300 ms there's a ~100 ms
   * audible hole between dry going quiet and the first echo repeat hitting
   * (the "abrupt silence" bug). Restore on release uses 30 ms — fast enough
   * to feel like "back in the mix" but still smooth.
   */
  /**
   * Per-deck "pre-dub" gain reference. Captured ONCE when a deck is first
   * pushed into a dub-mute state; ignored on overlapping retriggers so a
   * rapid second press (during the 200 ms fade) doesn't save `0.3` as the
   * restore target and leave the deck stuck at a low level forever.
   */
  private _preDubGain: Map<DeckId, number> = new Map();

  muteChannelForDub(deck: DeckId): () => void {
    const input = this.getInputForDeck(deck);
    if (!input) return () => {};
    const g = input.gain;
    const now = Tone.now();
    // Only capture the restore target the FIRST time this deck enters a dub
    // state. If a prior mute-and-dub is still active (_preDubGain has an
    // entry), trust that captured value and just extend/refresh the fade.
    if (!this._preDubGain.has(deck)) {
      this._preDubGain.set(deck, g.value);
    }
    try {
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(0, now + 0.200);
    } catch { /* rampable */ }
    return () => {
      // Restore to the originally-captured pre-dub value, then clear the
      // per-deck entry so the NEXT mute-and-dub re-captures fresh.
      const restoreTo = this._preDubGain.get(deck) ?? 1;
      this._preDubGain.delete(deck);
      const n = Tone.now();
      try {
        g.cancelScheduledValues(n);
        g.setValueAtTime(g.value, n);
        g.linearRampToValueAtTime(restoreTo, n + 0.030);
      } catch { /* ok */ }
    };
  }

  // ==========================================================================
  // MASTER FX CHAIN
  // ==========================================================================

  /**
   * Rebuild the master effects chain from a list of EffectConfig.
   * Uses true parallel crossfade: old chain fades out while new chain fades in.
   *
   * Audio graph during crossfade (both paths active simultaneously):
   *   masterGain → oldChainGain(1→0) → [old FX] → duckGain
   *   masterGain → newChainGain(0→1) → [new FX] → duckGain
   *
   * Equal-power crossfade (cos/sin) keeps perceived loudness constant.
   */
  async rebuildMasterEffects(effects: EffectConfig[]): Promise<void> {
    const myVersion = ++this.masterEffectsRebuildVersion;

    // Cancel any pending crossfade cleanup from a previous switch
    if (this.crossfadeCleanupTimer) {
      clearTimeout(this.crossfadeCleanupTimer);
      this.crossfadeCleanupTimer = null;
    }

    // Snapshot old chain
    const oldChainGain = this.chainGain;
    const oldNodes = [...this.masterEffectsNodes];

    // Filter to enabled effects only; the Master FX quick switch builds it empty
    // without touching the effects' `enabled` flags.
    const { useAudioStore: audioStore } = await import('@/stores/useAudioStore');
    const enabled = audioStore.getState().masterEffectsBypassed ? [] : effects.filter((fx) => fx.enabled);

    // Ensure AudioContext is running
    if (Tone.getContext().state === 'suspended') {
      try { await Tone.start(); } catch { /* user gesture required */ }
    }

    // Create new effect nodes
    const nodes: Tone.ToneAudioNode[] = [];
    const created: EffectConfig[] = []; // the config of each node, in order
    for (const config of enabled) {
      if (myVersion !== this.masterEffectsRebuildVersion) {
        nodes.forEach(n => { try { n.disconnect(); n.dispose(); } catch { /* */ } });
        return;
      }
      try {
        const node = await InstrumentFactory.createEffect(config) as Tone.ToneAudioNode;
        nodes.push(node);
        created.push(config);
      } catch (err) {
        console.warn(`[DJMixer] Failed to create effect ${config.type}:`, err);
        if (myVersion === this.masterEffectsRebuildVersion) tellEffectNotLoaded(config.type);
      }
    }

    // Final version check
    if (myVersion !== this.masterEffectsRebuildVersion) {
      nodes.forEach(n => { try { n.disconnect(); n.dispose(); } catch { /* */ } });
      return;
    }

    // The chain itself - level calibrations, preset make-up, bass lock - is the
    // one the tracker builds (masterFxGraph.ts), so a preset sounds the same
    // in both views: newChainGain → graph.input → [FX] → graph.output → duckGain
    const newChainGain = new Tone.Gain(0); // starts silent
    let graph: MasterFxGraph | null = null;
    try {
      const { useAudioStore } = await import('@/stores/useAudioStore');
      if (myVersion !== this.masterEffectsRebuildVersion) {
        nodes.forEach(n => { try { n.disconnect(); n.dispose(); } catch { /* */ } });
        newChainGain.dispose();
        return;
      }
      if (nodes.length > 0) {
        graph = assembleMasterFxGraph(
          nodes.map((node, i) => ({ node, config: created[i] })),
          useAudioStore.getState().presetGainCompensationDb,
        );
        connectAudio(newChainGain, graph.input);
        connectAudio(graph.output, this.duckGain);
      } else {
        newChainGain.connect(this.duckGain);
      }
      // Connect masterGain → newChainGain (parallel with old chain)
      this.masterGain.connect(newChainGain);
    } catch (err) {
      console.error('[DJMixerEngine] FX chain connection failed, keeping old chain:', err);
      nodes.forEach(n => { try { n.disconnect(); n.dispose(); } catch { /* */ } });
      graph?.owned.forEach(n => { try { n.disconnect(); n.dispose(); } catch { /* */ } });
      try { newChainGain.disconnect(); newChainGain.dispose(); } catch { /* */ }
      return;
    }

    // Update state to point to new chain
    this.chainGain = newChainGain;
    this.masterEffectsNodes = graph ? [...nodes, ...graph.owned] : nodes;
    this.masterEffectsConfigs = created;
    // The factory has just synced them to the beats of the transport: sending the same tempo again would start a tape glide.
    if (Math.abs(getActiveBpm() - songBeatBpm(Tone.getTransport().bpm.value)) > 0.01) this.followHeardTempo();
    // Settings changed while the effects loaded or waited for the beat.
    audioStore.getState().masterEffects.forEach((fx) => this.updateEffectParams(fx));

    // Compute crossfade duration from BPM (~2 beats)
    let fadeSec = 1.0; // fallback at 120 BPM = 2 beats
    try {
      const { useDJStore } = await import('@/stores/useDJStore');
      const { heardDeckBpm } = await import('./DJPhase');
      const state = useDJStore.getState();
      const deckA = state.decks.A;
      const deckB = state.decks.B;
      const bpm = heardDeckBpm(deckA) || heardDeckBpm(deckB) || 120;
      // 2 beats, clamped 0.5–2.0s
      fadeSec = Math.min(2.0, Math.max(0.5, (60 / bpm) * 2));
    } catch { /* use fallback */ }

    // Equal-power crossfade using Tone.js rampTo
    // Old chain: 1 → 0, New chain: 0 → 1
    const now = Tone.now();
    oldChainGain.gain.cancelScheduledValues(now);
    newChainGain.gain.cancelScheduledValues(now);
    oldChainGain.gain.setValueAtTime(oldChainGain.gain.value, now);
    newChainGain.gain.setValueAtTime(0, now);

    // Schedule equal-power curve points (cos/sin) for smooth perceived loudness
    const steps = 20;
    for (let i = 1; i <= steps; i++) {
      const t = now + (fadeSec * i) / steps;
      const frac = i / steps;
      // Equal-power: old = cos(frac * π/2), new = sin(frac * π/2)
      oldChainGain.gain.linearRampToValueAtTime(Math.cos(frac * Math.PI * 0.5), t);
      newChainGain.gain.linearRampToValueAtTime(Math.sin(frac * Math.PI * 0.5), t);
    }

    console.log(`[DJMixer] Crossfading FX (${fadeSec.toFixed(1)}s): ${enabled.length ? enabled.map(e => e.type).join(' → ') : '(bypass)'}`);

    // Schedule cleanup of old chain after crossfade completes
    this.crossfadeCleanupTimer = setTimeout(() => {
      this.crossfadeCleanupTimer = null;
      // Only clean up if we haven't been superseded
      if (oldChainGain === this.chainGain) return; // we ARE the current chain, don't dispose
      try { this.masterGain.disconnect(oldChainGain); } catch { /* already disconnected */ }
      for (const node of oldNodes) {
        try { node.disconnect(); node.dispose(); } catch { /* already disposed */ }
      }
      try { oldChainGain.disconnect(); oldChainGain.dispose(); } catch { /* */ }
    }, (fadeSec + 0.1) * 1000); // small buffer after fade completes
  }

  /** A changed setting of an effect that plays here (ToneEngine.updateMasterEffectParams). */
  updateEffectParams(config: EffectConfig): void {
    const i = this.masterEffectsConfigs.findIndex((fx) => fx.id === config.id && fx.type === config.type);
    if (i < 0) return;
    const node = this.masterEffectsNodes[i];
    const prev = this.masterEffectsConfigs[i];
    if (config.wet !== prev.wet) setEffectWet(node, config.wet / 100);
    const changed = changedEffectParameters(prev, config);
    delete changed.sidechainSource; // a routing choice, not a sound setting
    this.masterEffectsConfigs[i] = config;
    if (Object.keys(changed).length === 0) return;
    applyEffectParametersDiff(node, config.type, changed);
    followTempo(node, config, getActiveBpm());
  }

  /** Synced effects play at the tempo of the deck that is heard, like the dub bus. */
  private followHeardTempo(): void {
    const bpm = getActiveBpm();
    this.masterEffectsConfigs.forEach((config, i) => followTempo(this.masterEffectsNodes[i], config, bpm));
  }

  // ==========================================================================
  // CLEANUP
  // ==========================================================================

  dispose(): void {
    this.offTempo();
    // Cancel pending crossfade cleanup
    if (this.crossfadeCleanupTimer) {
      clearTimeout(this.crossfadeCleanupTimer);
      this.crossfadeCleanupTimer = null;
    }

    // Clean up PFL connections
    this.pflConnections.forEach((gain) => {
      gain.disconnect();
      gain.dispose();
    });
    this.pflConnections.clear();

    // Dispose FX nodes
    for (const node of this.masterEffectsNodes) {
      try { node.disconnect(); node.dispose(); } catch { /* */ }
    }
    this.masterEffectsNodes = [];
    this.masterEffectsConfigs = [];

    this.inputA.dispose();
    this.inputB.dispose();
    this.inputC.dispose();
    this.samplerInput.disconnect();
    this.masterGain.dispose();
    this.chainGain.dispose();
    this.duckGain.dispose();
    this.limiter.disconnect();
    this.untapMasterMeter?.();
    this.masterMeter.dispose();
    try { this.masterMeterDelay.disconnect(); } catch { /* already disconnected */ }
    try { this.cueSyncDelay.disconnect(); } catch { /* already disconnected */ }
  }
}
