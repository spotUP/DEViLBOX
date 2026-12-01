/**
 * useDubStore — Phase 1 of Tracker Dub Studio.
 *
 * Owns dub state that doesn't belong in useDrumPadStore:
 *   - armed: whether live move performances get captured into the current
 *     pattern's dubLane by DubRecorder.
 *   - lastCapturedAt: timestamp of the most recent capture, used by the REC
 *     indicator to flash on each successful write.
 *
 * Bus settings (enabled, echo intensity, spring wet, etc.) still live in
 * useDrumPadStore for now — both consumers read from there. A later phase
 * can unify when the tracker starts writing those too.
 *
 * Writes are rAF-batched via scheduleDubStoreSync so the recorder can
 * capture at audio-rate (dozens of events per second during rapid-fire
 * performance) without stampeding zustand updates.
 */

import type { DubTarget } from '@components/dub/dubTarget';
import { keepAcrossHmr } from '@/lib/dev/keepAcrossHmr';
import { create } from 'zustand';

// ── Batched store writes for continuous dub controls ────────────────────
const _pendingDub = new Map<string, Record<string, unknown>>();
let _dubBatchScheduled = false;

function batchDubSet(key: string, partial: Record<string, unknown>): void {
  _pendingDub.set(key, partial);
  if (!_dubBatchScheduled) {
    _dubBatchScheduled = true;
    requestAnimationFrame(() => {
      _dubBatchScheduled = false;
      if (_pendingDub.size === 0) return;
      const merged: Record<string, unknown> = {};
      for (const p of _pendingDub.values()) Object.assign(merged, p);
      _pendingDub.clear();
      useDubStore.setState(merged);
    });
  }
}

interface DubStore {
  /** When true, DubRecorder captures live router events into the current
   *  pattern's dubLane. Live performances always fire audio regardless. */
  armed: boolean;
  setArmed: (v: boolean) => void;

  /** Set to performance.now() by the recorder right after it writes an event.
   *  UI subscribes for a brief REC-indicator flash on every capture. */
  lastCapturedAt: number | null;
  markCaptured: () => void;

  /** DubDeckStrip body collapse. Default collapsed so the bottom strip
   *  is a thin header (Bus ON/OFF + expand chevron) — expand reveals
   *  TONE/GLOBAL/per-channel rows + lane timeline. Keeps the pattern
   *  editor from being pushed off-screen on compact layouts. */
  stripCollapsed: boolean;
  setStripCollapsed: (v: boolean) => void;
  toggleStripCollapsed: () => void;

  /** Ghost Bus — parallel -36 dB bleed from every visible channel into
   *  the dub bus so muted channels still "whisper" through the wet return.
   *  Research-quoted "masking-tape on the bottom of the fader" crosstalk
   *  simulation. When toggled on, DubDeckStrip auto-seeds every channel's
   *  dubSend to 0.015 (remembering the prior value) so the bleed is
   *  effectively always-on regardless of mute state. Off restores prior. */
  ghostBus: boolean;
  setGhostBus: (v: boolean) => void;

  /** Chorus-on-master finisher — stereo chorus on the whole output for
   *  a smooth trippy polish. Research-quoted "chorus on the finished
   *  track" Mad Professor-adjacent move. */
  masterChorus: boolean;
  setMasterChorus: (v: boolean) => void;

  /** Club Simulator — convolution reverb IR as a master insert so the
   *  producer can audition "how does this mix sound in a venue?" */
  clubSim: boolean;
  setClubSim: (v: boolean) => void;

  /** JA Press — vinyl-degradation level 0-10. 0 = factory-new pressing,
   *  10 = gutter-scraped Jamaican 7-inch: heavy surface noise, pops,
   *  wow/flutter, HF roll-off, sub rumble, L/R drift. Master-insert. */
  vinylLevel: number;
  setVinylLevel: (v: number) => void;

  /** Auto Dub — autonomous dub-move performer. Strictly opt-in, off by
   *  default. When on, the AutoDub singleton polls transport + fires moves
   *  through DubRouter in a persona-flavored rule table. Captures to
   *  dubLane automatically if `armed` is also true. */
  autoDubEnabled: boolean;
  setAutoDubEnabled: (v: boolean) => void;
  /** 0..1 — scales per-tick roll probability, per-bar move budget, and
   *  per-move wet params together. One knob. */
  autoDubIntensity: number;
  setAutoDubIntensity: (v: number) => void;
  /** Persona id — picks weight bias + intensity default + character preset.
   *  'custom' = no bias (flat weights). */
  autoDubPersona: AutoDubPersonaId;
  /** Dub School cue: move id whose deck button is lit as the expected move. Not persisted. */
  schoolCueMoveId: string | null;
  setSchoolCueMoveId: (v: string | null) => void;
  setAutoDubPersona: (v: AutoDubPersonaId) => void;
  /** Move ids the user never wants fired. UI is a chip row. */
  autoDubMoveBlacklist: string[];
  setAutoDubMoveBlacklist: (v: string[]) => void;
  /** EQ intelligence mode for Auto Dub. */
  autoDubEqMode: 'off' | 'collaborative' | 'improv' | 'both';
  setAutoDubEqMode: (mode: 'off' | 'collaborative' | 'improv' | 'both') => void;
  /** Scales the EQ depth applied by Auto Dub. 0–1. */
  autoDubEqDepthMult: number;
  setAutoDubEqDepthMult: (v: number) => void;

  /** Quantize — when on, dub move fire/release events are snapped to the
   *  nearest row boundary for cleaner lane recordings. Audio fires
   *  immediately for feel, only the recorded row is quantized. */
  quantize: boolean;
  setQuantize: (v: boolean) => void;

  /**
   * The channel the per-channel ops act on — the one your hand is on.
   *
   * A desk has no "fire this on channel 3" button: the effects are on aux
   * sends, so the routing is the fader. What is left is the handful of ops
   * that genuinely name a channel (Skank and Float capture a stab from a
   * source, Build ramps that channel's send, Emph works on the bass), and the
   * answer for those is the channel you are touching.
   *
   * `null` means every channel, which is what the deck's shared op panel has
   * always done. Set by touching a fader — natively on a touch-sensitive
   * controller, by dragging on screen — and it EXPIRES, or the channel your
   * hand was on ten minutes ago is still the target.
   *
   * Design: thoughts/shared/plans/2026-09-23-dub-deck-channel-section.md
   */
  opTarget: DubTarget | null;
  /** Touch a channel: make it the target, or renew it. */
  touchOpTarget: (channelId: number) => void;
  /** Drop the target back to every channel. */
  clearOpTarget: () => void;
}

/** Re-exported so consumers get the target and its shape from one place. */
export type { DubTarget } from '@components/dub/dubTarget';

/** Persona identifiers. Full definitions live in AutoDubPersonas.ts so the
 *  store stays dependency-free (otherwise we'd have a circular import with
 *  anything that reads useDubStore during module init). */
export type AutoDubPersonaId =
  | 'custom'
  | 'tubby'
  | 'scientist'
  | 'perry'
  | 'madProfessor'
  | 'jammy';

export const useDubStore = create<DubStore>((set) => ({
  armed: false,
  setArmed: (v) => set({ armed: v }),

  lastCapturedAt: null,
  markCaptured: () => set({ lastCapturedAt: performance.now() }),

  stripCollapsed: true,
  setStripCollapsed: (v) => set({ stripCollapsed: v }),
  toggleStripCollapsed: () => set((s) => ({ stripCollapsed: !s.stripCollapsed })),

  ghostBus: false,
  setGhostBus: (v) => set({ ghostBus: v }),

  masterChorus: false,
  setMasterChorus: (v) => set({ masterChorus: v }),

  clubSim: false,
  setClubSim: (v) => set({ clubSim: v }),

  vinylLevel: 0,
  setVinylLevel: (v) => batchDubSet('vinyl', { vinylLevel: Math.max(0, Math.min(10, v)) }),

  autoDubEnabled: false,
  setAutoDubEnabled: (v) => set({ autoDubEnabled: v }),
  autoDubIntensity: 0.5,
  setAutoDubIntensity: (v) => batchDubSet('intensity', { autoDubIntensity: Math.max(0, Math.min(1, v)) }),
  /**
   * A NAMED persona, not `custom`.
   *
   * `custom` means "whatever the user has dialled in", and its ride list is
   * the channel sends alone — so a fresh boot could only ever ride the sends
   * and never reach for a control on the bus. Reported 2026-09-23: "it always
   * starts at custom ... i have never seen it twist a knob though in the ui or
   * on the controller". It had nothing to twist.
   *
   * Scientist because its rides are continuous and land on `returnGain` and
   * `echoIntensity` — two controls that exist on screen AND on the X-Touch's
   * encoder row, so the first thing a new listener sees is the machine
   * actually playing the desk.
   */
  autoDubPersona: 'scientist',
  schoolCueMoveId: null,
  setSchoolCueMoveId: (v) => set({ schoolCueMoveId: v }),
  setAutoDubPersona: (v) => set({ autoDubPersona: v }),
  autoDubMoveBlacklist: [],
  setAutoDubMoveBlacklist: (v) => set({ autoDubMoveBlacklist: v }),
  autoDubEqMode: 'both',
  setAutoDubEqMode: (mode) => set({ autoDubEqMode: mode }),
  autoDubEqDepthMult: 1.0,
  setAutoDubEqDepthMult: (v) => batchDubSet('eqDepth', { autoDubEqDepthMult: Math.max(0, Math.min(1, v)) }),
  quantize: true,
  setQuantize: (v) => set({ quantize: v }),

  opTarget: null,
  touchOpTarget: (channelId) =>
    set({ opTarget: { channelId, touchedAtMs: performance.now() } }),
  clearOpTarget: () => set({ opTarget: null }),
}));

/**
 * rAF-batched write helper — modeled on scheduleDJStoreSync (see
 * `CLAUDE.md` > "DJ param writes are rAF-batched"). Use this for any write
 * that might fire at audio-rate (e.g. recorder event writes during fast
 * performing). Callbacks run at most once per animation frame, grouped so
 * all zustand updates in the same frame flush together → single subscriber
 * broadcast per frame.
 */
let _pendingSync: ReturnType<typeof requestAnimationFrame> | null = null;
const _pendingCallbacks: Array<() => void> = [];

export function scheduleDubStoreSync(fn: () => void): void {
  _pendingCallbacks.push(fn);
  if (_pendingSync !== null) return;
  _pendingSync = requestAnimationFrame(() => {
    _pendingSync = null;
    const cbs = _pendingCallbacks.splice(0, _pendingCallbacks.length);
    for (const cb of cbs) {
      try {
        cb();
      } catch (err) {
        console.warn('[useDubStore] scheduled sync callback failed:', err);
      }
    }
  });
}

/**
 * Dev only: carry this store's data over a hot reload.
 *
 * Without it, editing anything the store imports transitively rebuilds the
 * store at its defaults and the loaded song disappears mid-session. See
 * `lib/dev/keepAcrossHmr.ts`.
 */
keepAcrossHmr(import.meta.hot, useDubStore, 'dub');

/**
 * Published for modules that must not import this store.
 *
 * `DubLanePlayer` has to know whether a live performer is running before it
 * replays a recording, and it is a leaf on the dub engine's module graph — a
 * static import of this store would pull the whole engine behind it. The
 * global is read through an optional access with a try/catch, so a consumer
 * that loads before this module simply sees no live performer.
 */
(globalThis as { __devilboxDubStore?: unknown }).__devilboxDubStore = useDubStore;
