/**
 * DubBus — the shared dub send chain. Originally inline in DrumPadEngine;
 * extracted in Phase 0 of the Tracker Dub Studio refactor so tracker channels
 * can feed it alongside drumpad pads.
 *
 * Graph (inherited verbatim from the previous DrumPadEngine inline form):
 *   input → HPF → TapeSat → [Spring | Echo | Sidechain-duck | Glue] → LPF → return → master
 *
 * Pad sources and (eventually) tracker channels connect to `this.inputNode`.
 * Interact with bus settings via setSettings(). Trigger dub moves via
 * openDeckTap / closeDeckTap / throwDeck / muteAndDub / setSirenFeedback /
 * filterDrop. Emergency drain via dubPanic().
 */

import { LfoLink } from './lfoLink';
import { endWorklet } from '@engine/audio/endWorklet';
import { createConvolution, loadKernel, type Convolution } from '@engine/audio/convolution';
import * as Tone from 'tone';
import type { DubBusSettings } from '../../types/dub';
import { DEFAULT_DUB_BUS, DUB_CHARACTER_PRESETS, ALTEC_HPF_STEPS, snapToAltecStep } from '../../types/dub';
import {
  AelapseEffect,
  PARAM_SPRINGS_DRYWET,
  PARAM_SPRINGS_LENGTH,
  PARAM_SPRINGS_DAMP,
  PARAM_SPRINGS_CHAOS,
  PARAM_SPRINGS_SCATTER,
  PARAM_SPRINGS_TONE,
} from '../effects/AelapseEffect';
import type { DubEchoEngine } from './DubEchoEngine';
import { createDubEchoEngine } from './DubEchoEngine';
import { VinylNoiseEffect } from '../effects/VinylNoiseEffect';
import { ToneArmEffect } from '../effects/ToneArmEffect';
import { MadProfessorPlateEffect } from '../effects/MadProfessorPlateEffect';
import { DattorroPlateEffect } from '../effects/DattorroPlateEffect';
import { Fil4EqEffect } from '../effects/Fil4EqEffect';
import { CalfPhaserEffect } from '../effects/CalfPhaserEffect';
import { RingModEffect } from '../effects/RingModEffect';
import { BittaEffect } from '../effects/BittaEffect';
import { generateIR, CLUB_IR_PRESETS } from './generateIR';
import { PerChannelDubFx } from './PerChannelDubFx';
import { ChannelShapeStage } from './ChannelShapeStage';
import type { ChannelShapeKind } from '@/lib/dub/channelShape';
import { getNativeAudioNode } from '@utils/audio-context';
import type { DJMixerEngine } from '../dj/DJMixerEngine';
import type { DeckId } from '../dj/DeckEngine';
import { clearAllPendingThrows } from './DubActions';
import { SidechainSourceRouter } from './SidechainSourceRouter';
import { fireParamLiveSubscribers } from '@/midi/performance/parameterRouter';

/**
 * The HPF slider's position for a frequency, 0..1.
 *
 * Mirrors `DUB_BUS_PARAMS['dub.hpfCutoff']` in the MIDI router, which maps a
 * control to `20 + n * 980` Hz — so a control announced with this lands where
 * the same control would land if a CC had moved it.
 *
 * Clamped, and it has to be: the Altec sweep climbs to 10 kHz while the slider
 * only covers 20 Hz to 1 kHz, so the top of a big sweep pegs the control
 * rather than running off the end of it.
 */
function hpfHzToNormalized(hz: number): number {
  if (!Number.isFinite(hz)) return 0;
  return Math.max(0, Math.min(1, (hz - 20) / 980));
}

/**
 * Where the HPF control's Hz lands on the FULL MIX.
 *
 * The bus HPF and the master-insert HPF were fed the same number. They are not
 * the same quantity: on the wet path 70 Hz is voicing — it keeps the echo
 * feedback out of the mud — while on the dry mix it is a subtractive filter
 * across the whole song. `hpfStepped` (the default) snaps to Altec positions
 * whose LOWEST is 70 Hz, so merely switching the bus on high-passed the entire
 * mix at 70 Hz with no way to turn it off, and the BASS shelf at 60 Hz then
 * boosted a band that had already been removed. Measured on the live insert at
 * bassShelfGainDb 12 with masterBassPunchDb 6: insertIn 0.015687 ->
 * afterShelf 0.016667, +0.5 dB for +18 dB of shelf, while `masterToneTrim`
 * charged the whole mix for the boost. That is exactly the reported symptom —
 * "the music gets quieter but no more bass" (2026-09-22).
 *
 * At rest the dry mix is therefore left whole - at ANY setting of the knob,
 * not only the lowest. The knob's steady value is the bus-input / return HPF
 * (the presets set 120-300 Hz to "roll off more bass so the tail sits above
 * the mix", and the parameter is described as the bus input HPF); following
 * it on the full mix high-passed the whole song at 240 Hz whenever such a
 * preset was loaded - "a lot of bass is lost when i turn dub bus on"
 * (2026-09-30). The full mix follows only a filter MOVE (Rise) while it is
 * above the knob's setting, which is where a Tubby sweep is heard, and comes
 * back to transparent when the move ends.
 *
 * @param hz        the filter position now
 * @param originHz  the knob's steady setting (the move's origin)
 */
const MASTER_HPF_IDLE_HZ = 20;
/** How long a switched-off bus keeps running, for its longest echoes to die. */
const BUS_DRAIN_MS = 30_000;

/** The sidechain pump's compressor curve (knee dB, ratio) and its threshold for a SIDECHAIN amount. */
const SIDECHAIN_KNEE_DB = 6;
const SIDECHAIN_RATIO = 6;
/** Spring wet and plate send kept under a tape throw, as a share of their knobs (voiceTapeThrow). */
const TAPE_THROW_SPRING_SCALE = 0.15;
const sidechainThresholdDb = (amount: number | undefined) => -6 - (amount ?? 0.15) * 30;
/** The glue compressor's curve when engaged. */
const GLUE_THRESHOLD_DB = -14;
const GLUE_KNEE_DB = 8;
const GLUE_RATIO = 3;
/** Chain-order crossfade length: the old order's edges fade out while the new order's fade in. */
const CHAIN_XFADE_SEC = 0.10;
/** Equal-power gate curves (cos out, sin in) for the chain-order crossfade. */
const CHAIN_FADE_OUT = Float32Array.from({ length: 32 }, (_, i) => Math.cos((i / 31) * Math.PI / 2));
const CHAIN_FADE_IN = Float32Array.from({ length: 32 }, (_, i) => Math.sin((i / 31) * Math.PI / 2));
/** Spring wet output on a preset change: off this long (the param writes can
 *  ring the waveguides), then ramped back in over SPRING_FADE_IN_SEC. */
const SPRING_HOLD_SEC = 0.15;
const SPRING_FADE_IN_SEC = 0.25;
function masterHpfHzFor(hz: number, originHz: number): number {
  return hz > originHz && hz > ALTEC_HPF_STEPS[0] ? hz : MASTER_HPF_IDLE_HZ;
}
import { RE201Effect } from '../effects/RE201Effect';
import { AnotherDelayEffect } from '../effects/AnotherDelayEffect';
import { TapeEcho2Effect } from '../effects/TapeEcho2Effect';
import { RETapeEchoEffect } from '../effects/RETapeEchoEffect';
import { computeAutoEQ, detectLoFiSources } from './AutoEQ';
import { DubBusEnhancer } from './DubBusEnhancer';
import { buildInstrumentHints } from '@engine/TrackerAnalysisPipeline';
import { useTrackerAnalysisStore } from '@/stores/useTrackerAnalysisStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { resolveVinylLevel, isRecordSpinning, VINYL_STOP_FADE_MS } from '@/lib/dub/vinylLevel';
import { useTransportStore } from '@/stores/useTransportStore';
import { useDJStore } from '@/stores/useDJStore';
import { ChannelTapBaselines } from '@/lib/dub/channelTapBaseline';
import { makeSoftClipCurve } from '@/lib/dub/softClipCurve';
import { AuditionHold } from '@/lib/dub/auditionHold';
import { pickSirenVoice, presetSirenVoice, type SirenTaste, type SirenVoice } from './sirenVoice';
import { DUB_SIREN_PRESETS } from '@/constants/synthPresets/dubSiren';
import type { DubSirenConfig } from '@/types/instrument';
import { clampExtFeedback } from '@/lib/dub/extFeedbackCeiling';
import { compressorMakeupTrim } from '@/lib/dub/compressorMakeup';
import { makeTapeSatCurve } from '@/lib/dub/tapeSatCurve';
import { sweepBranchNorm, sweepMix } from '@/lib/dub/sweepLevel';
import { settingsWriteChangesBus } from '@/lib/dub/settingsWrite';
import { generatedPeak, getProgrammeLevel } from './programmeReference';
import { loadedSongChip } from '@/lib/autoFx/loadedSongChip';
import { FurnaceDispatchPlatform } from '@/engine/furnace-dispatch/platforms';
import type { ChipDubSynths, ChipDubSynthsClass } from './chipDubSynths';
import {
  SILENT_PROGRAMME_PEAK,
  readProgrammeFromAnalyser,
  shelfTrimDb,
  smoothProgrammeLevel,
  type ProgrammeLevel,
} from '@/lib/dub/programmeLevel';
import { lowMidDipDbFor } from '@/lib/dub/lowMidDip';
import { WET_GESTURE_LIFT } from '@/lib/dub/wetGestureLift';
import { detectLowFundamental, SubPitchTracker } from '@/lib/dub/lowFundamental';
import { lowBandGainsFor, LOW_SAT_KNEE } from '@/lib/dub/lowBandCrossover';
import { rideTrim, spendRide, bufferPeak } from '@/lib/dub/trimRide';
import { RIDER_REST, type RiderState } from '@/lib/dub/gainRider';
import { tapWhileSounding, isSounding, subscribeSounding } from '@/engine/audio/signalPresence';

/**
 * Loudest sample in a captured ring, so a capture can tell whether it caught
 * the music or caught silence.
 *
 * The capture moves guarded themselves with `if (!frames)`, which tests how
 * LONG the ring is, not whether anything is in it. A ring that has been
 * allocated and filled with zeros reports its full length — 38400 frames for
 * 0.8s at 48kHz — and passes that check, so "snapshot received" was logged
 * either way and the reverse played back silence. Reported 2026-09-21 as
 * Reverse and Backward being dead, with a console log that looked healthy.
 */
function capturedPeak(left: Float32Array, right: Float32Array, frames: number): number {
  let peak = 0;
  const n = Math.min(frames, left.length, right.length);
  // Every 16th sample: enough to tell silence from signal, cheap enough to run
  // on the audio thread's reply without a stall.
  for (let i = 0; i < n; i += 16) {
    const l = Math.abs(left[i]);
    const r = Math.abs(right[i]);
    if (l > peak) peak = l;
    if (r > peak) peak = r;
  }
  return peak;
}

/**
 * How much to scale a captured buffer so it plays back at a level the listener
 * can actually hear.
 *
 * A capture taps a channel SEND, not the programme, so it arrives far quieter
 * than the music it came from — measured peaks of 0.11 to 0.15 against a
 * programme peaking around 0.4. Played at a fixed gain the reverse sits under
 * the mix and reads as nothing happening.
 *
 * Bounded at both ends: a silent capture must not be multiplied into noise, and
 * a hot one must not be attenuated so far that the gesture disappears.
 */
function captureNormalisation(moveId: string, capturedPeak: number): number {
  if (!(capturedPeak > CAPTURE_SILENCE_PEAK)) return 1;
  const target = generatedPeak(moveId);
  return Math.max(0.5, Math.min(12, target / capturedPeak));
}

/**
 * Tell the user a capture found nothing — at most once in a while.
 *
 * The console line fires every time, because a diagnostic that skips events is
 * useless. The TOAST does not: `reverseEcho` retries its snapshot up to three
 * times, so one click produced three notifications, and AutoDub firing a
 * capture move into a quiet bus produced a stream of them. Reported 2026-09-21.
 *
 * A performer mid-set cannot act on the second and third copies, and a surface
 * that nags is worse than one that stays quiet: the warning still reaches
 * anyone who looks, and the console keeps the full record.
 */
let _lastCaptureSilenceToastMs = 0;
const CAPTURE_SILENCE_TOAST_GAP_MS = 8000;

/**
 * How long after the capture node is created its ring cannot be full.
 *
 * The node is built lazily on first use, so the first capture of a session
 * reads a ring that has had no time to fill — and `backwardReverb` has no retry
 * loop, so it warned immediately. That is a guaranteed false alarm on the first
 * click, which is exactly the moment a warning is least welcome and least true.
 * Longer than the longest capture window (0.8s) with room to spare.
 */
const CAPTURE_RING_FILL_MS = 1200;

function toastCaptureSilence(message: string, ringReadyAtMs: number): void {
  const now = Date.now();
  // Still filling: the silence is expected, not a fault worth reporting.
  if (now < ringReadyAtMs) return;
  if (now - _lastCaptureSilenceToastMs < CAPTURE_SILENCE_TOAST_GAP_MS) return;
  _lastCaptureSilenceToastMs = now;
  void import('@stores/useNotificationStore').then(({ notify }) =>
    notify.warning(message)
  ).catch(() => {});
}

/** Below this a capture is silence, not quiet audio. */
const CAPTURE_SILENCE_PEAK = 1e-4;

/**
 * How often a HELD announcement repeats itself.
 *
 * Must stay under `LIVE_HOLD_MS` in `useLiveDubParam` (400 ms), or a control
 * falls back to its resting value between refreshes and flickers.
 */
const ANNOUNCE_REFRESH_MS = 150;

/**
 * The sweep rate fader's range, shared by the announcing side and the control.
 *
 * The live channel carries 0..1, so both ends have to agree on what that
 * means; keeping the bounds here stops the two from drifting apart the way the
 * EQ band table nearly did.
 */
export const SWEEP_RATE_MIN_HZ = 0.05;
export const SWEEP_RATE_MAX_HZ = 3;

export function normalizeSweepRate(hz: number): number {
  const span = SWEEP_RATE_MAX_HZ - SWEEP_RATE_MIN_HZ;
  return Math.max(0, Math.min(1, (hz - SWEEP_RATE_MIN_HZ) / span));
}

export function denormalizeSweepRate(n: number): number {
  return SWEEP_RATE_MIN_HZ + n * (SWEEP_RATE_MAX_HZ - SWEEP_RATE_MIN_HZ);
}

/** Where the master insert's safety clipper starts to saturate. */
const MASTER_CLIP_THRESHOLD = 0.9;
/** Ceiling for the master's linear low-end lift, shelf plus punch. See `_resolveMasterLowEnd`. */
const MASTER_LOW_CEILING_DB = 12;
/** How often the master trim re-reads the programme while the insert is active. */
const TRIM_WATCH_MS = 250;
/** Time constant for trim moves: ~95 % of a step lands inside one tick, with no edge to hear. */
const TRIM_RAMP_SEC = 0.08;

const DECK_IDS: DeckId[] = ['A', 'B', 'C'];

/**
 * Safe biquad AudioParam ramp. Chrome's native BiquadFilterNode is sensitive
 * to simultaneous freq/Q/gain changes via `setTargetAtTime` — the exponential
 * approach + its short time-constant can leave the filter's internal state
 * transiently unstable, which Chrome surfaces as "state is bad, probably due
 * to unstable filter caused by fast parameter automation" and latches the
 * param buffer to NaN (permanent silence on everything downstream in the
 * chain).
 *
 * This helper does the four moves Chrome tolerates reliably:
 *   1. cancelScheduledValues — clears any prior setTargetAtTime tail.
 *   2. setValueAtTime(current) — pins the starting point so the ramp has
 *      a known origin.
 *   3. linearRampToValueAtTime(target, now + duration) — deterministic end,
 *      linear trajectory, no exponential asymptote.
 *   4. (No step — single linear ramp covers it.)
 *
 * Used for ALL at-risk bus biquad params (hpf cascade, bassShelf,
 * feedbackShelfComp, midScoop, and their master counterparts).
 */
function rampBiquadParam(param: AudioParam, target: number, now: number, duration = 0.05): void {
  try {
    const safeTarget = Number.isFinite(target) ? target : 0;
    const current = Number.isFinite(param.value) ? param.value : safeTarget;
    param.cancelScheduledValues(now);
    param.setValueAtTime(current, now);
    param.linearRampToValueAtTime(safeTarget, now + duration);
  } catch { /* ok */ }
}


/**
 * Soft-compression curve for channel→dub send levels. Keeps low/mid slider
 * travel essentially untouched (identity at 0, near-identity through 0.5) but
 * rolls the top off so pulling a fader to max doesn't drown the dry signal in
 * reverb. At x=1.0 the effective send is 0.7 (~−3 dB vs. linear), which tames
 * the overall wet loudness while preserving the "phatness" that comes from
 * the low-mid range where the curve is nearly linear.
 *
 *   x=0.25 → 0.245   x=0.50 → 0.463   x=0.75 → 0.624   x=1.00 → 0.700
 */
function applyDubSendCurve(x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 0.7;
  return x * (1 - 0.3 * x * x);
}


/**
 * Generate a pink noise AudioBuffer using Paul Kellet's three-stage filter.
 * -3 dB/oct rolloff, cheap, and indistinguishable from "real" pink at the
 * very low levels we'll play it back at. Mono buffer is fine — the noise
 * floor of dub records was mono anyway (single tape head).
 */
function makePinkNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const frames = Math.floor(sr * durationSec);
  const buffer = ctx.createBuffer(1, frames, sr);
  const data = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < frames; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.0990460;
    b1 = 0.96300 * b1 + white * 0.2965164;
    b2 = 0.57000 * b2 + white * 1.0526913;
    // Sum + gentle normalization (Kellet's coefficients peak at ~2.6)
    data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.22;
  }
  return buffer;
}

/**
 * Should a channel-scoped dub send fall back to the whole-mix tap?
 *
 * The whole-mix tap exists for engines that render a single stereo output
 * (SID's ScriptProcessor path, most UADE replayers): there is no per-channel
 * audio to tap, so a channel's dub send raises one shared tap instead. Its
 * level is `max()` of every channel slider, which is why raising one channel
 * appears to move a master control — there IS only one control.
 *
 * That fallback must NOT engage for engines which really do expose
 * per-channel outputs. Hively/AHX is the case that exposed this: its worklet
 * carries 37 stereo outputs (main mix + 4 isolation slots + 32 dub sends) and
 * the engine implements IsolationCapableEngine, but a whole-mix tap was
 * registered for it unconditionally by NativeEngineRouting. In
 * `openChannelTap` the whole-mix branch is tested BEFORE the cold-channel
 * activation branch, so the per-channel path was permanently shadowed — every
 * "throw channel 1" threw the entire mix, and the throw's release restored to
 * max-of-sliders rather than silence, so the mix kept feeding the echo and
 * the bus rang indefinitely.
 *
 * Pure so it can be tested without constructing a DubBus (which needs a live
 * AudioContext).
 */
/**
 * Whether the dub bus should treat channels as isolatable: the playing
 * engine's own report when there is one, else the editor mode's usual engine.
 */
export function effectiveChannelIsolation(modeIsolation: boolean, engineIsolation: boolean | null): boolean {
  return engineIsolation ?? modeIsolation;
}

export function shouldFallBackToWholeMix(
  preferChannelIsolation: boolean,
  wholeMixTapCount: number,
): boolean {
  if (preferChannelIsolation) return false;
  return wholeMixTapCount > 0;
}

// ── Singleton accessor for synchronous DubBus access ────────────────────────
// The mixer store needs synchronous access to route SID voice dub sends
// without async import chains. Set by DubBus constructor, cleared by dispose.
let _activeDubBus: DubBus | null = null;
export function getActiveDubBus(): DubBus | null { return _activeDubBus; }

// Dev-only console handle. Lets a runaway be read live:
//   __dubBus().getDiagnosticSnapshot()
// Stripped from production builds by the import.meta.env.DEV guard.
if (typeof window !== 'undefined' && (import.meta as { env?: { DEV?: boolean } }).env?.DEV) {
  (window as unknown as Record<string, unknown>).__dubBus = () => _activeDubBus;
}


/**
 * The dub siren synth's output peak, as a fraction of full scale, at the
 * level it is triggered with. Measured 2026-09-30: asked for a 0.085 peak, the
 * bus input read 0.035 - the synth peaks at ~0.41. generatedPeak's number is
 * the peak the siren should HAVE, so the level gain divides by this.
 */
const SIREN_SYNTH_PEAK = 0.41;

/**
 * The siren's echo loop (echo out -> feedback -> bus input) sits on top of the
 * echo's own regen, so the loop's gain per repeat is about echoIntensity plus
 * the siren feedback. At the defaults (0.62 + 0.85) it was 1.47: held, the loop
 * ran away to the bus ceiling and the siren came out 7.9 dB over its
 * programme-referenced target (sirenLevelAndTail.test.ts, 2026-12-05). The
 * setting now scales the headroom left under SIREN_LOOP_CEILING, so the knob
 * stays live and the held loop always converges.
 */
const SIREN_LOOP_CEILING = 0.92;
/** Echo repeats the siren loop takes to close after release, so the echo rings out. */
const SIREN_TAIL_REPEATS = 6;

/** Loop feedback gain for a `sirenFeedback` amount (0..0.95) over an echo regen of `echoIntensity`. */
export function sirenLoopFeedback(amount: number, echoIntensity: number): number {
  const headroom = Math.max(0, SIREN_LOOP_CEILING - echoIntensity);
  return (Math.max(0, Math.min(0.95, amount)) / 0.95) * headroom;
}

/**
 * Ceiling of the Sub Bass Bed's mix ratio: at most the dry low band again
 * (+6 dB in the band). The bed sums into the safety clipper, so there is no
 * reason for a performance control to go further.
 */
const SUB_BED_MAX_MIX = 1;

/**
 * Where the Sub Bass Bed stops passing audio.
 *
 * 110 Hz was the first value and it was wrong: it discarded everything a small
 * speaker actually reproduces, so Bed was provably running, provably adding
 * signal, and still inaudible at 8x overdrive (reported 2026-10-01). A layer
 * that only carries 60-90 Hz cannot be heard without a woofer.
 *
 * 250 Hz keeps the bass's harmonics instead of just its fundamental, so the
 * layer lands in the range every speaker reproduces and reads as audible
 * thickness. The trade is explicit: this is bass PRESENCE, not true sub. A
 * control named Sub Harm cannot be pure sub and audible on small speakers at
 * the same time, and audibility on the performer's own speakers is the one
 * that matters — a monitor-only sub layer is a feature nobody hears.
 */
const SUB_BED_CEILING_HZ = 250;

/**
 * What the bed's mix ratio is when the move is asked for full intent (`level`
 * 1, its default).
 *
 * 0.35 rather than 1.0 because the band's ceiling is 250 Hz, not 110: a wide
 * low layer at unity is a large addition to the mix's mid-bass, which reads as
 * a boost rather than as depth. The pulse can afford full scale because it is
 * a single enveloped sine; this is a whole band of the programme.
 */
const SUB_BED_MIX_AT_FULL_INTENT = 0.35;

export class DubBus {
  // ─── Shared Dub Bus — Vintage King Tubby / Scientist chain ─────────────────
  // Sources fanning into `input`:
  //   1. Pads with dubSend > 0 — per-voice gain created in triggerPad().
  //   2. DJ deck taps (A/B/C)  — gain=0 at rest, opened by dub-throw pads.
  //   3. Feedback tap           — post-echo → feedback → input (siren).
  //   4. Noise source           — loop of pink noise ~-55 dBFS, baked into
  //                               the mix so drops reveal the dub "floor".
  //
  // Chain order (vintage authentic — matches 1970s Tubby/Scientist signal path):
  //   input → HPF(180Hz) → TapeSat(asymmetric tanh) → Echo(RE-201) → Spring
  //                                                                    ↓
  //         ← feedback ← echoOut ─────────────────────────────────────┘
  //   Spring.output → SidechainComp(fast, pumping) → GlueComp(slow, dubplate)
  //                 → LPF(filter drop sweeps) → return → master
  //
  // Key authenticity points:
  //   - Echo → Spring (not Spring → Echo): every echo repeat gets washed with
  //     plate/spring character. That's THE dub signature.
  //   - Tape saturation BEFORE the echo: crunches input the way an MCI board
  //     would, gives the echo something to chew on.
  //   - Glue compressor AFTER pumping: recreates the slow compression of
  //     cutting straight to acetate — softens transients on the tail.
  //   - Pink noise floor: +minuscule hiss that becomes audible during mute-
  //     and-dub drops, giving the dub "texture" a tape feel.
  private input: GainNode;
  /** Altec-style HPF — 3 cascaded biquads (6 dB/oct each) = 18 dB/oct
   *  composite slope, matching the original Altec 9069B 3rd-order T-network.
   *  `this.hpf` is stage 1 (primary reference used elsewhere in the bus);
   *  stages 2-3 chain internally. Stepped mode (settings.hpfStepped) snaps
   *  frequency to the 11 Altec positions; continuous mode is a smooth sweep. */
  private hpf: BiquadFilterNode;
  private hpf2: BiquadFilterNode;
  private hpf3: BiquadFilterNode;
  /** Altec 9069B T-network resonant peak — peaking BiquadFilter positioned
   *  immediately after the 3-stage HPF cascade. The real Altec T-network has
   *  a resonant hump just above the cutoff frequency; this reproduces it.
   *  Frequency tracks hpfCutoff so the peak follows every sweep step. */
  private hpfResonance: BiquadFilterNode;
  // ─── Sound coloring stage (research 2026-04-20_dub-sound-coloring.md) ──
  // King Tubby bass shelf — resonant low-shelf at ~90 Hz for the dub
  // "weight." Sits after the HPF so it doesn't amplify sub-rumble.
  private bassShelf: BiquadFilterNode;
  // Compensating low-shelf cut in the feedback path — mirrors bassShelf
  // boost as a cut so the round-trip bass gain stays at 0 dB. Without
  // this, bass content inside the feedback loop gets amplified every
  // iteration (shelf boost → saturator clips to 1.0 → feedback sends
  // back → shelf boosts again → stable full-amplitude bass drone).
  private feedbackShelfComp: BiquadFilterNode;
  /** Inverse of `hpfResonance` for the feedback path.
   *
   *  `bassShelf` has always had `feedbackShelfComp` mirroring it as a cut so a
   *  trip round the loop is unity. `hpfResonance` — the Altec 9069B T-network
   *  hump, a Q-2.0 peak sitting on the HPF cutoff — had no such mirror, so its
   *  gain multiplied on EVERY pass. At hpfResonanceDb 2.5 that is x1.33 per
   *  pass; with feedback pushed toward 0.95 by a throw the loop exceeds unity
   *  at the resonant frequency and grows without bound. Since the cutoff sits
   *  low, that frequency is in the bass — the "slow bass crawl" report of
   *  2026-09-17. Tracks hpfResonance's frequency/Q with negated gain. */
  private feedbackResonanceComp: BiquadFilterNode;
  /**
   * One render quantum of delay closing the siren feedback loop into `input`.
   *
   * The loop runs echo output -> feedback -> input, and the echo's output
   * carries its dry path, so without this the cycle holds no DelayNode. The
   * Web Audio spec mutes such a cycle, and spec-following engines do:
   * Firefox and node-web-audio-api rendered the bus input — and so the whole
   * bus — as silence. Chrome processes the cycle with an implicit one-quantum
   * delay instead, which is exactly what this makes explicit, so Chrome
   * sounds the same.
   */
  private feedbackLoopDelay!: DelayNode;
  /** Ext-feedback variant of feedbackShelfComp. The external return loop
   *  recirculates post-return audio back into the bus input, so it needs the
   *  same bass compensation as the internal feedback path. */
  private extFeedbackShelfComp: BiquadFilterNode;
  /** NaN/Inf scrubber inserted between `echo.output` and `this.feedback`.
   *  Starts life as a passthrough GainNode while the AudioWorklet module
   *  loads, then the worklet is spliced in-place (transparent to the rest
   *  of the graph). Prevents transient non-finite samples from the echo
   *  engine (e.g. first block of a freshly-initialised RE-201 WASM
   *  worklet, or a disposed ToneAudioNode's final block) from latching
   *  the feedback-chain biquads to "state is bad" permanently.
   *  Ref: 2026-04-29 Tubby-preset crash investigation. */
  private _feedbackScrubber: AudioNode;
  private _feedbackScrubberIsWorklet = false;
  /** Parameters a move is currently HOLDING away from their resting value. */
  private _heldAnnouncements = new Map<string, ReturnType<typeof setInterval>>();
  /** When the reverse-capture ring can first be expected to hold audio. */
  private _reverseCaptureReadyAtMs = 0;
  /** Drive value the post-echo saturator curve was last built for. */
  private _lastPostEchoSatDrive = -1;
  /** Pending coalesced rebuild of that curve, if a drag is in progress. */
  private _postEchoSatCurvePending: ReturnType<typeof setTimeout> | null = null;
  /** NaN/Inf scrubber inserted between `spring.output` and the post-spring
   *  forward chain (sidechain → glue → midScoop → lpf → master*). Same
   *  story as the feedback scrubber but on the FORWARD path: a NaN sample
   *  from a freshly-swapped echo engine propagates echo→spring→sidechain
   *  and latches the 5 forward biquads (midScoop, lpf, masterBassShelf,
   *  masterMidScoop, masterLpf) to "state is bad" — exactly what the
   *  2026-04-29 anotherDelay→re201 swap reproduced even with the
   *  feedback-tap scrubber active. Same worklet, dual-path coverage. */
  private _forwardScrubber: AudioNode;
  private _forwardScrubberIsWorklet = false;
  /** Third NaN-scrubber sitting between echo.output and spring.input.
   *  Catches NaN/Inf transients from the WASM echo engine's first audio
   *  block BEFORE they hit the spring reverb worklet. Without this,
   *  selecting Tubby / Perry (which swap echo engines to RE-201 /
   *  anotherDelay) produces a "bwoooaap" bass transient followed by
   *  permanently silent reverb — the spring worklet's internal WASM
   *  state latches to silence when fed pathological input and our
   *  downstream forward scrubber (post-spring) can't unstick it. */
  private _echoSpringScrubber: AudioNode;
  private _echoSpringScrubberIsWorklet = false;
  // Scientist mid-scoop — peaking cut around 700 Hz. Sits on the return
  // side (post-comp) so it shapes the already-echoed/sprung signal.
  private midScoop: BiquadFilterNode;
  // Stereo M/S width — splits L/R into mid (L+R) and side (L-R), applies
  // width to the side channel, recombines. width=0 → mono, 1 → neutral,
  // 2 → doubled side (Mad Professor ping-pong style).
  private stereoSplit: ChannelSplitterNode;
  private stereoMid: GainNode;
  private stereoSide: GainNode;
  private stereoInvertR: GainNode;
  private stereoMerge: ChannelMergerNode;
  private tapeSat: WaveShaperNode;    // asymmetric tanh — MCI board bite

  // ─── Perry tape stack (optional alt to single tapeSat) ─────────────────
  // Models the 4-track-bounce workflow Perry used at Black Ark — each bus
  // signal hits 3 WaveShapers in parallel, each with different drive +
  // uncorrelated wow (independent LFO phase). Perceptually: more "compressed
  // + gritty with organic motion" vs a single-path saturator.
  //
  // Always constructed to keep the graph stable. Enabled/disabled via
  // crossfade between `tapeSatBypass` (normal path) and `tapeStackMix`
  // (the 3-path sum). Switching is smooth, not re-wired.
  private tapeStackPaths: Array<{
    inGain: GainNode;       // per-path input split
    delay: DelayNode;       // wow — tiny delay modulated by path LFO
    delayLfo: OscillatorNode;
    delayLfoGain: GainNode;
    shaper: WaveShaperNode; // per-path saturation at different drive
    outGain: GainNode;      // per-path mix → tapeStackMix
  }> = [];
  private tapeStackMix: GainNode;    // sum of 3 paths, gated by tapeSatMode
  private tapeSatBypass: GainNode;   // single-path pass, gated by tapeSatMode

  // ─── External feedback loop ───────────────────────────────────────────
  // Routes return path back to echo input through a peaking EQ + gain,
  // implementing Messian Dread's "mixer as instrument" technique.
  private extFeedbackGain: GainNode;
  private extFeedbackEq: BiquadFilterNode;
  // One-block delay ensures the ext-feedback cycle contains a native
  // DelayNode so the Web Audio renderer can topologically sort it.
  private extFeedbackDelay: DelayNode;
  /** Hard ceiling on the external feedback loop. Persona-independent: no
   *  musical setting may disable it. tanh soft-clip, unity asymptote. */
  private extFeedbackLimit: WaveShaperNode;

  // ─── Club simulation (convolution on the echo return) ─────────────────
  /** Made when club sim is first enabled. */
  private clubConvolver: Convolution | null = null;
  private clubDry: GainNode;
  private clubWet: GainNode;
  private _clubSimPreset: string = '';
  /** Whether the club convolver is currently connected to return_. Only while club sim is enabled. */
  private _clubConvolverWired = false;

  // ─── Chain order state ─────────────────────────────────────────────────
  /** Current core routing order. Updated by _applyCoreRouting(). */
  private _chainOrder: 'echoSpring' | 'springEcho' | 'parallel' = 'echoSpring';
  /** Monotonic version counter for racing setChainOrder / worklet loads. */
  private _routingVersion = 0;
  /** Feedback gain held while a setChainOrder crossfade is in flight (null when none). */
  private _chainOrderHeldGains: { feedback: number } | null = null;
  /** Every chain-order-dependent edge runs through its own gain node, so a
   *  chain-order change crossfades the old edges out and the new ones in
   *  instead of muting the bus across a disconnect/connect splice. */
  private _coreGates = new Set<{ src: AudioNode; dst: AudioNode; g: GainNode }>();
  /** Latest spring output hold; an older hold's release must not cut a newer one short. */
  private _springHoldToken = 0;

  // ─── Liquid sweep — parallel comb filter with LFO ─────────────────────
  // Flanger-family short-delay comb (1-10 ms modulated delay + feedback)
  // taking the user's "liquid drums" motion cue. Feedback loop has an HPF
  // to prevent sub build-up each recirculation (critical for dub — fb
  // without HPF muddies instantly on reggae basslines). Parallel send
  // off the HPF cascade output; summed at tapeSat input so the flanged
  // signal gets saturation + echo + spring like the dry.
  private sweepInput: GainNode;       // parallel tap point
  private sweepDelay: DelayNode;
  private sweepLfo: OscillatorNode;
  private sweepLfoGain: GainNode;
  private sweepFeedback: GainNode;
  private sweepFeedbackHpf: BiquadFilterNode;
  private sweepOutput: GainNode;      // wet share of the sweep mix (sweepMix(amount).wet)
  /** The main path's share of the sweep mix (sweepMix(amount).dry) - see sweepLevel.ts. */
  private sweepDry!: GainNode;
  /** The sweep amount now playing (settings, a sweep move, ...). */
  private _sweepAmountNow = 0;
  // ─── True phaser (CalfPhaser WASM) — alternative to comb sweep ────────
  // Both comb and phaser are permanently wired from sweepInput; their
  // output gains crossfade based on sweepMode. No disconnect/reconnect.
  private phaser: CalfPhaserEffect;
  private phaserOutput: GainNode;     // 0 when sweepMode='comb', sweepAmount when 'phaser'
  private combOutput: GainNode;       // sweepAmount when sweepMode='comb', 0 when 'phaser'
  // Diagnostic analyser taps either side of the phaser — see the wiring in
  // the constructor for why the branch needed to become measurable.
  private phaserInProbe!: AnalyserNode;
  private phaserOutProbe!: AnalyserNode;
  /**
   * Post-branch tap: what the Liquid sweep actually contributes to the mix.
   *
   * The phaser probes above answer "is the branch alive"; they cannot answer
   * "is the sweep audible", because between the branch output and the master
   * sit the wet-mix gain and the tape stage. `phaserOutRms` non-zero while the
   * move is inaudible is exactly the state Liquid spent this session in, and
   * without a tap here nothing in the system could tell those apart.
   */
  private sweepOutProbe!: AnalyserNode;
  // ─── Return EQ — WASM parametric inserted between midScoop and LPF ────
  // Always 100% wet (series insert). Bypass via flat gain (0 dB).
  private returnEQ: Fil4EqEffect;
  // ─── Post-echo tape saturation — degrades echo repeats ─────────────
  private postEchoSat: WaveShaperNode;
  private postEchoSatBypass: GainNode;   // 1 when off (dry through), 0 when sat on
  private postEchoSatWet: GainNode;      // 0 when off, 1 when sat on
  // ─── Ring modulator — parallel send ────────────────────────────────
  private ringMod: RingModEffect;
  private ringModSend: GainNode;         // amount of ring mod mixed into bus
  // ─── Lo-fi / voltage starve — bitcrusher ──────────────────────────
  private lofi: BittaEffect;
  private lofiSend: GainNode;            // gated on/off
  private lofiBypass: GainNode;          // dry bypass when off
  /** Aelapse-ported spring-reverb DSP (C++ → WASM). Replaces the old
   *  Tone.js-based SpringReverbEffect — proper tank simulation with chaos,
   *  damping, and per-spring scatter. Delay side disabled since the bus
   *  already runs SpaceEcho as its dedicated tape-head chain. */
  private spring: AelapseEffect;
  /** Receives per-channel reverb sends and routes directly to spring.input,
   *  bypassing the echo chain. Allows each channel to have an independent
   *  spring reverb send level separate from its main dub send. */
  private drySpringBus!: GainNode;
  // Optional plate-stage insert — see `setPlateStage` + the DubBusSettings
  // `plateStage` field. null when plateStage='off'. Instantiated lazily.
  private plateStage: MadProfessorPlateEffect | DattorroPlateEffect | null = null;
  // Send gain that feeds the plate input. On/off gate via mix level.
  // When plateStage is null, this node is disconnected.
  private plateSend: GainNode | null = null;
  private static readonly PLATE_SWAP_SEC = 0.12;
  /** Cached mirror of the current springs dry/wet so dubPanic + mini-drain
   *  can zero it and restore without re-reading the engine. Mirrors what
   *  SpringReverbEffect's `.wet` used to hold inline. */
  private _springWetCache: number = 0.55;
  private _springsChaosCache: number = 0.20; // tracks current chaos for kickSpring restore

  /** Set the Aelapse springs dry/wet AND cache it. Use everywhere old code
   *  did `this.spring.wet = v`. */
  private _setSpringWet(v: number): void {
    this._springWetCache = v;
    try { this.spring.setParamById(PARAM_SPRINGS_DRYWET, v); } catch { /* ok */ }
    // Single choke point for the spring, so one announcement covers every
    // route that changes it.
    this.announce('dub.springWet', v);
  }

  /** Asynchronously load `nan-scrubber.worklet.js` and splice the worklet
   *  in place of the placeholder GainNode on the feedback tap. Idempotent;
   *  no-ops if already upgraded or if the load fails (falls back silently
   *  to the passthrough — bus still functions, just without the NaN guard).
   *  Only called once from the constructor. */
  private async _loadFeedbackScrubberWorklet(): Promise<void> {
    if (this._feedbackScrubberIsWorklet) return;
    try {
      const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
      if (!DubBus._scrubberModuleLoaded.has(this.context)) {
        let p = DubBus._scrubberModulePromises.get(this.context);
        if (!p) {
          p = this.context.audioWorklet.addModule(`${base}worklets/nan-scrubber.worklet.js`);
          DubBus._scrubberModulePromises.set(this.context, p);
        }
        await p;
        DubBus._scrubberModuleLoaded.add(this.context);
      }
      const worklet = new AudioWorkletNode(this.context, 'nan-scrubber', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        processorOptions: { mode: 'feedback' },
      });
      /* Splice: disconnect the placeholder GainNode, connect the worklet
         in its place. feedback → (old scrubber) → feedbackShelfComp becomes
         feedback → worklet → feedbackShelfComp. Must be atomic — do the
         disconnect AFTER the connect so the feedback loop is never open. */
      try { this.feedback.connect(worklet); } catch { /* ok */ }
      try { worklet.connect(this.feedbackShelfComp); } catch { /* ok */ }
      try { this.feedback.disconnect(this._feedbackScrubber); } catch { /* ok */ }
      try { (this._feedbackScrubber as GainNode).disconnect(); } catch { /* ok */ }
      this._feedbackScrubber = worklet;
      this._feedbackScrubberIsWorklet = true;
    } catch (err) {
      console.warn('[DubBus] NaN-scrubber worklet load failed — using passthrough:', err);
    }
  }
  private static _scrubberModuleLoaded = new WeakSet<AudioContext>();
  private static _scrubberModulePromises = new WeakMap<AudioContext, Promise<void>>();

  /** Async splice path for the FORWARD scrubber. Chain-order-aware:
   *  - echoSpring: spring.output → SCRUBBER → sidechain
   *  - springEcho: echo postEchoSat → SCRUBBER → sidechain
   *  - parallel:   spring.output → SCRUBBER → sidechain (echo bypasses) */
  private async _loadForwardScrubberWorklet(): Promise<void> {
    if (this._forwardScrubberIsWorklet) return;
    const versionBefore = this._routingVersion;
    try {
      const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
      if (!DubBus._scrubberModuleLoaded.has(this.context)) {
        let p = DubBus._scrubberModulePromises.get(this.context);
        if (!p) {
          p = this.context.audioWorklet.addModule(`${base}worklets/nan-scrubber.worklet.js`);
          DubBus._scrubberModulePromises.set(this.context, p);
        }
        await p;
        DubBus._scrubberModuleLoaded.add(this.context);
      }
      if (this._routingVersion !== versionBefore) return;

      const worklet = new AudioWorkletNode(this.context, 'nan-scrubber', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        processorOptions: { mode: 'forward' },
      });
      const old = this._forwardScrubber;
      this._forwardScrubber = worklet;
      this._forwardScrubberIsWorklet = true;
      this._respliceScrubber(old, worklet);
      try { worklet.connect(this.sidechain); } catch { /* ok */ }
    } catch (err) {
      console.warn('[DubBus] forward NaN-scrubber worklet load failed — using passthrough:', err);
    }
  }

  /** Connect src → gate → dst for a chain-order-dependent edge. With a
   *  `fadeIn` curve the gate opens over CHAIN_XFADE_SEC (setChainOrder);
   *  without one it is open at once (graph build, echo engine swap). */
  private _gate(src: AudioNode, dst: AudioNode, fadeIn?: Float32Array): void {
    const g = this.context.createGain();
    if (fadeIn) g.gain.setValueCurveAtTime(fadeIn, this.context.currentTime, CHAIN_XFADE_SEC);
    src.connect(g);
    g.connect(dst);
    this._coreGates.add({ src, dst, g });
  }

  private _dropGate(e: { src: AudioNode; dst: AudioNode; g: GainNode }): void {
    try { e.src.disconnect(e.g); } catch { /* ok */ }
    try { e.g.disconnect(); } catch { /* ok */ }
    this._coreGates.delete(e);
  }

  /** Put a loaded scrubber worklet in place of its passthrough placeholder:
   *  every gate that fed or read the placeholder now feeds or reads the
   *  worklet. The placeholder's direct outputs are dropped; the caller
   *  rewires the ungated ones. */
  private _respliceScrubber(old: AudioNode, worklet: AudioNode): void {
    try { old.disconnect(); } catch { /* ok */ }
    for (const e of this._coreGates) {
      if (e.dst === old) {
        try { e.g.disconnect(old); } catch { /* ok */ }
        e.g.connect(worklet);
        e.dst = worklet;
      }
      if (e.src === old) {
        worklet.connect(e.g);
        e.src = worklet;
      }
    }
  }

  /** (Re)wire echo.output → echoSpringScrubber → spring.input. Called at
   *  initial graph build AND after every echo engine swap (since the
   *  echo instance is disposed + recreated). Uses native .connect()
   *  because AudioWorkletNodes don't play nicely with Tone.connect. */
  private _connectEchoToSpring(fadeIn?: Float32Array): void {
    const echoOut = this.echo.output as unknown;
    const springIn = this.spring.input as unknown;
    const echoOutNative = getNativeAudioNode(echoOut);
    const springInNative = getNativeAudioNode(springIn);
    if (echoOutNative && springInNative) {
      // Post-echo saturation: echo → [bypass + sat] → scrubber → spring
      // Parallel dry/wet: echoOut → satBypass → scrubber (dry path)
      //                   echoOut → postEchoSat → satWet → scrubber (wet path)
      try {
        echoOutNative.connect(this.postEchoSatBypass);
        echoOutNative.connect(this.postEchoSat);
        this.postEchoSat.connect(this.postEchoSatWet);
        this._gate(this.postEchoSatBypass, this._echoSpringScrubber, fadeIn);
        this._gate(this.postEchoSatWet, this._echoSpringScrubber, fadeIn);
      } catch { /* ok */ }
      try { this._gate(this._echoSpringScrubber, springInNative, fadeIn); } catch { /* ok */ }
      return;
    }
    console.warn('[DubBus] echo→spring scrubber insertion failed, using direct Tone.connect');
    try { this.echo.connect(this.spring); } catch { /* ok */ }
  }

  /**
   * Tear down ALL chain-order-dependent audio edges: every gate (including
   * any still fading out of a chain-order crossfade) plus the edges common
   * to all orders that hang off the echo engine. Every disconnect is
   * try-caught because only edges that exist can be removed.
   */
  private _disconnectCoreRouting(): void {
    const echoOut = this.echo.output as unknown as Tone.ToneAudioNode;
    const springOut = (this.spring as unknown as { output: Tone.ToneAudioNode }).output;
    const echoOutNative = getNativeAudioNode(echoOut as unknown);

    for (const e of [...this._coreGates]) this._dropGate(e);

    // echo → postEchoSat (common to all orders, but tied to the echo instance)
    if (echoOutNative) {
      try { echoOutNative.disconnect(this.postEchoSatBypass); } catch { /* ok */ }
      try { echoOutNative.disconnect(this.postEchoSat); } catch { /* ok */ }
    }
    try { this.postEchoSat.disconnect(this.postEchoSatWet); } catch { /* ok */ }
    try { (this._forwardScrubber as AudioNode).disconnect(this.sidechain); } catch { /* ok */ }

    // Direct Tone.disconnect fallbacks (only exist if native extraction failed at connect time)
    try { Tone.disconnect(springOut, this.sidechain as unknown as Tone.InputNode); } catch { /* ok */ }
    try { Tone.disconnect(echoOut, this.sidechain as unknown as Tone.InputNode); } catch { /* ok */ }
    try { Tone.disconnect(springOut, this.echo.input as unknown as Tone.InputNode); } catch { /* ok */ }
    try { Tone.disconnect(echoOut, this.spring.input as unknown as Tone.InputNode); } catch { /* ok */ }

    // Feedback tap from echo output
    try { Tone.disconnect(echoOut, this.feedback as unknown as Tone.InputNode); } catch { /* ok */ }
    try { this.feedback.disconnect(this._feedbackScrubber); } catch { /* ok */ }
    try { this._feedbackScrubber.disconnect(this.feedbackShelfComp); } catch { /* ok */ }
    try { this.feedbackShelfComp.disconnect(this.feedbackResonanceComp); } catch { /* ok */ }
    try { this.feedbackResonanceComp.disconnect(this.feedbackLoopDelay); } catch { /* ok */ }
  }

  /**
   * Wire the core routing topology for the given chain order. Call after
   * _disconnectCoreRouting(), during initial graph build, or from
   * setChainOrder with a `fadeIn` curve (the old order's gates fade out
   * alongside). Edges common to all orders are plain connects, which are
   * idempotent, so a second call adds only the new order's gates.
   *
   * Three orders:
   * - echoSpring: tapeSat → ECHO → [postEchoSat → scrubber] → SPRING → [scrubber] → sidechain
   * - springEcho: tapeSat → SPRING → [scrubber] → ECHO → [postEchoSat → scrubber] → sidechain
   * - parallel:   tapeSat → ECHO → [postEchoSat → sidechain] + SPRING → [scrubber → sidechain]
   *
   * All orders wire: echo.output → feedback → feedbackScrubber → feedbackShelfComp → input
   */
  private _applyCoreRouting(order: 'echoSpring' | 'springEcho' | 'parallel', fadeIn?: Float32Array): void {
    this._chainOrder = order;
    const echoOut = this.echo.output as unknown as Tone.ToneAudioNode;
    const springOut = (this.spring as unknown as { output: Tone.ToneAudioNode }).output;
    const echoOutNative = getNativeAudioNode(echoOut as unknown);
    const springOutNative = getNativeAudioNode(springOut as unknown);
    // tapeSatBypass/tapeStackMix are native GainNodes — must use native .connect()
    // to avoid the silent Tone↔native boundary failure.
    const echoInNative = getNativeAudioNode(this.echo.input as unknown);
    const springInNative = getNativeAudioNode(this.spring.input as unknown);
    const gate = (src: AudioNode, dst: AudioNode) => this._gate(src, dst, fadeIn);
    const fromTapeSat = (dst: AudioNode) => { gate(this.tapeSatBypass, dst); gate(this.tapeStackMix, dst); };
    const echoToPostSat = () => {
      if (!echoOutNative) return;
      echoOutNative.connect(this.postEchoSatBypass);
      echoOutNative.connect(this.postEchoSat);
      this.postEchoSat.connect(this.postEchoSatWet);
    };

    if (order === 'springEcho') {
      if (springInNative) fromTapeSat(springInNative);
      // spring → echoSpringScrubber → echo
      if (springOutNative) gate(springOutNative, this._echoSpringScrubber);
      if (echoInNative) {
        gate(this._echoSpringScrubber, echoInNative);
      } else {
        Tone.connect(springOut, this.echo.input as unknown as Tone.InputNode);
      }
      // echo → postEchoSat → forwardScrubber → sidechain
      if (echoOutNative) {
        echoToPostSat();
        gate(this.postEchoSatBypass, this._forwardScrubber);
        gate(this.postEchoSatWet, this._forwardScrubber);
        (this._forwardScrubber as AudioNode).connect(this.sidechain);
      } else {
        Tone.connect(echoOut, this.sidechain as unknown as Tone.InputNode);
      }
    } else if (order === 'parallel') {
      if (echoInNative) fromTapeSat(echoInNative);
      if (springInNative) fromTapeSat(springInNative);
      // echo → postEchoSat → sidechain (no scrubber between, feeds sidechain directly)
      if (echoOutNative) {
        echoToPostSat();
        gate(this.postEchoSatBypass, this.sidechain);
        gate(this.postEchoSatWet, this.sidechain);
      }
      // spring → forwardScrubber → sidechain
      if (springOutNative) {
        gate(springOutNative, this._forwardScrubber);
        (this._forwardScrubber as AudioNode).connect(this.sidechain);
      } else {
        Tone.connect(springOut, this.sidechain as unknown as Tone.InputNode);
      }
    } else {
      // echoSpring (default): tapeSat → echo → [postEchoSat → scrubber] → spring → scrubber → sidechain
      if (echoInNative) fromTapeSat(echoInNative);
      // echo → postEchoSat → echoSpringScrubber → spring
      this._connectEchoToSpring(fadeIn);
      // spring → forwardScrubber → sidechain
      if (springOutNative) {
        gate(springOutNative, this._forwardScrubber);
        (this._forwardScrubber as AudioNode).connect(this.sidechain);
      } else {
        console.warn('[DubBus] spring.output native extraction failed — bypassing forward scrubber');
        Tone.connect(springOut, this.sidechain as unknown as Tone.InputNode);
      }
    }

    // Feedback regen: echo output → feedback → scrubber → shelfComp → input.
    // Common to all orders — feedback always taps the echo output.
    Tone.connect(echoOut, this.feedback as unknown as Tone.InputNode);
    this.feedback.connect(this._feedbackScrubber);
    this._feedbackScrubber.connect(this.feedbackShelfComp);
    this.feedbackShelfComp.connect(this.feedbackResonanceComp);
    this.feedbackResonanceComp.connect(this.feedbackLoopDelay);
  }

  /** Async splice path for the ECHO→SPRING scrubber. Mirror of
   *  _loadForwardScrubberWorklet — swap in the real worklet once its
   *  module finishes loading, preserving connections.
   *  Chain-order-aware: reconnects neighbors based on _chainOrder. */
  private async _loadEchoSpringScrubberWorklet(): Promise<void> {
    if (this._echoSpringScrubberIsWorklet) return;
    const versionBefore = this._routingVersion;
    try {
      const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
      if (!DubBus._scrubberModuleLoaded.has(this.context)) {
        let p = DubBus._scrubberModulePromises.get(this.context);
        if (!p) {
          p = this.context.audioWorklet.addModule(`${base}worklets/nan-scrubber.worklet.js`);
          DubBus._scrubberModulePromises.set(this.context, p);
        }
        await p;
        DubBus._scrubberModuleLoaded.add(this.context);
      }
      // If routing changed during the async load, abandon — a rebuild already happened
      if (this._routingVersion !== versionBefore) return;

      const worklet = new AudioWorkletNode(this.context, 'nan-scrubber', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        processorOptions: { mode: 'forward' },
      });
      const old = this._echoSpringScrubber;
      this._echoSpringScrubber = worklet;
      this._echoSpringScrubberIsWorklet = true;
      this._respliceScrubber(old, worklet);
    } catch (err) {
      console.warn('[DubBus] echo→spring NaN-scrubber worklet load failed — using passthrough:', err);
    }
  }


  /**
   * Hot-swap the echo engine without dropping audio: an equal-power
   * crossfade. The old engine leaves the bus input and the feedback tap but
   * keeps ringing into the same downstream node while its output fades out;
   * the new engine is wired in place and its input fades in. The return
   * stays open throughout, then the old engine is disposed once silent.
   */
  private _swapEchoEngine(settings: DubBusSettings, deferredPreset?: Exclude<DubBusSettings['characterPreset'], 'custom'>): void {
    const newType = settings.echoEngine;
    if (newType === this._currentEchoEngine) return;
    console.log(`[DubBus] Swapping echo engine: ${this._currentEchoEngine} → ${newType} (deferredPreset=${deferredPreset ?? 'none'})`);
    this._snap(`pre-swap ${this._currentEchoEngine}→${newType}`);
    this._muteHoldActive = true;
    this._pendingPostHoldSettings = null;
    const ctx = this.context;
    const RAMP_SEC = 0.02;
    /* Crossfade length. The return used to be muted for 400 ms here, an
       audible hole in the wet mix on every tape-type or persona switch
       while playing (owner 2026-12-05, dubThrowTailSurvives.test.ts). */
    const XFADE_SEC = 0.10;
    /* Warmup hold: the external feedback tap and both compressors stay off
       while the new WASM engine boots, so its DC/LF startup transient can't
       self-amplify through feedback or lock the sidechain compressor. */
    const WARMUP_SEC = 0.40;
    const priorFeedbackGain = this.feedback.gain.value;
    const targetThreshold = sidechainThresholdDb(settings.sidechainAmount);
    const fadeOut = new Float32Array(32);
    const fadeIn = new Float32Array(32);
    for (let i = 0; i < 32; i++) {
      const x = (i / 31) * Math.PI / 2;
      fadeOut[i] = Math.cos(x);
      fadeIn[i] = Math.sin(x);
    }
    try {
      const now = ctx.currentTime;
      const old = this.echo;
      const oldOutNative = getNativeAudioNode(old.output as unknown);

      // Unhook the old engine from the bus input and the feedback tap, then
      // let its tail run on into the post-echo stage through a fade gain.
      this._disconnectCoreRouting();
      try { old.output.disconnect(); } catch { /* ok */ }
      const tail = ctx.createGain();
      tail.gain.setValueCurveAtTime(fadeOut, now, XFADE_SEC);
      if (oldOutNative) {
        try { oldOutNative.connect(tail); } catch { /* ok */ }
        try { tail.connect(this.postEchoSatBypass); } catch { /* ok */ }
      }
      setTimeout(() => {
        try { tail.disconnect(); } catch { /* ok */ }
        try { oldOutNative?.disconnect(); } catch { /* ok */ }
        try { old.dispose(); } catch { /* ok */ }
      }, XFADE_SEC * 1000 + 50);

      this.echo = createDubEchoEngine(newType, settings);
      this._currentEchoEngine = newType;
      this.echo.input.gain.setValueCurveAtTime(Array.from(fadeIn), now, XFADE_SEC);
      this._applyCoreRouting(this._chainOrder);

      // Compressors are bypassed (ratio=1) through the warmup, so the
      // preset's spring burst can't lock them up.
      if (deferredPreset) {
        this._applyCharacterPreset(deferredPreset);
        this._lastAppliedPreset = deferredPreset;
      }

      this.feedback.gain.cancelScheduledValues(now);
      this.feedback.gain.setValueAtTime(this.feedback.gain.value, now);
      this.feedback.gain.linearRampToValueAtTime(0, now + RAMP_SEC);
      this.feedback.gain.setValueAtTime(0, now + WARMUP_SEC);
      this.feedback.gain.linearRampToValueAtTime(priorFeedbackGain, now + WARMUP_SEC + RAMP_SEC);

      // A preset's spring param writes can excite the waveguide: hide the
      // spring's wet output during the warmup. Its input stays open, because
      // in echoSpring order the echo reaches the return through the spring's
      // dry path, and a muted input there was the whole wet mix going silent.
      if (deferredPreset) {
        this._holdSpringOutput();
      }

      // Restore compressor ratios after the warmup — the burst has
      // settled by now and the compressors start from a clean state.
      this.sidechain.ratio.cancelScheduledValues(now);
      this.sidechain.ratio.setValueAtTime(1, now);
      this.sidechain.ratio.setTargetAtTime(SIDECHAIN_RATIO, now + WARMUP_SEC, 0.02);
      this.glue.ratio.cancelScheduledValues(now);
      this.glue.ratio.setValueAtTime(1, now);
      // Respect glueBypass — Scientist mode must stay at 1:1 even after warmup.
      this.glue.ratio.setTargetAtTime(this.settings.glueBypass ? 1 : GLUE_RATIO, now + WARMUP_SEC, 0.02);
      if (!this.settings.glueBypass) {
        this.glue.threshold.setTargetAtTime(GLUE_THRESHOLD_DB, now + WARMUP_SEC, 0.02);
      }
      // Also restore the sidechain threshold (it was set during
      // setSettings but the swap's immediate write may have overridden it).
      this.sidechain.threshold.setTargetAtTime(targetThreshold, now + WARMUP_SEC, 0.05);

      console.log(`[DubBus] swap warmup armed: feedback→${priorFeedbackGain.toFixed(3)} return_→${(this.enabled ? settings.returnGain : 0).toFixed(3)} threshold→${targetThreshold.toFixed(1)}dB after ${(WARMUP_SEC*1000).toFixed(0)}ms hold`);
      // Snap again after warmup completes so we can see whether the bus
      // actually recovered (or something else pinned gains to 0).
      setTimeout(() => {
        this._snap(`post-swap-warmup ${this._currentEchoEngine}`);
        this._muteHoldActive = false;
        // The return's restore ramp was scheduled when the swap began, with
        // the bus state of THAT moment: a swap at boot (bus still off) ramped
        // it to 0, the enable came during the hold, and the replayed settings
        // did not touch an unchanged returnGain - the bus was on, fed, and
        // silent (returnGainNode 0, store 0.9; 2026-09-30, "i still hear
        // almost none of the dub moves"). Land it where the bus is now,
        // unless a move owns it.
        if (!this._ownedSettingKeys.has('returnGain')) {
          const t = this.context.currentTime;
          this.return_.gain.cancelScheduledValues(t);
          this.return_.gain.setValueAtTime(this.return_.gain.value, t);
          this.return_.gain.linearRampToValueAtTime(this._returnGainTarget(), t + RAMP_SEC);
        }
        // Replay any settings that were suppressed during the hold
        if (this._pendingPostHoldSettings) {
          const pending = this._pendingPostHoldSettings;
          this._pendingPostHoldSettings = null;
          this.setSettings(pending);
        }
      }, (WARMUP_SEC + RAMP_SEC) * 1000 + 20);
    } catch (err) {
      console.error('[DubBus] Echo engine swap failed:', err);
      this._muteHoldActive = false;
      this._pendingPostHoldSettings = null;
      /* Recovery: try to restore gains so the bus isn't permanently
         silenced by a swap failure. */
      try {
        const t = ctx.currentTime;
        this.input.gain.setValueAtTime(this._inputGainTarget(), t);
        this.feedback.gain.setValueAtTime(priorFeedbackGain, t);
        this.return_.gain.setValueAtTime(this.enabled ? settings.returnGain : 0, t);
        this.sidechain.threshold.setValueAtTime(targetThreshold, t);
        this.sidechain.ratio.setValueAtTime(SIDECHAIN_RATIO, t);
        this.glue.ratio.setValueAtTime(this.settings.glueBypass ? 1 : GLUE_RATIO, t);
      } catch { /* ok */ }
    }
  }

  /**
   * Swap the optional plate-stage insert. `stage` = 'off' tears down the
   * current plate (if any); 'madprofessor' or 'dattorro' builds a new
   * plate and wires it in parallel from stereoMerge back to the return.
   * Wet level comes from `settings.plateStageMix` (0-1).
   *
   * The plate is ADDITIVE: bus.spring + bus.echo still run their normal
   * chain. The plate adds a colored tail on top. Bypass it by setting
   * plateStageMix=0 OR plateStage='off'. The 'off' path also disposes
   * the WASM worklet so a disabled plate costs nothing.
   */
  setPlateStage(stage: DubBusSettings['plateStage']): void {
    console.log(`[DubBusCtrl] setPlateStage(${stage})`);
    // Compared with what is INSTALLED, not with settings.plateStage: setSettings merges the new
    // value into this.settings before it calls here, so that comparison was always true once a
    // plate existed and every change of the stage was dropped.
    const installed = this.plateStage === null ? 'off' : this.plateStage instanceof DattorroPlateEffect ? 'dattorro' : 'madprofessor';
    if (stage === installed) return;
    this.settings = { ...this.settings, plateStage: stage };
    const currentPlate = this.plateStage;
    const currentSend = this.plateSend;
    const now = this.context.currentTime;
    const fadeSec = DubBus.PLATE_SWAP_SEC;
    const targetMix = this._plateMixTarget();

    if (stage === 'off') {
      if (currentPlate && currentSend) {
        try {
          currentSend.gain.cancelScheduledValues(now);
          currentSend.gain.setValueAtTime(currentSend.gain.value, now);
          currentSend.gain.linearRampToValueAtTime(0, now + fadeSec);
        } catch { /* ok */ }
        this.plateStage = null;
        this.plateSend = null;
        this._schedulePlateStageTeardown(currentPlate, currentSend, fadeSec);
      } else {
        this._teardownPlateStage();
      }
      return;
    }

    const nextPlateNodes = this._createPlateStageNodes(stage, 0);
    if (!nextPlateNodes) return;
    const { plate, send } = nextPlateNodes;

    this.plateStage = plate;
    this.plateSend = send;

    try {
      send.gain.cancelScheduledValues(now);
      send.gain.setValueAtTime(0, now);
      send.gain.linearRampToValueAtTime(targetMix, now + fadeSec);
    } catch { /* ok */ }

    if (currentPlate && currentSend) {
      try {
        currentSend.gain.cancelScheduledValues(now);
        currentSend.gain.setValueAtTime(currentSend.gain.value, now);
        currentSend.gain.linearRampToValueAtTime(0, now + fadeSec);
      } catch { /* ok */ }
      this._schedulePlateStageTeardown(currentPlate, currentSend, fadeSec);
    }
  }

  /** Set the plate-stage wet amount (0..1). No-op when plateStage='off'. */
  setPlateStageMix(mix: number): void {
    const clamped = Math.max(0, Math.min(1, mix));
    console.log(`[DubBusCtrl] setPlateStageMix(${clamped.toFixed(3)})`);
    this.settings = { ...this.settings, plateStageMix: clamped };
    if (this.plateSend) this._setColourStageGain(this.plateSend.gain, this._plateMixTarget(clamped), 0.001);
  }

  /** Build + wire the plate stage. stereoMerge → plateSend → plate → return_. */
  private _installPlateStage(stage: 'madprofessor' | 'dattorro', mix: number): void {
    const nodes = this._createPlateStageNodes(stage, mix);
    if (!nodes) return;
    this.plateStage = nodes.plate;
    this.plateSend = nodes.send;
  }

  private _createPlateStageNodes(stage: 'madprofessor' | 'dattorro', mix: number): {
    plate: MadProfessorPlateEffect | DattorroPlateEffect;
    send: GainNode;
  } | null {
    try {
      const plate: MadProfessorPlateEffect | DattorroPlateEffect =
        stage === 'madprofessor'
          ? new MadProfessorPlateEffect({ wet: 1 })
          : new DattorroPlateEffect({ wet: 1 });
      const send = this.context.createGain();
      send.gain.value = Math.max(0, Math.min(1, mix));
      Tone.connect(this.stereoMerge, send);
      const plateInput = (plate as unknown as { input: { input: AudioNode } }).input.input;
      send.connect(plateInput);
      Tone.connect(plate, this.return_);
      console.log(`[DubBus] plateStage installed: ${stage} mix=${mix.toFixed(2)}`);
      return { plate, send };
    } catch (err) {
      console.warn(`[DubBus] plateStage install failed (${stage}):`, err);
      return null;
    }
  }

  /** Tear down the plate-stage insert if present. Idempotent. */
  private _teardownPlateStage(): void {
    if (this.plateSend) {
      try { this.plateSend.disconnect(); } catch { /* ok */ }
      this.plateSend = null;
    }
    if (this.plateStage) {
      try { this.plateStage.disconnect(); } catch { /* ok */ }
      try { this.plateStage.dispose(); } catch { /* ok */ }
      this.plateStage = null;
    }
  }

  private _schedulePlateStageTeardown(
    plate: MadProfessorPlateEffect | DattorroPlateEffect,
    send: GainNode,
    afterSec: number,
  ): void {
    window.setTimeout(() => {
      try { send.disconnect(); } catch { /* ok */ }
      try { plate.disconnect(); } catch { /* ok */ }
      try { plate.dispose(); } catch { /* ok */ }
    }, Math.max(0, afterSec * 1000 + 20));
  }

  // ─── Return EQ public API ───────────────────────────────────────────────

  /** Set the primary return EQ band (band 2 peaking). Used by eqSweep move. */
  setReturnEQ(freq: number, gain: number, q: number): void {
    this.returnEQ.setB2Freq(freq);
    this.returnEQ.setB2Gain(gain);
    this.returnEQ.setB2Q(q);
    this.settings = {
      ...this.settings,
      returnEqEnabled: gain !== 0,
      returnEqFreq: freq,
      returnEqGain: gain,
      returnEqQ: q,
    };
  }

  /** Get the current return EQ band 2 frequency (for sweep animation). */
  getReturnEQFreq(): number { return this.settings.returnEqFreq; }
  /** Get current return EQ band 2 gain. */
  getReturnEQGain(): number { return this.settings.returnEqGain; }
  /** Get current return EQ band 2 Q. */
  getReturnEQQ(): number { return this.settings.returnEqQ; }
  /** Get the Fil4EqEffect instance for the return EQ — used by DubDeckStrip to render the EQ curve panel. */
  getReturnEQ(): import('@engine/effects/Fil4EqEffect').Fil4EqEffect { return this.returnEQ; }

  // EQ sweep state — managed by DubBus so panic/dispose can clean up.
  private _eqSweepTimer: ReturnType<typeof setInterval> | null = null;
  private _eqSweepPrior: { enabled: boolean; freq: number; gain: number; q: number } | null = null;

  /** Start an EQ sweep from startHz to endHz over sweepSec. Returns disposer.
   *  Uses audioContext.currentTime as clock. Snapshots prior EQ state. */
  startEQSweep(startHz: number, endHz: number, gain: number, q: number, sweepSec: number): () => void {
    // Snapshot prior state — INCLUDING whether the band was on. The owner's
    // resting state is `enabled: false, gain: 3`: a disabled band with a
    // stored gain. Restoring through `setReturnEQ` alone derives enabled from
    // `gain !== 0`, so every sweep left the return EQ switched on at +3 dB
    // afterwards (2026-09-23, read from the bus's live settings).
    this._eqSweepPrior = {
      enabled: this.settings.returnEqEnabled,
      freq: this.settings.returnEqFreq,
      gain: this.settings.returnEqGain,
      q: this.settings.returnEqQ,
    };
    const startTime = this.context.currentTime;
    this.setReturnEQ(startHz, gain, q);

    this._eqSweepTimer = setInterval(() => {
      const elapsed = this.context.currentTime - startTime;
      const t = Math.min(elapsed / sweepSec, 1);
      // Exponential interpolation for perceptually linear frequency sweep
      const freq = startHz * Math.pow(endHz / startHz, t);
      this.returnEQ.setB2Freq(freq);
      this.settings = { ...this.settings, returnEqFreq: freq };
      // Arrived: stop stepping and PARK the peak at the end frequency. It used
      // to call stopEQSweep() here, which restored the prior EQ two seconds
      // in — while the deck's TOGGLE was still lit. "Sweep does something
      // briefly and stops but its a toggle" (2026-09-22), then "sweep does
      // nothing" (2026-09-23). Only the releaser restores the EQ now.
      if (t >= 1 && this._eqSweepTimer) {
        clearInterval(this._eqSweepTimer);
        this._eqSweepTimer = null;
      }
    }, 16);

    return () => this.stopEQSweep();
  }

  /** Stop the EQ sweep and restore prior state. */
  stopEQSweep(): void {
    if (this._eqSweepTimer) {
      clearInterval(this._eqSweepTimer);
      this._eqSweepTimer = null;
    }
    if (this._eqSweepPrior) {
      const prior = this._eqSweepPrior;
      this._eqSweepPrior = null;
      this.setReturnEQ(prior.freq, prior.gain, prior.q);
      // `setReturnEQ` turned the band on because the gain is non-zero; put
      // the enable back the way it was found.
      if (!prior.enabled) {
        this.returnEQ.setB2Gain(0);
        this.settings = { ...this.settings, returnEqEnabled: false, returnEqGain: prior.gain };
      }
    }
  }

  /**
   * Open the comb/phaser sweep with dramatic rate + depth boost so it's
   * audible as a distinct sweeping effect rather than background texture.
   *
   * On fire:  ramps wet to `targetAmount`, boosts LFO rate to `rateHz`
   *           (default 0.8 Hz — one full sweep per bar at most tempos) and
   *           depth to `depthMs` (default 8 ms — deep enough to clearly hear).
   * On release: restores all three params to their pre-fire values.
   */
  startCombSweep(
    targetAmount = 0.75,
    rampSec = 0.08,
    rateHz = 0.8,
    depthMs = 8,
  ): () => void {
    const priorAmt   = this.settings.sweepAmount;
    const priorRate  = this.settings.sweepRateHz;
    const priorDepth = this.settings.sweepDepthMs;
    // Which engine is in the path matters more than the amount: the same move
    // drives a comb or a phaser depending on `sweepMode`, and reported as
    // "Liquid is dead" it was a phaser at its resting 0.15 Hz.
    console.log(`[DubBus] combSweep ▶ mode=${this.settings.sweepMode} amount=${targetAmount}`
      + ` rate=${rateHz}Hz depth=${depthMs}ms (was amount=${priorAmt} rate=${priorRate}Hz)`);
    const now = this.context.currentTime;
    const tc = rampSec / 3;

    this._setSweepAmount(targetAmount, tc);
    this.sweepLink.set(targetAmount > 0);

    this.sweepLfo.frequency.cancelScheduledValues(now);
    this.sweepLfo.frequency.setTargetAtTime(Math.max(0.05, rateHz), now, tc);

    this.sweepLfoGain.gain.cancelScheduledValues(now);
    this.sweepLfoGain.gain.setTargetAtTime(Math.max(0, depthMs) / 1000, now, tc);

    // Drive whichever engine is actually in the path.
    //
    // `sweepMode` picks one: comb (`sweepDelay`, modulated by `sweepLfo`) or
    // phaser (`CalfPhaserEffect`, which runs on its OWN rate and cannot hear
    // that LFO at all). Everything above moves the comb. In phaser mode the
    // move therefore opened the gate onto a phaser still turning at its
    // resting `phaserRate` — 0.15 Hz is one sweep every 6.7 seconds, so the
    // effect was on and essentially motionless. Reported 2026-09-22 as Liquid
    // being dead, measured with sweepMode "phaser".
    //
    // The prior rate is restored on release, so the BUS tab's own phaser rate
    // survives the gesture.
    const wasPhaser = this.settings.sweepMode === 'phaser';
    const priorPhaserRate = this.settings.phaserRate;
    if (wasPhaser) this.phaser.setRate(Math.max(0.05, rateHz));

    // The BUS tab's sweep controls follow the move for as long as it holds.
    // Held rather than announced once: a comb sweep runs for bars, and a
    // single announcement would let the faders drop back to the user's
    // resting values part-way through the gesture.
    this.announceHeld('dub.sweepAmount', Math.min(1, Math.max(0, targetAmount)));
    this.announceHeld('dub.sweepRateHz', normalizeSweepRate(Math.max(0.05, rateHz)));

    // Own `sweepAmount` for as long as this holds.
    //
    // `announceHeld` only mirrors the value to the BUS tab's controls; it does
    // not stop anything writing it. `_applySettings` drops keys listed in
    // `_ownedSettingKeys` and applies everything else, and the store→bus mirror
    // pushes `dubBus` continuously — so with the store's `sweepAmount` at 0,
    // ANY settings write while the sweep was held reset `sweepOutput.gain` to
    // zero and muted the effect mid-gesture. Measured 2026-10-01: gain 0.7071
    // with the move held and the sweep carrying 0.096 RMS, then 0 the instant a
    // settings write landed, with the phaser branch still passing 0.126. That
    // is the "Liquid is dead" report: the branch works and the output is muted.
    //
    // `phaserRate` is claimed too — `setRate` writes the same way, for the same
    // reason, in phaser mode.
    const releaseClaim = this.claimSettingKeys(wasPhaser ? ['sweepAmount', 'phaserRate'] : ['sweepAmount']);

    return () => {
      const t = this.context.currentTime;
      releaseClaim();
      this._setSweepAmount(priorAmt, 0.05);
      this.sweepLink.set(priorAmt > 0);
      this.sweepLfo.frequency.cancelScheduledValues(t);
      this.sweepLfo.frequency.setTargetAtTime(priorRate, t, 0.08);
      this.sweepLfoGain.gain.cancelScheduledValues(t);
      this.sweepLfoGain.gain.setTargetAtTime(priorDepth / 1000, t, 0.08);
      if (wasPhaser) this.phaser.setRate(priorPhaserRate);
      this.releaseHeldAnnouncement('dub.sweepAmount', priorAmt);
      this.releaseHeldAnnouncement('dub.sweepRateHz', normalizeSweepRate(priorRate));
    };
  }

  /** Read the current springs dry/wet — diagnostic for gig-sims/tests.
   *  AelapseEffect doesn't expose a param reader, so we mirror it in

   *  `_springWetCache`. */
  getSpringWet(): number { return this._springWetCache; }

  /**
   * Expose the sidechain compressor's input node so the per-channel
   * isolation router can feed a specific channel's audio into the
   * detector when `sidechainSource === 'channel'`. The returned node IS
   * the DynamicsCompressorNode — downstream callers treat it as a plain
   * AudioNode input. G13.
   *
   * NB: the current architecture uses a single-input compressor, so
   * connecting a channel tap here adds that channel's audio to the bus
   * output as well as driving detection. For most performance contexts
   * that's acceptable (the channel's own dubSend is usually already
   * non-zero); a pure detection-only sidechain would need a dedicated
   * analyser path in a future revision.
   */
  getSidechainInput(): AudioNode { return this.sidechain; }

  /** Keys the sidechain detector from `sidechainSource` / `sidechainChannelIndex` (D1). */
  private readonly _sidechainRouter = new SidechainSourceRouter(() => this.sidechain);

  private echo: DubEchoEngine;
  private _currentEchoEngine: DubBusSettings['echoEngine'] = DEFAULT_DUB_BUS.echoEngine;
  private sidechain: DynamicsCompressorNode;  // fast (pumping)
  private glue: DynamicsCompressorNode;       // slow (dubplate glue)
  /** Cancel each compressor's automatic make-up gain (see compressorMakeup.ts). */
  private sidechainTrim!: GainNode;
  private glueTrim!: GainNode;
  private lpf: BiquadFilterNode;      // sweep-able LPF on return
  private return_: GainNode;
  /** The wet chain on its way into `return_`: unity, lifted while a return processor is held (WET_GESTURE_LIFT). */
  private wetLift!: GainNode;
  private feedback: GainNode;         // echo → feedback → input (siren)
  private noise: AudioBufferSourceNode;  // pink noise loop
  private noiseGain: GainNode;           // -55 dBFS level
  private enabled = DEFAULT_DUB_BUS.enabled;
  private settings: DubBusSettings = { ...DEFAULT_DUB_BUS };

  // ─── Master-insert TONE EQ ─────────────────────────────────────────────
  // The TONE sliders in the Dub Deck (BASS shelf, MID scoop, WIDTH) shape
  // the ENTIRE master output when the bus is enabled — not just the wet
  // return. This is how real dub engineers work: the whole mix takes on
  // the dub voicing. Without this path, a +12 dB BASS boost on the bus
  // would only lift the wet portion (~35 % of the audible signal) and
  // feel subtle. Here we insert between `masterEffectsInput` and `blepInput`
  // so the dry + wet sum gets shaped.
  private masterHpf!: BiquadFilterNode;       // full-mix HPF — swept by hpfRise so Rise is audible on dry mix
  /**
   * The BASS control: a Linkwitz-Riley crossover at the corner, the low band
   * lifted and SATURATED, the high band untouched, summed at `lowSum`. See
   * lowBandCrossover.ts for why this is not a shelf.
   */
  private xoLowA!: BiquadFilterNode;
  private xoLowB!: BiquadFilterNode;
  private xoHighA!: BiquadFilterNode;
  private xoHighB!: BiquadFilterNode;
  private lowDrive!: GainNode;
  private lowSat!: WaveShaperNode;
  private lowOut!: GainNode;
  private lowSum!: GainNode;
  /**
   * The dry-path bass PUNCH, its own stage.
   *
   * It used to be summed into `masterBassShelf` and the sum clamped to +9 dB.
   * With the shipped defaults that is 9 + 6 = 15 clamped to 9, so the master
   * shelf arrived already pinned and the BASS slider did nothing above +3 —
   * nine dB of a twenty-four dB control, dead. Reported 2026-09-22: "i expect
   * more bass when i pull the bass slider but i dont get more bass".
   *
   * Two controls summing into one clamped node means each one's effect
   * depends on where the other sits, and both can be silenced. They are now
   * separate stages in series, so moving either always changes the sound.
   * Headroom is handled where it belongs — `masterToneTrim` pays for the
   * total proportionally, and `masterSafetyClip` sits downstream of both.
   */
  private masterBassPunch!: BiquadFilterNode;
  /**
   * Low-mid dip that rides with the BASS control — see `lowMidDipDbFor`.
   * Sits after the band sum and before the clipper, so it tames both the
   * shelf's transition band and the band's harmonics. The return joins at
   * the clipper, so it is not dipped; it has its own EQ.
   */
  private masterLowMidDip!: BiquadFilterNode;
  /**
   * Meters the master BEFORE the insert, so the trim never measures its own
   * boost. Registered with the insert points; null until then.
   */
  private _preInsertProbe: AnalyserNode | null = null;
  private _preInsertLevel: ProgrammeLevel | null = null;
  /**
   * Re-derives the trim while the insert is active. The trim used to be
   * written only on a settings write, so a slider set during a quiet passage
   * kept its trim into the loud one and the clipper took the difference —
   * "it clips/distorts" (2026-09-22, BASS +12 with AutoDub).
   */
  private _trimWatch: ReturnType<typeof setInterval> | null = null;
  /**
   * Meters the clipper's INPUT — dry after the low-mid dip plus the trimmed
   * return — over a whole watch interval, so `rideTrimDb` corrects the
   * predictive trim from what actually arrives there. See trimRide.ts.
   */
  private _clipInProbe!: AnalyserNode;
  /**
   * The same sum WITHOUT the boost: the dry path before the shelf plus the
   * trimmed return. The ride answers only for what the boost adds — see
   * `rideTrim`. Without this reference a programme whose own hits plus the
   * echo crossed the target pinned the ride at its maximum with the shelf
   * flat, and the BASS control did nothing (2026-09-22).
   */
  private _clipRefProbe!: AnalyserNode;
  private _trimRide: RiderState = RIDER_REST;
  /**
   * Where the dub RETURN joins the master. The return used to ride into the
   * insert with the dry mix and get the same low-end lift, so every echo
   * tail came back bass-boosted and saturated — "everything gets muddled"
   * with AutoDub and the BASS control up (2026-09-22). While the insert is
   * spliced the return joins it at the clipper, past the shelf, the punch
   * and the weight band; otherwise it goes to the master as before.
   */
  private returnSum!: GainNode;
  /**
   * The return's copy of `masterToneTrim`. The return joins past the trim, so
   * it was never paid for: on a loud AutoDub passage it read 0.152 RMS
   * against 0.073 for the programme, and the clipper took the sum —
   * "clips/dists" (2026-09-22). Same value, written from the same place.
   */
  private returnTrim!: GainNode;
  private _returnJoinedAtInsert = false;
  private masterMidScoop!: BiquadFilterNode;
  /**
   * Input trim for the master insert, ahead of every boosting stage.
   *
   * The insert's tone controls only ever ADD level — the character presets
   * ask for up to +9 dB of low shelf (Perry: bassShelfGainDb 2 + a
   * masterBassPunchDb of 8) — and nothing compensated for it. The master
   * safety limiter is a ratio-4 compressor at -1 dB, so a +9 dB over leaves
   * it at +1.25 dB: above full scale, clipped at the destination. Reported
   * 2026-09-18 as "the dub bus clipping and disting most of the time".
   *
   * Trimming here rather than at the tail means the shelf, the clipper and
   * the biquads downstream never see the boosted level in the first place.
   * The insert can now colour the mix but never raise its peak: punch is
   * relative, and the master fader stays the thing that sets level.
   */
  private masterToneTrim!: GainNode;
  private masterLpf!: BiquadFilterNode;
  // Safety soft-clip between bass shelf and the rest of the master insert
  // chain. Prevents extreme low-shelf boosts (±18 dB at 200 Hz) from
  // producing overflow peaks that would break downstream worklets
  // (ToneArm / VinylNoise). Transparent at normal levels; tanh-saturates
  // gracefully above ±1.0.
  private masterSafetyClip!: WaveShaperNode;
  /** Passive level taps along the master insert — see where they are wired. */
  private _probeTaps: Array<{ name: string; analyser: AnalyserNode }> = [];
  /** Sub Bass Bed's output tap — see `_wireProbeTaps`. */
  private _subBedTap: AnalyserNode | null = null;
  // Chorus-on-master (dub finisher) — crossfaded in via masterChorusWet.
  private masterChorusDelayL!: DelayNode;
  private masterChorusDelayR!: DelayNode;
  private masterChorusLfoL!: OscillatorNode;
  private masterChorusLfoR!: OscillatorNode;
  private masterChorusLfoGainL!: GainNode;
  /** Chorus / comb-sweep / tape-stack LFOs, linked to their delays only while in use. */
  private chorusLinks: LfoLink[] = [];
  private sweepLink!: LfoLink;
  private stackLinks: LfoLink[] = [];
  private masterChorusLfoGainR!: GainNode;
  private masterChorusWet!: GainNode;
  private masterChorusDry!: GainNode;
  // Club Simulator — convolution with a generated room IR.
  private masterConvolver: Convolution | null = null;
  private _masterConvolverWired = false;
  private _masterConvolverOff: ReturnType<typeof setTimeout> | undefined;
  private masterConvolverWet!: GainNode;
  private masterConvolverDry!: GainNode;
  // JA Press vinyl — DSP is applied POST-MASTER so vinyl noise processes the
  // complete mix (dry signal + reverb return). vinylOutputNode is the final
  // output that DrumPadEngine connects to context.destination / DJ master.
  private vinylLevel = 0;  // 0..1 (0..10 scaled) — level currently APPLIED
  // Level the user asked for (0..10). Kept separate from the applied level so
  // disabling the bus can silence the post-master vinyl chain without losing
  // the user's setting, and re-enabling restores it.
  private _desiredVinylLevel = 0;
  /**
   * Is the record turning? Follows the song transport and the DJ decks (see
   * `_followRecordSpinning`); the vinyl chain resolves to 0 while it is not.
   * Starts stopped: a bus switched on with nothing playing is a record on the
   * platter, not a record playing.
   */
  private _vinylSpinning = false;
  private _vinylStopTimer: ReturnType<typeof setTimeout> | null = null;
  private _unsubRecordSpinning: (() => void) | null = null;
  // vinylOutputNode: sits after this.master. DrumPadEngine connects it to
  // the actual output destination so vinyl sees dry + wet together.
  private vinylOutputNode!: GainNode;
  // Direct output tap (legacy field, kept for wireMasterInsert logic).
  private vinylDirect!: GainNode;
  // Real vinyl DSP — ToneArm (wow/flutter) in the dry insert chain;
  // VinylNoiseEffect in the post-master chain (this.master → vinylEffect
  // → vinylOutputNode). Both load worklets lazily (pass-through until ready).
  private toneArmEffect: ToneArmEffect | null = null;
  private vinylEffect: VinylNoiseEffect | null = null;
  // Stereo width on master — M/S matrix identical in topology to the
  // bus-level one but operating on the final mix.
  private masterSplit!: ChannelSplitterNode;
  private masterMid!: GainNode;
  private masterSide!: GainNode;
  private masterInvertR!: GainNode;
  private masterMerge!: ChannelMergerNode;
  // Wiring tracking so enable/disable can splice in + out cleanly.
  private masterInsertHead!: AudioNode;   // where the incoming source should connect
  private masterInsertTail!: AudioNode;   // what connects onward to the master destination
  /**
   * G15: envelope gain between the insert's output and the destination.
   * Sits at `masterInsertTail → masterInsertEnvelope → dest`. Ramped to 0
   * before rewiring and back to 1 after, so the abrupt chain swap happens
   * during silence instead of mid-buffer (audible as a click/thump in the
   * old flow). Ramp is ~10 ms; total mute window including settle is
   * MASTER_INSERT_MUTE_MS. Stays at 1 during steady-state.
   */
  private masterInsertEnvelope!: GainNode;
  /** Pending rewire timer (so concurrent enable-disable-enable cancels cleanly). */
  private masterInsertPending: ReturnType<typeof setTimeout> | null = null;
  /**
   * The splice as the AUDIO GRAPH holds it, which is not the same thing as
   * `masterInsertActive`.
   *
   * `unwireMasterInsert` clears the flag and the source/dest fields
   * immediately and defers the graph work by 15 ms, so for that window the
   * flag says "not spliced" while `source -> dest` is still cut and the insert
   * still sits in the middle. Anything that ran in that window and consulted
   * the flag — a second unwire, a disable, a dispose — took the early return
   * and never restored the direct connection. The insert was then the ONLY
   * route to the destination, so the mix survived exactly as long as the bus
   * kept passing audio.
   *
   * Measured live 2026-09-21 on jennipha.ahx: with the dub bus ON the master
   * carried only what the bus itself produced ("the dub effects but not the
   * song"), and turning the bus OFF gave total silence, `rmsAvg 0`, which
   * stop/play could not repair.
   *
   * This field is written when the graph is actually spliced and cleared only
   * once `source.connect(dest)` has actually been restored.
   */
  private masterInsertSplice: { source: AudioNode; dest: AudioNode } | null = null;
  private masterInsertSource: AudioNode | null = null;
  private masterInsertDest: AudioNode | null = null;
  private masterInsertActive = false;
  /**
   * WHERE the insert belongs in the master chain — `masterEffectsInput` and
   * `blepInput` from ToneEngine. Registered once, by the engine layer, and
   * held for the life of the bus.
   *
   * This is the ownership half of the 2026-09-22 "suddenly a lot more reverb"
   * report. The splice used to be created and destroyed by a `useEffect` in
   * `DubDeckStrip`, so the master insert lived exactly as long as that
   * COMPONENT. Opening dev tools narrowed the window past the 768 px
   * breakpoint, the tracker swapped to `MobileTrackerView`, `DubDeckStrip`
   * unmounted, and the teardown pulled the bass shelf, mid scoop and stereo
   * width out of the master path mid-performance — while the bus stayed
   * enabled with `return_` at 0.750, so the wet path got louder relative to
   * the dry. A re-layout changed what the audio graph does.
   *
   * The invariant the audio layer has to hold: the master insert is spliced
   * if and only if the bus is ENABLED. Nothing about React — mount, unmount,
   * remount, breakpoint, hot reload — may appear in that condition. Holding
   * the endpoints here lets `_syncMasterInsertToEnabled` re-derive the graph
   * from engine state alone.
   */
  private masterInsertPoints: { source: AudioNode; dest: AudioNode } | null = null;

  // DJ deck taps — each is a GainNode with gain=0 at rest. When attached to a
  // DJ mixer, the mixer's deck input connects INTO these, which feed the bus.
  // Dub-action pads raise these gains to spill deck audio into the bus.
  private deckTaps: Map<DeckId, GainNode> = new Map();
  // Deck-only HPF, hardcoded at 180 Hz. Every deck tap routes through this
  // before reaching the bus input, so DJ use ALWAYS "dodges kicks" — deck
  // bass never enters the echo tail, keeping the kick punchy and the dub
  // texture clean. The bus-wide hpf (above) stays at the user's setting
  // (default 40 Hz = effectively off) so drumpad pads + tracker channels,
  // which feed the bus input directly, pass their bass through.
  private deckHpf!: BiquadFilterNode;
  // Tracker channel taps — per-channel native GainNode instances registered by
  // ChannelRoutedEffects when a channel's dubSend > 0. Used by openChannelTap
  // so echoThrow can momentarily bump a channel's send to full. Native
  // GainNodes (not Tone.Gain) because the worklet output is a raw AudioNode;
  // wrapping in Tone.Gain would add an unnecessary node without buying
  // anything (all the methods we use are native AudioParam APIs).
  private channelTaps: Map<number, GainNode> = new Map();
  // The fader value behind each channel tap. Transient moves (throws, solos)
  // restore to THIS, never to a sampled `tap.gain.value` — the node may be
  // mid-transient from another move, and restoring a sampled transient
  // ratchets the tap toward 1.0. See ChannelTapBaselines.
  private channelTapBaselines = new ChannelTapBaselines();
  /** True when the active engine exposes real per-channel outputs, so the
   *  whole-mix fallback must stay out of the way. Kept in sync with the
   *  format store's editorMode by `_watchIsolationCapability()`. */
  private _preferChannelIsolation = false;
  /**
   * Whole-mix engines (websid, GTUltra, PreTracker: no per-channel audio) run
   * the whole programme through strip 1's controls (owner 2026-12-18): this
   * stage is the dry insert at the head of the master insert, `_wholeMixFx`
   * the send chain the whole-mix taps feed. Both stand idle while channel
   * isolation is preferred, where each channel has its own insert.
   */
  private wholeMixShape!: ChannelShapeStage;
  private _wholeMixShapeWanted: { kind: ChannelShapeKind; value: number } = { kind: 'off', value: 0 };
  private _wholeMixFx: PerChannelDubFx | null = null;
  /** Strip 1's chain changed (whole-mix chain built, or isolation flipped): ChannelRoutedEffects re-seeds it. */
  onWholeMixRouteChanged: (() => void) | null = null;
  /** Whether the editor mode's engines expose per-channel outputs. */
  private _modeIsolation = false;
  /**
   * Whether the engine actually playing does, as NativeEngineRouting reports
   * it (null: no report, trust the mode). A mode's usual engine is not always
   * the one playing: Hippel plays in "classic" (libopenmpt, isolating) through
   * TFMXEngine, which has no per-channel outputs, so the fallback was silenced
   * while no channel tap could ever open - the dub bus got no input at all.
   */
  private _engineIsolation: boolean | null = null;
  /** Ref-counted: how many in-flight moves are currently driving the echo
   *  rate. While non-zero, BPM-sync must leave `echoRateMs` alone. */
  private _rateOverrideDepth = 0;
  /** Level probes. A runaway is diagnosed by where signal actually IS, not by
   *  which gains look wrong in source — reading node values alone sent three
   *  fixes at rings that were not running (2026-09-17). */
  private _inputProbe: AnalyserNode | null = null;
  private _returnProbe: AnalyserNode | null = null;
  private _unsubIsolation: (() => void) | null = null;

  // Deck-scoped per-channel taps — DJ view registers these via
  // registerDeckChannelTap(deckId, ch, sourceGain) so two decks with a
  // channel 3 don't collide. Each entry holds the source disposer (for
  // teardown) and the bus-side modulation gain (what openChannelTap
  // ramps to execute DUB moves).
  //
  // Wiring: sourceGain → busGain → deckHpf → input. busGain starts at
  // 0 so idle taps cost nothing audibly.
  private deckChannelTaps: Map<string, { busGain: GainNode; disposeSource: () => void }> = new Map();
  // Whole-mix taps for engines that only expose a single stereo output.
  // Unlike per-channel taps, these feed the entire player mix into the bus.
  private wholeMixTaps: Map<string, { busGain: GainNode; disposeSource: () => void; baseline: number }> = new Map();
  private wholeMixChannelDubSends: number[] = new Array(32).fill(0);
  private attachedMixer: DJMixerEngine | null = null;
  // Track mixer→tap connections so we can cleanly detach if the mixer changes.
  private mixerTapConnections: Array<{ nativeFrom: AudioNode; to: GainNode }> = [];
  // In-flight dub-action releasers, keyed so releasing the same action re-uses
  // (e.g. pressing the same throw pad while the prior one is decaying).
  private actionReleasers: Map<string, () => void> = new Map();
  // Timers scheduled by throwDeck that will fire their releaser after the
  // hold window expires. Held here so dispose() can clear them — otherwise
  // a timer that fires post-dispose tries to write to torn-down AudioParams.
  private throwTimers: Set<ReturnType<typeof setTimeout>> = new Set();
  // setInterval handles for continuous modulation moves (tapeWobble).
  // Kept separate because clearInterval / clearTimeout aren't cross-compatible.
  private wobbleHandles: Set<ReturnType<typeof setInterval>> = new Set();
  // Reverse-capture worklet — lazily allocated on first backwardReverb fire.
  // Sits as a silenced tap off `input` and maintains a 2 s ring buffer so
  // snapshots can be time-reversed and played back through the bus chain.
  private reverseCapture: AudioWorkletNode | null = null;
  private reverseCaptureSilencer: GainNode | null = null;
  private reverseCaptureInit: Promise<void> | null = null;
  // When true, setSettings suppresses writes to echoIntensity and
  // springWet on the live nodes. Set by `dubPanic` while draining the echo
  // / spring buffers; cleared by the restore timer after the drain window.
  // Required because the store's mirror effect writes the user-configured
  // values back on any dubBus change during the drain, which would override
  // panic's `setIntensity(0)` and leave a loud echo ghost when the user
  // re-enables the bus (audible at high intensity settings — ~-13 dB of
  // the pre-panic tail at default intensity=0.62 after 1 s).
  /** How long `dubPanic` holds the bus muted before restoring the echo/spring levels from settings. */
  static readonly DRAIN_MS = 2000;

  private _draining = false;
  private _miniDrainPending = false;
  /** Audio time until which a released siren's echo still rings; the idle drain waits for it. */
  private _sirenTailUntil = 0;
  // Last character preset whose DSP-side bits (spring params + tape-sat
  // curve) were applied. Lets setSettings skip redundant rebuilds when the
  // mirror effect fires setSettings with unchanged preset name.
  private _lastTapeMode: DubBusSettings['tapeSatMode'] | null = null;
  // Same gating pattern for plateStage — swap only on real transition.
  private _lastPlateStage: DubBusSettings['plateStage'] | null = null;
  private _lastAppliedPreset: DubBusSettings['characterPreset'] = 'custom';
  // Once-per-engine warning latches so we don't flood the console during a
  // live set if the bus is disabled or the mixer isn't attached. Reset when
  // the condition clears (attach succeeds / bus gets enabled).
  private _warnedBusDisabled = false;
  private _warnedNoMixer = false;
  private _disposed = false;
  private _enhancer: DubBusEnhancer | null = null;
  private _autoEQUnsub: (() => void) | null = null;
  /**
   * Mute-hold guard. While true, `_applySettings` skips writes to
   * `return_.gain` and `sidechain.threshold` so a re-entrant
   * `setSettings` call (PadGrid mirror effect, DJ deck sync, etc.)
   * can't insert a setTargetAtTime event that defeats the warmup hold.
   *
   * Set by both `_swapEchoEngine` (engine swap) and `_warmupMute`
   * (same-engine preset transitions). Cleared when the hold timer
   * fires. Any settings suppressed during the hold are replayed from
   * `_pendingPostHoldSettings` once the hold ends.
   */
  private _muteHoldActive = false;
  private _pendingPostHoldSettings: DubBusSettings | null = null;

  // SID mode — when active, dub synths use real SID chip emulation (GTUltra)
  private _sidSynths: import('./SIDDubSynths').SIDDubSynths | null = null;
  private _sidMode = false;
  /** Every other sound chip: the generated sounds come from the loaded song's own chip. */
  private _furnaceSynths: import('./FurnaceDubSynths').FurnaceDubSynths | null = null;
  private _furnaceSynthsLoad: Promise<void> | null = null;
  private _chipSynthsDisposed = false;
  private _sidSynthsLoaded = false;
  // SID echo throw: reference to the C64SIDEngine's dubSendGain node.
  // When an echo throw fires in SID mode, we boost this gain temporarily
  // (full-mix throw — authentic dub technique since SID is monolithic).
  private _sidDubSendGain: GainNode | null = null;
  private _sidDubSendBaseline = 0.4;
  // Per-channel dub send amounts for whole-mix fallback (websid has no per-voice output)
  private _sidChannelDubSends: number[] = [0, 0, 0];
  // Set to true only when registerSidVoiceTaps ran (jsSID with per-voice outputs).
  // websid has no per-voice output → stays false, so setSidVoiceDubSend uses
  // whole-mix Path 2 instead of being fooled by stale non-SID channelTaps
  // left over from prior tracker sessions.
  private _sidHasPerVoiceTaps = false;
  private _sidPerChannelFx: Map<number, import('./PerChannelDubFx').PerChannelDubFx> = new Map();
  private _sidVoicePanners: Map<number, StereoPannerNode> = new Map();
  // Callback to apply a make-up gain on the SID engine's master output when
  // the dub bus is enabled/disabled. Registered by NativeEngineRouting when
  // the SID engine comes online. Kept as a callback (not a node reference)
  // so DubBus doesn't need to know about ENGINE_GAIN or jsSID's separate
  // AudioContext path.
  private _sidBoostHandler: ((boost: number) => void) | null = null;
  private _sidBoostAmount = 2.0; // ~+6 dB make-up when dub enabled in SID mode

  private readonly context: AudioContext;
  private readonly master: AudioNode;
  private inputClip: WaveShaperNode;

  constructor(context: AudioContext, master: AudioNode) {
    this.context = context;
    this.master = master;
    _activeDubBus = this;
    // Build the shared Dub Bus: input → HPF → Spring → Echo → Sidechain → return → master
    // The return gain is gated by enabled — when disabled, return.gain = 0
    // so sends have zero effect (no audible bus output, but graph stays wired).
    this.input = this.context.createGain();
    this.input.gain.value = 1;
    this.inputClip = this.context.createWaveShaper();
    this.inputClip.curve = makeTapeSatCurve(0.2);
    this.inputClip.oversample = '2x';

    // HPF cascade (18 dB/oct). All three stages share frequency + Q at runtime.
    const initialHpfFreq = this.settings.hpfStepped
      ? snapToAltecStep(this.settings.hpfCutoff)
      : this.settings.hpfCutoff;
    this.hpf = this.context.createBiquadFilter();
    this.hpf.type = 'highpass';
    this.hpf.frequency.value = initialHpfFreq;
    this.hpf.Q.value = 0.707;
    this.hpf2 = this.context.createBiquadFilter();
    this.hpf2.type = 'highpass';
    this.hpf2.frequency.value = initialHpfFreq;
    this.hpf2.Q.value = 0.707;
    this.hpf3 = this.context.createBiquadFilter();
    this.hpf3.type = 'highpass';
    this.hpf3.frequency.value = initialHpfFreq;
    this.hpf3.Q.value = 0.707;
    this.hpf.connect(this.hpf2);
    this.hpf2.connect(this.hpf3);

    // Altec 9069B resonant hump — peaking filter tracking the HPF cutoff.
    // The real T-network has a characteristic resonance just above cutoff
    // that gives Tubby's sweep its distinctive voice vs a plain highpass.
    this.hpfResonance = this.context.createBiquadFilter();
    this.hpfResonance.type = 'peaking';
    this.hpfResonance.frequency.value = initialHpfFreq;
    this.hpfResonance.Q.value = 2.0;
    this.hpfResonance.gain.value = this.settings.hpfResonanceDb ?? 0;
    this.hpf3.connect(this.hpfResonance);

    // Tubby bass shelf — resonant low-shelf at 90 Hz (research default).
    // Positioned AFTER the HPF so the shelf doesn't re-amplify rumble the
    // HPF just removed.
    this.bassShelf = this.context.createBiquadFilter();
    this.bassShelf.type = 'lowshelf';
    this.bassShelf.frequency.value = this.settings.bassShelfFreqHz;
    this.bassShelf.Q.value = this.settings.bassShelfQ;
    this.bassShelf.gain.value = Math.max(-12, Math.min(12, this.settings.bassShelfGainDb));

    // Scientist mid-scoop — peaking cut around 700 Hz. Inserted on the
    // return side between Glue compressor and the final LPF so it shapes
    // the post-compression (already spatialized) signal.
    this.midScoop = this.context.createBiquadFilter();
    this.midScoop.type = 'peaking';
    this.midScoop.frequency.value = this.settings.midScoopFreqHz;
    this.midScoop.Q.value = this.settings.midScoopQ;
    this.midScoop.gain.value = this.settings.midScoopGainDb;

    // ─── Master-insert TONE EQ (dry + wet together) ──────────────────────
    // Identical filter types to bus-level, but operates on the full master
    // signal. Starts flat (gain 0) and only becomes audible once the bus
    // is enabled AND the user's TONE settings are non-neutral.
    this.masterHpf = this.context.createBiquadFilter();
    this.masterHpf.type = 'highpass';
    this.masterHpf.frequency.value = masterHpfHzFor(initialHpfFreq, initialHpfFreq);  // idle transparent; swept by startHpfRise
    this.masterHpf.Q.value = 0.5;  // Butterworth — no resonance on the full mix
    // LR4 crossover: two cascaded Butterworth sections per band. The bands
    // sum flat and in phase, so at BASS 0 the split is inaudible.
    const fc = this.settings.bassShelfFreqHz;
    const xo = (type: BiquadFilterType): BiquadFilterNode => {
      const f = this.context.createBiquadFilter();
      f.type = type;
      f.frequency.value = fc;
      f.Q.value = Math.SQRT1_2;
      return f;
    };
    this.xoLowA = xo('lowpass');
    this.xoLowB = xo('lowpass');
    this.xoHighA = xo('highpass');
    this.xoHighB = xo('highpass');
    // Drive and ceiling are gains around a FIXED normalised curve, so a
    // slider move never rebuilds the curve: y = ceiling * sat(x * drive / ceiling).
    this.lowDrive = this.context.createGain();
    this.lowDrive.gain.value = 1;
    this.lowSat = this.context.createWaveShaper();
    this.lowSat.curve = makeSoftClipCurve(8192, LOW_SAT_KNEE);
    this.lowSat.oversample = '2x';
    this.lowOut = this.context.createGain();
    this.lowOut.gain.value = 1;
    this.lowSum = this.context.createGain();
    this.lowSum.gain.value = 1;
    this.masterBassPunch = this.context.createBiquadFilter();
    this.masterBassPunch.type = 'lowshelf';
    this.masterBassPunch.frequency.value = this.settings.bassShelfFreqHz;
    this.masterBassPunch.Q.value = this.settings.bassShelfQ;
    this.masterBassPunch.gain.value = 0;  // flat until wired in by enable
    this.masterLowMidDip = this.context.createBiquadFilter();
    this.masterLowMidDip.type = 'peaking';
    this.masterLowMidDip.frequency.value = this.settings.bassShelfFreqHz * 2;
    this.masterLowMidDip.Q.value = 1.2;
    this.masterLowMidDip.gain.value = 0;  // flat until wired in by enable
    this.masterMidScoop = this.context.createBiquadFilter();
    this.masterMidScoop.type = 'peaking';
    this.masterMidScoop.frequency.value = this.settings.midScoopFreqHz;
    this.masterMidScoop.Q.value = this.settings.midScoopQ;
    this.masterMidScoop.gain.value = 0;
    // Master LPF — bypassed (18 kHz) by default. Tape-stop moves sweep
    // this down to ~400 Hz to mask the resampler aliasing that LibOpenMPT
    // produces at extreme slowdown factors.
    this.masterLpf = this.context.createBiquadFilter();
    this.masterLpf.type = 'lowpass';
    this.masterLpf.frequency.value = 18000;
    this.masterLpf.Q.value = 0.707;
    // Safety clipper — transparent below ±0.9, soft knee above, ceiling 1.0.
    // Prevents extreme bass-shelf boosts (up to +18 dB) from producing
    // overflow peaks that break downstream worklets, WITHOUT colouring the
    // mix on the way past: this node sees the whole signal, dry and wet,
    // whenever the bus is enabled. The previous curve
    // (`tanh(1.2x) / tanh(1.2)`) had a gain of 1.43 at 0.1 and 1.29 at 0.5,
    // so it added ~3 dB of makeup plus third-harmonic distortion to
    // everything and pushed the result into the master limiter.
    this.masterSafetyClip = this.context.createWaveShaper();
    this.masterSafetyClip.curve = makeSoftClipCurve(8192, MASTER_CLIP_THRESHOLD);
    this.masterSafetyClip.oversample = '2x';
    // Master Chorus — two detuned delays (L/R) with slow LFOs, crossfaded
    // via masterChorusWet. Dry at 1.0 always; wet ramps in/out on toggle.
    // Classic dub "chorus on the whole finished track" polish.
    this.masterChorusDelayL = this.context.createDelay(0.05);
    this.masterChorusDelayR = this.context.createDelay(0.05);
    this.masterChorusDelayL.delayTime.value = 0.012;
    this.masterChorusDelayR.delayTime.value = 0.018;
    this.masterChorusLfoL = this.context.createOscillator();
    this.masterChorusLfoR = this.context.createOscillator();
    this.masterChorusLfoL.type = 'sine';
    this.masterChorusLfoR.type = 'sine';
    this.masterChorusLfoL.frequency.value = 0.8;
    this.masterChorusLfoR.frequency.value = 1.1;
    this.masterChorusLfoGainL = this.context.createGain();
    this.masterChorusLfoGainR = this.context.createGain();
    this.masterChorusLfoGainL.gain.value = 0.004;  // 4ms depth
    this.masterChorusLfoGainR.gain.value = 0.004;
    this.masterChorusLfoL.connect(this.masterChorusLfoGainL);
    this.masterChorusLfoR.connect(this.masterChorusLfoGainR);
    // Linked to the delays only while the chorus is on (setMasterChorus).
    this.chorusLinks = [
      new LfoLink(this.masterChorusLfoGainL, this.masterChorusDelayL.delayTime),
      new LfoLink(this.masterChorusLfoGainR, this.masterChorusDelayR.delayTime),
    ];
    this.masterChorusLfoL.start();
    this.masterChorusLfoR.start();
    this.masterChorusDry = this.context.createGain();
    this.masterChorusDry.gain.value = 1;
    this.masterChorusWet = this.context.createGain();
    this.masterChorusWet.gain.value = 0;  // off by default
    // Club Simulator convolver — IR generated on-demand when user toggles on.
    this.masterConvolverDry = this.context.createGain();
    this.masterConvolverDry.gain.value = 1;
    this.masterConvolverWet = this.context.createGain();
    this.masterConvolverWet.gain.value = 0;
    // M/S width matrix — 4-gain topology mirroring the proven bus-level
    // `_applyStereoWidth` coefficients:
    //   L_out = L×coeffA + R×coeffB
    //   R_out = L×coeffB + R×coeffA
    //   coeffA = 0.5 + 0.5×width, coeffB = 0.5 − 0.5×width
    // (width=0 → mono, 1 → passthrough, 2 → wide biased).
    this.masterSplit = this.context.createChannelSplitter(2);
    this.masterMerge = this.context.createChannelMerger(2);
    this.masterMid  = this.context.createGain();   // L→L path (coeffA)
    this.masterSide = this.context.createGain();   // R→R path (coeffA)
    this.masterInvertR = this.context.createGain();// L→R path (coeffB)
    const masterSideInvertL = this.context.createGain(); // R→L path (coeffB)
    // Initial width=1 → coeffA=1, coeffB=0
    this.masterMid.gain.value = 1;
    this.masterSide.gain.value = 1;
    this.masterInvertR.gain.value = 0;
    masterSideInvertL.gain.value = 0;
    // EQ pre-chain: in → crossover/low-sat → punch → dip → safety-clip → midScoop → LPF → split
    this.lowSum.connect(this.masterBassPunch);
    this.masterBassPunch.connect(this.masterLowMidDip);
    this.masterLowMidDip.connect(this.masterSafetyClip);
    this.masterSafetyClip.connect(this.masterMidScoop);
    this.masterMidScoop.connect(this.masterLpf);
    this.masterLpf.connect(this.masterSplit);
    // L contributions
    this.masterSplit.connect(this.masterMid, 0);
    this.masterMid.connect(this.masterMerge, 0, 0);
    this.masterSplit.connect(this.masterInvertR, 0);
    this.masterInvertR.connect(this.masterMerge, 0, 1);
    // R contributions
    this.masterSplit.connect(masterSideInvertL, 1);
    masterSideInvertL.connect(this.masterMerge, 0, 0);
    this.masterSplit.connect(this.masterSide, 1);
    this.masterSide.connect(this.masterMerge, 0, 1);
    // Stash the R→L cross-gain so the width update can reach it later.
    (this.masterSide as unknown as { _invertL?: GainNode })._invertL = masterSideInvertL;
    // Chorus post-merge: merger → delayL + delayR → chorusWet; direct → chorusDry.
    // Both dry + wet feed the convolver dry/wet, and both of those feed tail.
    const chorusSum = this.context.createGain();
    this.masterMerge.connect(this.masterChorusDry);
    this.masterMerge.connect(this.masterChorusDelayL);
    this.masterMerge.connect(this.masterChorusDelayR);
    this.masterChorusDelayL.connect(this.masterChorusWet);
    this.masterChorusDelayR.connect(this.masterChorusWet);
    this.masterChorusDry.connect(chorusSum);
    this.masterChorusWet.connect(chorusSum);
    // chorusSum → convolver dry/wet sum
    chorusSum.connect(this.masterConvolverDry);
    // Wet path added on-demand when clubSim enabled (convolver created lazily).
    const convolverSum = this.context.createGain();
    this.masterConvolverDry.connect(convolverSum);
    this.masterConvolverWet.connect(convolverSum);
    // ToneArm (wow/flutter) is in the master insert chain; VinylNoiseEffect is
    // post-master (see vinylOutputNode setup below). Params start at 0.
    this.toneArmEffect = new ToneArmEffect({
      wow: 0, coil: 0, flutter: 0, riaa: 0, stylus: 0, hiss: 0, pops: 0, rpm: 33.333, wet: 1,
    });
    this.vinylEffect = new VinylNoiseEffect({
      hiss: 0, dust: 0, age: 0, speed: 0,
      riaa: 0, stylusResonance: 0, wornStylus: 0, pinch: 0,
      innerGroove: 0, ghostEcho: 0, dropout: 0, warp: 0, eccentricity: 0,
      wet: 1,
    });
    // Master insert chain ends at toneArm → masterInsertEnvelope.
    // Vinyl is applied POST-MASTER (after this.master receives both dry +
    // reverb return) so the complete mix gets vinyl-degraded together.
    { const rawTAIn = getNativeAudioNode(this.toneArmEffect.input);
      if (rawTAIn) convolverSum.connect(rawTAIn);
      else Tone.connect(convolverSum, this.toneArmEffect.input as unknown as Tone.InputNode); }
    this.vinylDirect = this.context.createGain();
    this.vinylDirect.gain.value = 1;
    // The BASS crossover. Low: LR4 low-pass → drive → saturator → ceiling.
    // High: LR4 high-pass, untouched. Both into `lowSum`.
    this.masterHpf.connect(this.xoLowA);
    this.xoLowA.connect(this.xoLowB);
    this.xoLowB.connect(this.lowDrive);
    this.lowDrive.connect(this.lowSat);
    this.lowSat.connect(this.lowOut);
    this.lowOut.connect(this.lowSum);
    this.masterHpf.connect(this.xoHighA);
    this.xoHighA.connect(this.xoHighB);
    this.xoHighB.connect(this.lowSum);
    // Trim → hpf → shelf → clipper → …: the boost is paid for before it is
    // applied, so no stage in the insert ever runs hot.
    this.masterToneTrim = this.context.createGain();
    this.masterToneTrim.gain.value = 1;
    this.masterToneTrim.connect(this.masterHpf);
    const wholeMixShapeIn = this.context.createGain();
    const wholeMixShapeOut = this.context.createGain();
    wholeMixShapeOut.connect(this.masterToneTrim);
    this.wholeMixShape = new ChannelShapeStage(this.context, wholeMixShapeIn, wholeMixShapeOut, wholeMixShapeOut.gain);
    this.masterInsertHead = wholeMixShapeIn;
    this.masterInsertEnvelope = this.context.createGain();
    this.masterInsertEnvelope.gain.value = 1;
    // Use native connect (not Tone.connect) for Tone→native boundary so the
    // WebAudio connection is guaranteed regardless of Tone.js wrapper behaviour.
    // Previously Tone.connect(toneArmEffect.output, masterInsertEnvelope) was
    // used here but the Tone→native path silently broke the master insert chain
    // when bus was enabled, killing the SID oscilloscope visualiser.
    { const raw = getNativeAudioNode(this.toneArmEffect.output);
      if (raw) raw.connect(this.masterInsertEnvelope);
      else console.warn('[DubBus] toneArm output not extractable — master insert chain broken'); }
    this.masterInsertTail = this.masterInsertEnvelope;

    // Post-master vinyl output: this.master → vinylEffect → vinylOutputNode.
    // DrumPadEngine connects vinylOutputNode to context.destination / DJ master
    // so vinyl noise processes the final mix, not just the dry signal.
    this.vinylOutputNode = this.context.createGain();
    { const rawMaster = getNativeAudioNode(this.vinylEffect.input);
      if (rawMaster) master.connect(rawMaster);
      else Tone.connect(master as unknown as Tone.ToneAudioNode, this.vinylEffect.input as unknown as Tone.InputNode); }
    { const rawVinylOut = getNativeAudioNode(this.vinylEffect.output);
      if (rawVinylOut) rawVinylOut.connect(this.vinylOutputNode);
      else Tone.connect(this.vinylEffect.output as unknown as Tone.ToneAudioNode, this.vinylOutputNode as unknown as Tone.InputNode); }

    // Liquid sweep — parallel comb-filter branch. See class-level docstring.
    // The LFO runs continuously (can't stop + restart an OscillatorNode),
    // so "off" = sweepOutput.gain = 0. Starts at the preset's amount + LFO
    // rate + depth; mid-session updates via setSettings.
    this.sweepInput = this.context.createGain();
    this.sweepInput.gain.value = 1;
    this.sweepDelay = this.context.createDelay(0.02);  // max 20 ms
    this.sweepDelay.delayTime.value = 0.005;            // 5 ms center
    this.sweepLfo = this.context.createOscillator();
    this.sweepLfo.type = 'sine';
    this.sweepLfo.frequency.value = this.settings.sweepRateHz;
    this.sweepLfoGain = this.context.createGain();
    this.sweepLfoGain.gain.value = this.settings.sweepDepthMs / 1000;  // ms → sec
    this.sweepLfo.connect(this.sweepLfoGain);
    // Linked to the delay only while the sweep has an amount (_syncSweepLink).
    this.sweepLink = new LfoLink(this.sweepLfoGain, this.sweepDelay.delayTime);
    this.sweepLink.set(this.settings.sweepAmount > 0);
    this.sweepLfo.start();
    this.sweepFeedback = this.context.createGain();
    this.sweepFeedback.gain.value = this.settings.sweepFeedback;
    this.sweepFeedbackHpf = this.context.createBiquadFilter();
    this.sweepFeedbackHpf.type = 'highpass';
    this.sweepFeedbackHpf.frequency.value = 200;
    this.sweepFeedbackHpf.Q.value = 0.707;
    // Wet send level — 0 disables the branch entirely.
    this.sweepOutput = this.context.createGain();
    this._sweepAmountNow = Math.max(0, Math.min(1, this.settings.sweepAmount));
    this.sweepOutput.gain.value = sweepMix(this._sweepAmountNow).wet;
    this.sweepDry = this.context.createGain();
    this.sweepDry.gain.value = sweepMix(this._sweepAmountNow).dry;
    // Comb and phaser branch gains — crossfade based on sweepMode.
    // Both wired permanently; only one has gain > 0 at a time.
    const isComb = this.settings.sweepMode !== 'phaser';
    this.combOutput = this.context.createGain();
    this.combOutput.gain.value = isComb ? sweepBranchNorm('comb', this.settings.sweepFeedback ?? 0) : 0;
    this.phaserOutput = this.context.createGain();
    this.phaserOutput.gain.value = isComb ? 0 : sweepBranchNorm('phaser', this.settings.phaserFeedback ?? 0);
    // Phaser — CalfPhaser WASM. Constructed with mix=1 so it outputs
    // effect-only (no dry pass-through; we don't want to double-feed dry).
    this.phaser = new CalfPhaserEffect({
      rate: this.settings.phaserRate,
      depth: this.settings.phaserDepth,
      stages: this.settings.phaserStages,
      feedback: this.settings.phaserFeedback,
      stereoPhase: 90,
      mix: 1.0,
      wet: 1.0,
    });
    // Topology: hpf3 → sweepInput → sweepDelay → combOutput ─┐
    //                                ↓ (feedback branch)       ├→ sweepOutput → tapeSat
    //                     sweepFeedback → sweepFeedbackHpf     │
    //           sweepInput → phaser → phaserOutput ───────────┘
    this.sweepInput.connect(this.sweepDelay);
    this.sweepDelay.connect(this.sweepFeedback);
    this.sweepFeedback.connect(this.sweepFeedbackHpf);
    this.sweepFeedbackHpf.connect(this.sweepDelay);
    this.sweepDelay.connect(this.combOutput);
    this.combOutput.connect(this.sweepOutput);
    // Phaser branch: sweepInput → phaser → phaserOutput → sweepOutput
    //
    // Connected through `getNativeAudioNode` on BOTH ends rather than
    // `Tone.connect`. Measured 2026-10-01 with the analyser taps above:
    // `sweepPhaserInRms` 0.00091 with `sweepPhaserOutRms` exactly 0 — signal
    // arriving at the branch and nothing leaving it, at depth 1.0, 12 stages,
    // feedback 0.9 and 2 Hz, with `sweepPhaserWasmReady` true and the WASM
    // itself verified healthy offline. So the break was never the DSP or the
    // settings; it was this connection. `Tone.connect` was reached with a raw
    // `GainNode` cast into a Tone type, which is how every OTHER Tone↔native
    // connection in this file is made — except this one, which used
    // `getNativeAudioNode` at 686, 724, 756 and 836. The mismatch landed on the
    // Tone wrapper rather than the node the WASM worklet actually reads, so
    // the worklet was handed an input with no audio in it, filled its output
    // with zeros, and the effect was silent at every setting. The startup
    // passthrough that would have masked this is explicitly disconnected on
    // swap, so there was no fallback path left.
    getNativeAudioNode(this.sweepInput as unknown)
      ?.connect(getNativeAudioNode(this.phaser.input as unknown)!);
    getNativeAudioNode(this.phaser.output as unknown)!
      .connect(this.phaserOutput);
    this.phaserOutput.connect(this.sweepOutput);

    // Diagnostic taps on BOTH sides of the phaser.
    //
    // The phaser branch was the one part of the sweep that could not be
    // checked from outside: every level probe read healthy (unity branch gain,
    // open gate, `wasmReady`) whether or not any signal was reaching the
    // engine, and a phaser barely moves level anyway, so "SILENT" was
    // indistinguishable from "working". These two analysers make the branch
    // measurable — `sweepPhaserInRms` near zero while the comb branch carries
    // signal means the branch is severed upstream of the DSP, which is a
    // completely different fault from the WASM being unhealthy.
    this.phaserInProbe = this.context.createAnalyser();
    this.phaserOutProbe = this.context.createAnalyser();
    this.phaserInProbe.fftSize = 2048;
    this.phaserOutProbe.fftSize = 2048;
    this._tap(this.sweepInput, this.phaserInProbe);
    this._tap(this.phaserOutput, this.phaserOutProbe);
    this.sweepOutProbe = this.context.createAnalyser();
    this.sweepOutProbe.fftSize = 2048;
    this._tap(this.sweepOutput, this.sweepOutProbe);

    // Return EQ — 4-band WASM parametric inserted between midScoop and LPF.
    // Always 100% wet (series insert). Bands start flat unless a character
    // preset enables them. Band 2 is the primary "sweep" band.
    this.returnEQ = new Fil4EqEffect();
    this.returnEQ.setB1Freq(this.settings.returnEqB1Freq);
    this.returnEQ.setB1Gain(this.settings.returnEqB1Gain);
    this.returnEQ.setB1Q(this.settings.returnEqB1Q);
    this.returnEQ.setB2Freq(this.settings.returnEqFreq);
    this.returnEQ.setB2Gain(this.settings.returnEqEnabled ? this.settings.returnEqGain : 0);
    this.returnEQ.setB2Q(this.settings.returnEqQ);
    this.returnEQ.setB3Freq(this.settings.returnEqB3Freq);
    this.returnEQ.setB3Gain(this.settings.returnEqB3Gain);
    this.returnEQ.setB3Q(this.settings.returnEqB3Q);
    this.returnEQ.setB4Freq(this.settings.returnEqB4Freq);
    this.returnEQ.setB4Gain(this.settings.returnEqB4Gain);
    this.returnEQ.setB4Q(this.settings.returnEqB4Q);
    this.returnEQ.setHP(this.settings.returnEqHpEnabled, this.settings.returnEqHpFreq, this.settings.returnEqHpQ);
    this.returnEQ.setLP(this.settings.returnEqLpEnabled, this.settings.returnEqLpFreq, this.settings.returnEqLpQ);

    // Post-echo tape saturation — same curve as pre-echo tapeSat but
    // positioned AFTER echo output, BEFORE spring. First echo repeat
    // overdrives hard; subsequent repeats are quieter → lighter distortion.
    this.postEchoSat = this.context.createWaveShaper();
    this.postEchoSat.curve = makeTapeSatCurve(this.settings.postEchoSatDrive);
    this.postEchoSat.oversample = '2x';
    this.postEchoSatBypass = this.context.createGain();
    this.postEchoSatBypass.gain.value = this.settings.postEchoSatEnabled ? 0 : 1;
    this.postEchoSatWet = this.context.createGain();
    this.postEchoSatWet.gain.value = this.settings.postEchoSatEnabled ? 1 : 0;

    // Ring modulator — parallel send. Carrier × input creates metallic textures.
    this.ringMod = new RingModEffect({
      frequency: this.settings.ringModFreq,
      waveform:  this.settings.ringModWaveform,
      mix:       this.settings.ringModMix,
      wet:       1.0,
    });
    this.ringModSend = this.context.createGain();
    this.ringModSend.gain.value = this.settings.ringModEnabled ? this.settings.ringModAmount : 0;

    // Lo-fi / voltage starve — Bitta WASM bitcrusher
    this.lofi = new BittaEffect({
      crush: this.settings.lofiBits,
      mix:   1.0,
      wet:   1.0,
    });
    this.lofiSend = this.context.createGain();
    this.lofiSend.gain.value = this.settings.lofiEnabled ? 1 : 0;
    this.lofiBypass = this.context.createGain();
    this.lofiBypass.gain.value = this.settings.lofiEnabled ? 0 : 1;

    // External feedback loop: return → extFeedbackEq → extFeedbackGain → input.
    // Messian Dread's core technique: loop the wet output back to the echo
    // input through the mixer channel so you get EQ + fader control on every
    // repeat. Distinct from the internal echo feedback — this path adds
    // mixer coloration to each recirculation.
    this.extFeedbackGain = this.context.createGain();
    // The EQ below sits INSIDE this loop, so any boost it applies multiplies
    // the round trip. Its headroom comes out of the fader's ceiling rather
    // than being added on top of it — see `extFeedbackCeiling.ts` (X3).
    this.extFeedbackGain.gain.value = clampExtFeedback(
      this.settings.extFeedbackGain,
      this.settings.extFeedbackEqGain,
    );
    this.extFeedbackEq = this.context.createBiquadFilter();
    this.extFeedbackEq.type = 'peaking';
    this.extFeedbackEq.frequency.value = this.settings.extFeedbackEqFreq;
    this.extFeedbackEq.gain.value = this.settings.extFeedbackEqGain;
    this.extFeedbackEq.Q.value = this.settings.extFeedbackEqQ;
    // One-block delay: Web Audio requires a native DelayNode in every
    // cycle for topological sorting. The WASM echo engines have internal
    // delays but they're inside AudioWorkletNodes, not native DelayNodes.
    // Without this, the cycle return_ → ... → input → ... → return_ is
    // illegal and Chrome silences every node in the cycle.
    this.extFeedbackDelay = this.context.createDelay(0.01);
    this.extFeedbackDelay.delayTime.value = 128 / this.context.sampleRate;

    // Club simulation: convolution with a synthetic IR on the echo return.
    // Dry/wet crossfade so clubSimMix=0 is pure dry, 1 is pure wet.
    void loadKernel(this.context); // in place before club sim is switched on
    this.clubDry = this.context.createGain();
    this.clubWet = this.context.createGain();
    const clubEnabled = this.settings.clubSimEnabled;
    this.clubDry.gain.value = clubEnabled ? 1 - this.settings.clubSimMix : 1;
    this.clubWet.gain.value = clubEnabled ? this.settings.clubSimMix : 0;

    // Tape saturation — asymmetric tanh curve that models the positive/negative
    // asymmetry of transformer-coupled magnetic tape. Softens positive peaks
    // more than negative, which is what gives RE-201 / Studer saturation its
    // distinctive warmth (not the razor-edge of digital clipping). Sits before
    // the echo so the crunch gets chopped up into repeats, not smeared over
    // the whole tail.
    this.tapeSat = this.context.createWaveShaper();
    this.tapeSat.curve = makeTapeSatCurve(0.35);
    this.tapeSat.oversample = '2x';
    // Single-path bypass gate — gain 1 when tapeSatMode='single', 0 when 'stack'.
    this.tapeSatBypass = this.context.createGain();
    this.tapeSatBypass.gain.value = this.settings.tapeSatMode === 'single' ? 1 : 0;

    // Build the 3-path tape stack. Each path: split-in (1/3 gain) → wow
    // delay (modulated by its own LFO with distinct starting phase) →
    // WaveShaper (distinct drive) → per-path mix gain. All 3 sum into
    // tapeStackMix, which is gated to 0 in 'single' mode.
    this.tapeStackMix = this.context.createGain();
    this.tapeStackMix.gain.value = this.settings.tapeSatMode === 'stack' ? 1 : 0;
    const STACK_DRIVES = [0.25, 0.45, 0.65];
    const STACK_WOW_HZ = [0.27, 0.41, 0.53];      // Hz — uncorrelated
    const STACK_WOW_MS = [0.0012, 0.0022, 0.0034];// ±ms excursion (tiny)
    const stackStart = this.context.currentTime + 0.01;
    for (let i = 0; i < 3; i++) {
      const inGain = this.context.createGain();
      inGain.gain.value = 1 / 3;   // split evenly
      const delay = this.context.createDelay(0.01);
      delay.delayTime.value = 0.002;
      const lfo = this.context.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = STACK_WOW_HZ[i];
      const lfoGain = this.context.createGain();
      lfoGain.gain.value = STACK_WOW_MS[i];
      lfo.connect(lfoGain);
      // Linked to its delay only while tape-stack saturation is selected.
      const link = new LfoLink(lfoGain, delay.delayTime);
      link.set(this.settings.tapeSatMode === 'stack');
      this.stackLinks.push(link);
      // Phase offset — start each LFO at a distinct point so wow phases
      // don't realign. OscillatorNode doesn't expose phase directly, so we
      // start the 2nd and 3rd LFOs slightly later (millisecond offsets).
      lfo.start(stackStart + i * 0.137);
      const shaper = this.context.createWaveShaper();
      shaper.curve = makeTapeSatCurve(STACK_DRIVES[i]);
      shaper.oversample = '2x';
      const outGain = this.context.createGain();
      outGain.gain.value = 1;
      // Wiring: inGain → delay → shaper → outGain → tapeStackMix
      inGain.connect(delay);
      delay.connect(shaper);
      shaper.connect(outGain);
      outGain.connect(this.tapeStackMix);
      this.tapeStackPaths.push({ inGain, delay, delayLfo: lfo, delayLfoGain: lfoGain, shaper, outGain });
    }

    // Spring reverb — Aelapse (C++ → WASM port of the smiarx/aelapse spring
    // tank sim). Parameters tuned for King Tubby "metal tank" character:
    // short length + heavy damping + scatter + a touch of chaos gives the
    // snappy single-slap that defines the dub spring sound. Delay side
    // disabled because DubBus already runs SpaceEcho as its dedicated
    // tape-head chain.
    this._springWetCache = this.settings.springWet;
    this.spring = new AelapseEffect({
      delayActive:    false,
      springsActive:  true,
      springsDryWet:  this.settings.springWet,
      springsWidth:   1.0,   // full stereo splay
      springsLength:  0.35,  // short tank — slap, not cathedral
      springsDecay:   0.45,  // moderate decay
      springsDamp:    0.55,  // heavy damping tames HF ring
      springsShape:   0.30,  // softer transient shape
      springsTone:    0.55,  // slight high-mid emphasis
      springsScatter: 0.60,  // strong per-spring scatter = metallic character
      springsChaos:   0.15,  // a touch of chaos for organic motion
      wet:            1.0,   // dry/wet happens via springsDryWet; Aelapse
                             // top-level wet stays at 1 so the chain passes
                             // through fully processed audio.
    });

    // Per-channel dry reverb send — bypasses echo, feeds spring directly.
    // Each channel can have its own reverb send level independent of the
    // main dub send (which goes through echo first).
    this.drySpringBus = this.context.createGain();
    this.drySpringBus.gain.value = 1;
    const springInNative = getNativeAudioNode(this.spring.input as unknown);
    if (springInNative) {
      try { this.drySpringBus.connect(springInNative); } catch { /* ok */ }
    }

    this.echo = createDubEchoEngine(this.settings.echoEngine, this.settings);

    // Sidechain pumping — fast: catches transients, makes the tail breathe
    // under the drums. Not a true kick-keyed sidechain (would need per-pad
    // routing) but the fast-attack/release compression produces the same
    // "duck on every hit" feel.
    this.sidechain = this.context.createDynamicsCompressor();
    this.sidechain.threshold.value = sidechainThresholdDb(this.settings.sidechainAmount);
    this.sidechain.ratio.value = SIDECHAIN_RATIO;
    this.sidechain.attack.value = 0.002;
    this.sidechain.release.value = 0.18;
    this.sidechain.knee.value = SIDECHAIN_KNEE_DB;

    // Glue compressor — slow: models the compression character of cutting
    // a dub straight to acetate lathe. Soft attack (30ms) lets transients
    // through but then settles gently; long release (300ms) welds the whole
    // tail into one coherent sustained thing instead of a pile of effects.
    // This is the "finished dub record" texture that modern digital chains
    // miss when they stop at the pumping compressor.
    this.glue = this.context.createDynamicsCompressor();
    this.glue.threshold.value = GLUE_THRESHOLD_DB;
    this.glue.ratio.value = GLUE_RATIO;
    this.glue.attack.value = 0.030;
    this.glue.release.value = 0.300;
    this.glue.knee.value = GLUE_KNEE_DB;

    // A DynamicsCompressorNode applies the spec's automatic make-up gain and
    // cannot be told not to: at the dub defaults each of these two ADDED about
    // 4 dB, and the sidechain at full depth about 17 dB - "the echo/reverb is
    // still on overdrive drowning everything" (2026-09-30). A trim after each
    // cancels exactly that gain (compressorMakeup.ts, matched to Chrome within
    // 0.01 dB), so each is a compressor again: unity below its threshold.
    this.sidechainTrim = this.context.createGain();
    this.glueTrim = this.context.createGain();
    this.sidechainTrim.gain.value = this._sidechainTrimFor(this.settings);
    this.glueTrim.gain.value = this._glueTrimFor(this.settings);

    // Sweepable LPF on the return — drops dub into "underwater" muffle.
    // Open position (~20 kHz) is effectively transparent.
    this.lpf = this.context.createBiquadFilter();
    this.lpf.type = 'lowpass';
    this.lpf.frequency.value = 20000;
    this.lpf.Q.value = 0.707;

    // Stereo width M/S matrix — see `_updateStereoWidth` for the coefficient
    // math. Four gain nodes implement M+S decode: L contributes coeffA to
    // left-out + coeffB to right-out; R contributes coeffB to left-out +
    // coeffA to right-out. coeffA = 0.5 + 0.5*width, coeffB = 0.5 - 0.5*width.
    //   width=0 → mono  (both outs = M)
    //   width=1 → pass  (L→L, R→R)
    //   width=2 → wide  (doubled side)
    this.stereoSplit = this.context.createChannelSplitter(2);
    this.stereoMerge = this.context.createChannelMerger(2);
    this.stereoMid = this.context.createGain();          // L → left_out contribution
    this.stereoSide = this.context.createGain();         // R → right_out contribution
    this.stereoInvertR = this.context.createGain();      // L → right_out contribution
    const stereoInvertL = this.context.createGain();     // R → left_out contribution (private, only for topology below)
    // L path:
    this.stereoSplit.connect(this.stereoMid, 0);   // L gain
    this.stereoMid.connect(this.stereoMerge, 0, 0);
    this.stereoSplit.connect(this.stereoInvertR, 0);  // L → right out
    this.stereoInvertR.connect(this.stereoMerge, 0, 1);
    // R path:
    this.stereoSplit.connect(stereoInvertL, 1);   // R → left out
    stereoInvertL.connect(this.stereoMerge, 0, 0);
    this.stereoSplit.connect(this.stereoSide, 1);   // R gain
    this.stereoSide.connect(this.stereoMerge, 0, 1);
    // Cache the "R to left" node for the width update — stash it on the
    // side node via a non-enumerable back-reference.
    (this.stereoSide as unknown as { _invertL?: GainNode })._invertL = stereoInvertL;

    this.return_ = this.context.createGain();
    this.return_.gain.value = this.enabled ? this.settings.returnGain : 0;
    this.wetLift = this.context.createGain();
    this.wetLift.gain.value = this._wetLiftTarget();
    this.wetLift.connect(this.return_);

    // Feedback loop for siren self-oscillation. At rest gain=0 → no loop.
    // When raised toward 0.9+, the echo's output recirculates into the input
    // and climbs until hitting the tank/tape saturation ceiling — that's the
    // classic King Tubby siren/wobble. Capped internally at 0.95 to avoid
    // runaway blowups regardless of settings.
    this.feedback = this.context.createGain();
    this.feedback.gain.value = 0;

    // Compensating low-shelf in the feedback return path. Mirrors the
    // forward-path bassShelf gain as a negative value so bass frequencies
    // see 0 dB net gain per feedback iteration. Updated alongside
    // bassShelf in _applySettings().
    this.feedbackShelfComp = this.context.createBiquadFilter();
    this.feedbackShelfComp.type = 'lowshelf';
    this.feedbackShelfComp.frequency.value = this.settings.bassShelfFreqHz;
    this.feedbackShelfComp.Q.value = this.settings.bassShelfQ;
    this.feedbackShelfComp.gain.value = -Math.max(-12, Math.min(12, this.settings.bassShelfGainDb));

    try {
      this._inputProbe = this.context.createAnalyser();
      this._inputProbe.fftSize = 1024;
      this._tap(this.input, this._inputProbe);
      this._returnProbe = this.context.createAnalyser();
      this._returnProbe.fftSize = 1024;
      this._tap(this.return_, this._returnProbe);
      // And the stages in between, which is where the mix has been going missing.
      this._wireProbeTaps();
    } catch { /* probes are diagnostics only — never fail construction */ }

    this.extFeedbackLimit = this.context.createWaveShaper();
    {
      const n = 2048;
      const curve = new Float32Array(new ArrayBuffer(n * 4));
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * 2 - 1;
        curve[i] = Math.tanh(x);
      }
      this.extFeedbackLimit.curve = curve;
    }

    this.feedbackResonanceComp = this.context.createBiquadFilter();
    this.feedbackResonanceComp.type = 'peaking';
    this.feedbackResonanceComp.frequency.value = this.hpfResonance.frequency.value;
    this.feedbackResonanceComp.Q.value = 2.0;
    this.feedbackResonanceComp.gain.value = -(this.settings.hpfResonanceDb ?? 0);
    this.feedbackLoopDelay = this.context.createDelay(0.01);
    this.feedbackLoopDelay.delayTime.value = 128 / this.context.sampleRate;
    this.feedbackLoopDelay.connect(this.input);
    this.extFeedbackShelfComp = this.context.createBiquadFilter();
    this.extFeedbackShelfComp.type = 'lowshelf';
    this.extFeedbackShelfComp.frequency.value = this.settings.bassShelfFreqHz;
    this.extFeedbackShelfComp.Q.value = this.settings.bassShelfQ;
    this.extFeedbackShelfComp.gain.value = -Math.max(-12, Math.min(12, this.settings.bassShelfGainDb));

    /* NaN/Inf scrubber + soft-limiter. Two scrubbers, one on each
       NaN-vulnerable path leaving the WASM/native echo engine:

         (a) FEEDBACK tap: echo.output → feedback → SCRUBBER →
             feedbackShelfComp → input. Protects the hpf cascade, bassShelf,
             feedbackShelfComp from latching on a single bad sample.

         (b) FORWARD tap: spring.output → SCRUBBER → sidechain. Protects
             midScoop, lpf, the master crossover, masterMidScoop, masterLpf
             (the 5 forward-chain biquads that latched after
             anotherDelay→re201 swap on 2026-04-29 even with the feedback
             scrubber active — RE-201's first WASM block emitted NaN that
             flowed forward through spring into the post-spring biquads).

       Preferred path: 'nan-scrubber' AudioWorklet module is pre-loaded by
       ToneEngine during app boot, so both nodes instantiate synchronously
       here — NO placeholder, NO async splice race. Fallback path: if the
       pre-load hasn't landed (cold boot, hot-reload, different
       AudioContext), each falls back to a GainNode passthrough and kicks
       off the matching async splice via _loadFeedbackScrubberWorklet /
       _loadForwardScrubberWorklet. The worklet's tanh soft-limiter at
       ±0.95 also caps feedback runaway so the loop cannot grow past unity
       even if the comp mirror desyncs mid-ramp. */
    const makeScrubber = (mode: 'feedback' | 'forward'): { node: AudioNode; isWorklet: boolean } => {
      try {
        const w = new AudioWorkletNode(this.context, 'nan-scrubber', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          processorOptions: { mode },
        });
        return { node: w, isWorklet: true };
      } catch {
        const g = this.context.createGain();
        g.gain.value = 1;
        return { node: g, isWorklet: false };
      }
    };
    const fb = makeScrubber('feedback');
    this._feedbackScrubber = fb.node;
    this._feedbackScrubberIsWorklet = fb.isWorklet;
    if (!fb.isWorklet) void this._loadFeedbackScrubberWorklet();

    const fwd = makeScrubber('forward');
    this._forwardScrubber = fwd.node;
    this._forwardScrubberIsWorklet = fwd.isWorklet;
    if (!fwd.isWorklet) void this._loadForwardScrubberWorklet();

    const es = makeScrubber('forward');
    this._echoSpringScrubber = es.node;
    this._echoSpringScrubberIsWorklet = es.isWorklet;
    if (!es.isWorklet) void this._loadEchoSpringScrubberWorklet();

    // Pink noise floor — ~-55 dBFS continuous noise that you don't notice
    // during normal play, but becomes audible during mute-and-dub drops as
    // the "tape hiss" texture of vintage dub records. Two-second loop buffer
    // is enough to avoid obvious periodicity at this level.
    const noiseBuffer = makePinkNoiseBuffer(this.context, 2);
    this.noise = this.context.createBufferSource();
    this.noise.buffer = noiseBuffer;
    this.noise.loop = true;
    this.noiseGain = this.context.createGain();
    // **Gig fix (2026-04-18):** previously the pink-noise floor ramped up to
    // -55 dBFS whenever the bus was enabled, to simulate vintage tape hiss.
    // At -55 dBFS plus the bus return gain + echo intensity + spring reverb
    // feedback, the hiss compounded into audible white noise whenever the
    // user opened the drumpad view with a persisted bus-enabled state.
    // Keeping the node plumbed in case we ever reintroduce a user-facing
    // "tape hiss" knob, but gain is clamped to 0 at construction AND at
    // every enable toggle below.
    this.noiseGain.gain.value = 0;

    // Wire the vintage Tubby/Scientist chain (with coloring stages inserted):
    //   input → HPF → BassShelf → TapeSat → Echo → Spring
    //                                        │
    //                          feedbackShelfComp ← feedback ← echoOut
    //
    //   The feedbackShelfComp mirrors bassShelf's gain as a CUT so the
    //   round-trip bass gain through the feedback loop stays at 0 dB.
    //   Without it, +12 dB bass boost × 0.5 feedback = 2× per iteration
    //   → stable full-amplitude bass drone.
    //
    //   Spring.output → Sidechain → Glue → MidScoop → LPF → StereoMS → return → master
    // Insert enhancer chain (spectral exciter + transient sharpener) between input and HPF
    this._enhancer = new DubBusEnhancer(this.context);
    this._enhancer.connect(this.input, this.inputClip);
    this.inputClip.connect(this.hpf);
    // hpf → hpf2 → hpf3 → hpfResonance (Altec T-network peak) — resonance is the cascade output.
    this.hpfResonance.connect(this.bassShelf);
    // bassShelf output feeds BOTH the single-path saturator AND the 3-path
    // stack in parallel. The two paths crossfade via tapeSatBypass/tapeStackMix
    // gains on their output side; echo input receives their sum.
    // The main path's share of the sweep mix (sweepLevel.ts), then the tape stage.
    this.bassShelf.connect(this.sweepDry);
    this.sweepDry.connect(this.tapeSat);
    this.tapeSat.connect(this.tapeSatBypass);
    for (const path of this.tapeStackPaths) {
      this.sweepDry.connect(path.inGain);
    }
    // Parallel liquid-sweep branch — taps after the resonance node so the
    // flanger picks up the post-Altec signal (resonance colors the sweep too).
    this.hpfResonance.connect(this.sweepInput);
    this.sweepOutput.connect(this.tapeSat);
    for (const path of this.tapeStackPaths) {
      this.sweepOutput.connect(path.inGain);
    }
    // ─── Chain order routing ─────────────────────────────────────────────
    // Handled by _applyCoreRouting() which wires the topology for the
    // chosen order (echoSpring / springEcho / parallel).
    this._applyCoreRouting(this.settings.chainOrder);
    // ─── Common downstream wiring (all chain orders) ─────────────────────
    this.sidechain.connect(this.sidechainTrim);
    this.sidechainTrim.connect(this.glue);
    this.glue.connect(this.glueTrim);
    this.glueTrim.connect(this.midScoop);
    // Return EQ: midScoop → returnEQ → lpf
    Tone.connect(this.midScoop as unknown as Tone.OutputNode, this.returnEQ.input);
    Tone.connect(this.returnEQ.output, this.lpf as unknown as Tone.InputNode);
    this.lpf.connect(this.stereoSplit);
    // Lo-fi (bitcrusher): inline on the main path via dry/wet crossfade.
    // stereoMerge → lofiBypass → return (dry, gain=1 when off)
    // stereoMerge → lofi → lofiSend → return (wet, gain=1 when on)
    this.stereoMerge.connect(this.lofiBypass);
    Tone.connect(this.stereoMerge as unknown as Tone.OutputNode, this.lofi.input);
    Tone.connect(this.lofi.output, this.lofiSend as unknown as Tone.InputNode);
    this.lofiBypass.connect(this.wetLift);
    this.lofiSend.connect(this.wetLift);

    // Ring modulator: additive parallel send from stereoMerge.
    // Adds metallic texture on top of the main signal.
    Tone.connect(this.stereoMerge as unknown as Tone.OutputNode, this.ringMod.input);
    Tone.connect(this.ringMod.output, this.ringModSend as unknown as Tone.InputNode);
    this.ringModSend.connect(this.wetLift);

    // Club simulation: return → dry/wet split → master.
    // When off (default): only the dry path is wired (return_ → clubDry → master).
    // The convolver is NOT made or connected until club sim is enabled, because
    // a ConvolverNode with null buffer can cause browser-specific audio
    // graph issues (silent output, rendering errors) on some Chrome versions.
    this.return_.connect(this.clubDry);
    this.returnSum = this.context.createGain();
    this.returnSum.gain.value = 1;
    this.returnTrim = this.context.createGain();
    this.returnTrim.gain.value = 1;
    this.returnTrim.connect(this.masterSafetyClip);
    // Both clipper feeds into one analyser: it sums its inputs, so this reads
    // exactly what the clipper sees. 32768 is the largest window an analyser
    // offers — 680 ms at 48 kHz, longer than a watch tick, so no peak between
    // reads is missed.
    this._clipInProbe = this.context.createAnalyser();
    this._clipInProbe.fftSize = 32768;
    this._clipInProbe.smoothingTimeConstant = 0;
    this._tap(this.masterLowMidDip, this._clipInProbe);
    this._tap(this.returnTrim, this._clipInProbe);
    this._clipRefProbe = this.context.createAnalyser();
    this._clipRefProbe.fftSize = 32768;
    this._clipRefProbe.smoothingTimeConstant = 0;
    this._tap(this.masterHpf, this._clipRefProbe);
    this._tap(this.returnTrim, this._clipRefProbe);
    this.clubDry.connect(this.returnSum);
    this.clubWet.connect(this.returnSum);
    this.returnSum.connect(this.master);
    this._unsubReturnAttach = subscribeSounding(() => this._syncReturnAttached());
    this._syncReturnAttached();
    this._followRecordSpinning();
    if (clubEnabled) {
      this._wireClubConvolver(this.settings.clubSimPreset);
    }

    // External feedback loop: echo out → EQ → gain → delay → input (back to
    // the echo). At gain=0 (default), no feedback. When raised, each echo
    // repeat recirculates through the input chain (HPF, bass shelf,
    // saturation) gaining mixer coloration each pass. The DelayNode ensures
    // the cycle is legal for Web Audio's topological sort.
    //
    // Tapped at the ECHO'S OWN OUTPUT — `postEchoSatBypass` + `postEchoSatWet`,
    // the post-echo saturator crossfade, which every chain order feeds from
    // `echo.output` and which survives an engine swap — NOT at `stereoMerge`
    // and NOT at `return_`.
    //
    // Tapping stereoMerge (2026-09-17 to 2026-09-23) still left the glue
    // compressor, the spring, the mid scoop, the return EQ and the LPF inside
    // the loop. A DynamicsCompressorNode applies automatic make-up gain, and
    // applies MORE of it the quieter the signal gets: so as a tail decays the
    // loop gain RISES, until it meets unity and the tail stops decaying. That
    // is a tail that never silences, at a fixed moderate level — not a howl.
    // Measured 2026-09-23 with sends closed and nothing playing: busInput
    // 0.012, busReturn 0.65 flat for 12 s, extFeedbackGain 0.035; setting the
    // gain to 0 let it decay to 0.02 in 4 s, restoring it brought 0.68 back
    // within 2 s. Reported as "audio with a tail that never silences" after
    // a song load — the load's pre-warm blip was enough to seed it.
    //
    // A level-dependent gain stage cannot sit inside a feedback loop whose
    // ceiling is a fixed fader budget (`extFeedbackCeiling.ts`): the budget
    // assumes the forward gain is a constant. At the echo's output the loop
    // holds the echo (regen bounded by its own feedback), the input EQ (with
    // its mirrors) and the saturators — constants, or bounded by design.
    //
    // This is also the technique being modelled: Messian Dread loops the
    // ECHO RETURN back through a mixer channel — the echo unit's output, not
    // the whole wet bus after its compressor.
    //
    // Tapping return_ before that put four more things inside the loop:
    //
    //   plate stage   dattorro's tail is documented as "infinite"; an
    //                 unbounded tail inside a feedback path is unbounded by
    //                 construction, and it was the dominant gain source
    //   ring mod      adds inharmonic partials that recirculate
    //   lo-fi         quantisation noise that recirculates
    //   returnGain    the user's return fader multiplied the loop gain, so
    //                 raising it pushed the loop over unity — the reported
    //                 "I can repro it with the master fader as well"
    //
    // Loop gain is extFeedbackGain × chain gain, and the chain gain behind
    // return_ is large: the echo runs its own internal feedback (0.45 ≈ 1.8×
    // steady state), the spring sustains, and the plate does not decay. Perry
    // is the only preset with extFeedbackGain above zero (0.035), which is why
    // this only ever appeared there — 0.035 against a chain gain near 30 is
    // over unity, and over unity by a hair is exactly a slow crawl rather than
    // an instant howl. Confirmed 2026-09-17 by setting extFeedbackGain to 0
    // mid-rumble, which stopped it.
    //
    this.postEchoSatBypass.connect(this.extFeedbackEq);
    this.postEchoSatWet.connect(this.extFeedbackEq);
    this.extFeedbackEq.connect(this.extFeedbackShelfComp);
    this.extFeedbackShelfComp.connect(this.extFeedbackGain);
    // Hard safety governor, independent of preset and of any musical setting:
    // a soft clip that cannot pass more than unity no matter what the chain in
    // front of it does. The loop may sustain; it cannot grow without bound.
    this.extFeedbackGain.connect(this.extFeedbackLimit);
    this.extFeedbackLimit.connect(this.extFeedbackDelay);
    this.extFeedbackDelay.connect(this.input);

    // Optional plate-stage insert — branches from stereoMerge into the
    // selected plate (MadProfessor or Dattorro), blends back into return
    // at `plateStageMix`. Bypassed when `plateStage === 'off'`. Created
    // lazily so a bus running plateStage='off' pays zero WASM overhead.
    if (this.settings.plateStage !== 'off') {
      this._installPlateStage(this.settings.plateStage, this.settings.plateStageMix);
    }

    // Apply initial stereo width (other coloring params are set via node.gain/
    // frequency defaults above).
    this._applyStereoWidth(this.settings.stereoWidth);
    // Noise source into input — runs always; masked by the return gain going
    // to zero when the bus is disabled.
    this.noise.connect(this.noiseGain);
    this.noiseGain.connect(this.input);
    this.noise.start(0);

    // DJ-only HPF — single instance shared across all deck taps. Fixed at
    // 180 Hz so the DJ path always dodges kicks regardless of the user's
    // bus-wide hpf setting. Not exposed as a user knob — this is a
    // structural DJ-use convention, not a preset tweakable.
    this.deckHpf = this.context.createBiquadFilter();
    this.deckHpf.type = 'highpass';
    this.deckHpf.frequency.value = 180;
    this.deckHpf.Q.value = 0.707;
    this.deckHpf.connect(this.input);

    // Create per-deck tap gains. Always exist so dub-action handlers can
    // modulate them without null checks; only feed audio when a DJ mixer is
    // attached via attachDJMixer(). At rest gain=0 so bus hears nothing from
    // the decks until a dub-action pad opens the tap.
    for (const deck of DECK_IDS) {
      const tap = this.context.createGain();
      tap.gain.value = 0;
      tap.connect(this.deckHpf);   // routed through DJ-only HPF, not direct to input
      this.deckTaps.set(deck, tap);
    }

    // Pre-heat: load all WASM modules in the background so the first engine
    // swap is instant. Without this, the first swap to RE201/AnotherDelay/
    // RETapeEcho incurs 200-900ms of WASM fetch + compile latency ON TOP of
    // the 800ms warmup hold. After pre-heat, modules are cached and worklet
    // boot is ~50ms.
    void this._preheatWASMModules();
    this._watchIsolationCapability();

    // Auto EQ: subscribe to analysis store — fires when analysis completes
    this._autoEQUnsub = useTrackerAnalysisStore.subscribe(
      (s) => s.analysisState,
      (analysisState) => {
        if (this._disposed) return;
        // A new song's capture starts: the genre shown belongs to the old one.
        if (analysisState === 'capturing' && this.settings.autoEqLastGenre) {
          this.settings = { ...this.settings, autoEqLastGenre: '' };
        }
        if (analysisState === 'ready') this._applyReadyAnalysis();
      }
    );
  }

  /** The bus input node — pad sources connect to this. */
  get inputNode(): GainNode { return this.input; }

  /** Post-master vinyl output. Connect this to context.destination / DJ master
   *  so VinylNoiseEffect processes the complete mix (dry + reverb return). */
  getVinylOutputNode(): GainNode { return this.vinylOutputNode; }

  /** Receives per-channel dry reverb sends; feeds spring.input directly,
   *  bypassing the echo chain. PerChannelDubFx instances connect here. */
  get drySpringBusNode(): GainNode { return this.drySpringBus; }

  /** Pre-load all WASM effect modules so the first engine swap is instant. */
  private async _preheatWASMModules(): Promise<void> {
    try {
      await Promise.allSettled([
        RE201Effect.ensureModuleLoaded(this.context),
        AnotherDelayEffect.ensureModuleLoaded(this.context),
        RETapeEchoEffect.ensureModuleLoaded(this.context),
        TapeEcho2Effect.ensureModuleLoaded(this.context),
        AelapseEffect.ensureInitialized(this.context),
      ]);
      console.log('[DubBus] WASM modules pre-heated');
    } catch {
      console.warn('[DubBus] WASM pre-heat partial failure (non-fatal)');
    }
  }

  /**
   * Keep `_preferChannelIsolation` in sync with the active editor mode.
   *
   * `modeImpliesChannelIsolation()` owns the list of modes whose engines expose
   * real per-channel outputs. Lazily imported and subscribed (rather than a
   * static import) so DubBus keeps no load-time dependency on the format
   * store — the same pattern `setEchoRate` uses for useDrumPadStore.
   */
  private _watchIsolationCapability(): void {
    void Promise.all([
      import('@stores/useFormatStore'),
      import('@engine/tone/ChannelRoutedEffects'),
    ]).then(([{ useFormatStore }, { modeImpliesChannelIsolation }]) => {
      if (this._disposed) return;
      const apply = (mode: string): void => {
        this._modeIsolation = modeImpliesChannelIsolation(mode);
        this._applyIsolationPreference(`editorMode="${mode}"`);
      };
      apply(useFormatStore.getState().editorMode);
      this._unsubIsolation = useFormatStore.subscribe((state) => {
        apply(state.editorMode);
      });
    }).catch(() => { /* format store unavailable (tests) — stay on fallback */ });
  }


  /**
   * Report whether the engine now playing exposes per-channel outputs, or null
   * when playback stops. Overrides the editor mode's usual answer.
   */
  setEngineIsolation(canIsolate: boolean | null): void {
    this._engineIsolation = canIsolate;
    this._applyIsolationPreference(canIsolate === null ? 'engine stopped' : `engine ${canIsolate ? 'isolates' : 'cannot isolate'}`);
  }

  private _applyIsolationPreference(reason: string): void {
    const next = effectiveChannelIsolation(this._modeIsolation, this._engineIsolation);
    if (next === this._preferChannelIsolation) return;
    this._preferChannelIsolation = next;
    this._applyWholeMixShape();
    this.onWholeMixRouteChanged?.();
    if (next) {
      // A tap registered before the flip is already open at max-of-sliders.
      this._silenceWholeMixTaps();
    } else {
      // The fallback now carries the sends: open each tap to the faders.
      const now = this.context.currentTime;
      for (const entry of this.wholeMixTaps.values()) {
        try {
          const target = this.getWholeMixTargetForBaseline(entry.baseline);
          entry.busGain.gain.cancelScheduledValues(now);
          entry.busGain.gain.setValueAtTime(entry.busGain.gain.value, now);
          entry.busGain.gain.linearRampToValueAtTime(target, now + 0.02);
        } catch { /* ok */ }
      }
    }
    console.log(`[DubBus] channel isolation ${next ? 'preferred' : 'unavailable'} (${reason}) — whole-mix fallback ${next ? 'silenced' : 'active'}`);
  }

  /** Whether the bus is currently enabled (return gain > 0). */
  get isEnabled(): boolean { return this.enabled; }

  /** Which character Sub Harmonic plays while held. Read by the move. */
  get subHarmonicMode(): 'pulse' | 'continuous' {
    return this.settings.subHarmonicMode === 'continuous' ? 'continuous' : 'pulse';
  }

  /** Whether SID dub synths are active (real SID chip emulation). */
  get isSIDMode(): boolean { return this._sidMode; }

  /**
   * Enable SID mode — dub synths use real SID chip emulation via GTUltra WASM.
   * Lazy-loads the engine on first call. The SID output is routed through the
   * dub bus echo/spring chain for authentic dub processing.
   */
  async enableSIDMode(): Promise<void> {
    if (this._sidMode) return;
    this._sidMode = true;

    try {
      await this._loadSidSynths();
      console.log('[DubBus] SID mode enabled — dub synths use real SID chip emulation');
    } catch (err) {
      console.warn('[DubBus] SID mode init failed, falling back to WebAudio:', err);
      this._sidMode = false;
    }
  }

  /** The SID sounds, wired into the bus. Safe to call again: disableSIDMode unplugs them. */
  private async _loadSidSynths(): Promise<void> {
    const { SIDDubSynths } = await import('./SIDDubSynths');
    if (this._chipSynthsDisposed) return;
    this._sidSynths ??= new SIDDubSynths();
    await this._sidSynths.init(this.context);
    // Both ways into the bus, as the other chips: through the input alone the sounds are heard only as echo and spring
    const output = this._sidSynths?.output;
    output?.connect(this.input);
    output?.connect(this.return_);
    this._sidSynthsLoaded = true;
  }

  /**
   * The synths that play the deck's generated sounds on the loaded song's own chip, or null for the
   * WebAudio sounds: a modern song, or a chip engine that is still loading or failed.
   * The first sound on a chip song starts the engine and plays in WebAudio itself.
   */
  private _chipSynths(): ChipDubSynths | null {
    if (this._sidMode) return this._sidSynths?.isReady ? this._sidSynths : null;
    const platform = loadedSongChip();
    if (platform === null) return null;
    // A Furnace C64 song: the SID sounds without SID mode, whose sends and boost belong to the SID file engine.
    if (platform === FurnaceDispatchPlatform.C64_6581) {
      this._loadSidSynths().catch((err) => console.warn('[DubBus] SID dub synths failed, falling back to WebAudio:', err));
      return this._sidSynthsLoaded ? this._sidSynths : null;
    }
    if (!this._furnaceSynths) {
      this._furnaceSynthsLoad ??= this._loadFurnaceSynths(platform);
      return null;
    }
    this._furnaceSynths.setPlatform(platform);
    return this._furnaceSynths.isReady ? this._furnaceSynths : null;
  }

  private async _loadFurnaceSynths(platform: number): Promise<void> {
    try {
      const { FurnaceDubSynths } = await import('./FurnaceDubSynths');
      if (this._chipSynthsDisposed) return;
      const synths = new FurnaceDubSynths();
      this._furnaceSynths = synths;
      await synths.init(this.context, platform);
      // Both ways into the bus, as the WebAudio siren: echo and spring, and the dry return for the low end.
      const output = synths.output;
      if (output && !this._chipSynthsDisposed) {
        output.connect(this.input);
        output.connect(this.return_);
      }
    } catch (err) {
      console.warn('[DubBus] chip dub synths failed, falling back to WebAudio:', err);
    }
  }

  /** Disable SID mode — revert to WebAudio Tone.js dub synths. */
  disableSIDMode(): void {
    if (!this._sidMode) return;
    this._sidMode = false;
    // Restore SID master gain to baseline if we had boosted it — when the
    // user switches tracker songs the dub bus may stay enabled while the
    // SID engine goes away, and we must not leak boost onto a non-SID
    // engine that later reuses the handler slot.
    if (this._sidBoostHandler) {
      try { this._sidBoostHandler(1); } catch { /* ok */ }
    }
    if (this._sidSynths) {
      const output = this._sidSynths.output;
      if (output) {
        try { output.disconnect(this.input); output.disconnect(this.return_); } catch { /* ok */ }
      }
      // Don't dispose — keep the engine warm for quick re-enable
    }
    this._sidDubSendGain = null;
    this._sidHasPerVoiceTaps = false;
    console.log('[DubBus] SID mode disabled — dub synths use WebAudio');
  }

  /**
   * Register the C64SIDEngine's dubSendGain so echo throws can boost it.
   * Called by NativeEngineRouting after connectDubSend().
   */
  registerSidDubSend(gain: GainNode, baseline: number): void {
    this._sidDubSendGain = gain;
    this._sidDubSendBaseline = baseline;
  }

  /**
   * Register a make-up gain callback for the SID engine. Called with
   * boost=_sidBoostAmount when the dub bus is enabled (and SID mode is
   * active) and boost=1 when disabled, so the SID's dry output matches
   * the loudness of the dub-wet chain. The callback is typically
   * `(b) => c64SidEngine.setDubBoost(b)`.
   */
  registerSidBoostHandler(handler: (boost: number) => void): void {
    this._sidBoostHandler = handler;
    // If dub bus is already enabled when the SID comes online mid-session,
    // apply the boost immediately so the user doesn't have to toggle.
    if (this.enabled && this._sidMode) {
      try { handler(this._sidBoostAmount); } catch { /* ok */ }
    }
  }

  unregisterSidBoostHandler(): void {
    // Restore baseline before clearing so the SID doesn't get stuck boosted
    // if dub is disabled later while the handler is gone.
    if (this._sidBoostHandler) {
      try { this._sidBoostHandler(1); } catch { /* ok */ }
    }
    this._sidBoostHandler = null;
  }

  /**
   * Register per-voice SID output GainNodes as channel taps.
   * Each voice output connects to the dub bus input so echo throws
   * can independently boost individual SID voices into the echo.
   * The tap gains start at 0 (silent) — echo throws ramp them up.
   */
  registerSidVoiceTaps(voiceOutputs: GainNode[]): void {
    // Dispose any existing SID per-channel FX before re-registering
    for (const fx of this._sidPerChannelFx.values()) { try { fx.dispose(); } catch { /* ok */ } }
    this._sidPerChannelFx.clear();
    for (const p of this._sidVoicePanners.values()) { try { p.disconnect(); } catch { /* ok */ } }
    this._sidVoicePanners.clear();

    for (let i = 0; i < voiceOutputs.length; i++) {
      const tapGain = this.context.createGain();
      tapGain.gain.value = 0; // silent until echo throw opens the tap
      // StereoPanner per voice — pan position set via setSidVoicePan()
      const panner = this.context.createStereoPanner();
      panner.pan.value = 0; // center by default
      this._sidVoicePanners.set(i, panner);
      try {
        voiceOutputs[i].connect(tapGain);
        tapGain.connect(panner);
        // Insert per-channel mini-chain between panner and bus input
        const fx = new PerChannelDubFx(this.context, this.input, this.drySpringBus);
        panner.connect(fx.input);
        this._sidPerChannelFx.set(i, fx);
      } catch (e) {
        console.warn(`[DubBus] Failed to connect SID voice ${i} tap:`, e);
        try { voiceOutputs[i].connect(tapGain); tapGain.connect(this.input); } catch { /* ok */ }
        continue;
      }
      this.channelTaps.set(i, tapGain);
    }
    this._sidHasPerVoiceTaps = voiceOutputs.length > 0;
    console.log(`[DubBus] Registered ${voiceOutputs.length} per-voice SID taps with pan + per-channel FX`);
  }

  /** Set stereo pan for a SID voice (−1 = full left, 0 = center, +1 = full right).
   *  Affects how that voice's audio appears in the dub bus effects chain. */
  setSidVoicePan(voiceIndex: number, pan: number): void {
    const panner = this._sidVoicePanners.get(voiceIndex);
    if (!panner) return;
    panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), this.context.currentTime, 0.02);
  }

  /** Set the dry spring reverb send level for a SID voice (0–1).
   *  Bypasses the echo, routes directly to the spring. */
  setSidVoiceReverbSend(voiceIndex: number, amount: number): void {
    this._sidPerChannelFx.get(voiceIndex)?.setReverbSend(Math.max(0, Math.min(1, amount)));
  }

  /** Strip 1's shape slot for the whole mix; acts only when no channel isolation is preferred. */
  setWholeMixShape(kind: ChannelShapeKind, value: number): void {
    this._wholeMixShapeWanted = { kind, value };
    this._applyWholeMixShape();
  }

  private _applyWholeMixShape(): void {
    const { kind, value } = this._preferChannelIsolation ? { kind: 'off' as const, value: 0 } : this._wholeMixShapeWanted;
    this.wholeMixShape.set(kind, value);
  }

  /** The whole-mix send chain strip 1 drives, or null while channels are isolated. */
  getWholeMixFx(): PerChannelDubFx | null {
    return this._preferChannelIsolation ? null : this._ensureWholeMixFx();
  }

  private _ensureWholeMixFx(): PerChannelDubFx {
    if (!this._wholeMixFx) {
      this._wholeMixFx = new PerChannelDubFx(this.context, this.input, this.drySpringBus);
      this.onWholeMixRouteChanged?.();
    }
    return this._wholeMixFx;
  }

  /** Get the per-channel FX chain for a SID voice. */
  getSidPerChannelFx(voiceIndex: number): import('./PerChannelDubFx').PerChannelDubFx | null {
    return this._sidHasPerVoiceTaps ? this._sidPerChannelFx.get(voiceIndex) ?? null : null;
  }

  /**
   * Set the dub send level for a SID voice (channel 0-2).
   * Called by the mixer store when the user moves channel dub send sliders.
   * Returns true if the channel was handled (SID mode active).
   *
   * Two paths:
   *  1. jsSID with per-voice taps → controls individual voice tap gain
   *  2. websid (no per-voice output) → falls back to whole-mix dubSendGain,
   *     using the max of all channel slider values as the send level
   *
   * IMPORTANT: In SID mode we ALWAYS return true (even for voices >= 3 or
   * when _sidDubSendGain is null). If we returned false the mixer store
   * would fall through to ChannelRoutedEffects.setChannelDubSend which
   * activates a WASM dub slot on the Tone.js channel — that's for
   * tracker-channel routing which the SID bypasses entirely. Activating
   * those slots causes audio stutters from worklet setup and does nothing
   * useful (SID audio doesn't flow through those channels).
   */
  setSidVoiceDubSend(voiceIndex: number, amount: number): boolean {
    if (!this._sidMode) return false;
    const clamped = Math.max(0, Math.min(1, amount));
    const curved = applyDubSendCurve(clamped);

    // Path 1: per-voice tap (jsSID only — we registered them explicitly).
    // Guarded by _sidHasPerVoiceTaps so stale non-SID channelTaps left over
    // from prior tracker sessions don't fool us into touching the wrong node.
    if (this._sidHasPerVoiceTaps) {
      const tap = this.channelTaps.get(voiceIndex);
      if (tap) {
        const now = this.context.currentTime;
        tap.gain.cancelScheduledValues(now);
        tap.gain.setValueAtTime(tap.gain.value, now);
        tap.gain.linearRampToValueAtTime(curved, now + 0.02);
        // Same contract as tracker channels: a move restores to the fader.
        this.channelTapBaselines.set(voiceIndex, curved);
        return true;
      }
    }

    // Path 2: whole-mix dub send (websid + any voice index < 3)
    if (this._sidDubSendGain && voiceIndex >= 0 && voiceIndex < 3) {
      this._sidChannelDubSends[voiceIndex] = clamped;
      const maxSend = applyDubSendCurve(Math.max(...this._sidChannelDubSends));
      const now = this.context.currentTime;
      this._sidDubSendGain.gain.cancelScheduledValues(now);
      this._sidDubSendGain.gain.setValueAtTime(this._sidDubSendGain.gain.value, now);
      this._sidDubSendGain.gain.linearRampToValueAtTime(maxSend, now + 0.02);
      return true;
    }

    // SID mode active but this voice index has no effect (>= 3 or no send
    // gain). Still return true to keep the mixer store from falling through
    // to tracker-channel dub activation, which would stutter the SID audio.
    return true;
  }

  /**
   * Unregister the SID dub send (called when SID engine stops).
   */
  /** True when jsSID per-voice outputs are registered — false for websid
   *  (combined output only). AutoDubPanel uses this to pick the right status
   *  message instead of probing the internal channelTaps Map. */
  hasSidPerVoiceTaps(): boolean { return this._sidHasPerVoiceTaps; }

  unregisterSidDubSend(): void {
    this._sidDubSendGain = null;
    this._sidChannelDubSends = [0, 0, 0];
    this._sidHasPerVoiceTaps = false;
    this._sidMode = false;
    // Clean up per-voice taps
    for (let i = 0; i < 3; i++) {
      const tap = this.channelTaps.get(i);
      if (tap) {
        try { tap.disconnect(); } catch { /* ok */ }
        this.channelTaps.delete(i);
        this.channelTapBaselines.delete(i);
      }
    }
  }

  /**
   * Attach a DJ mixer so dub-action pads can pull deck audio into the bus.
   * Connects each deck's pre-crossfader tap into this bus's deck-tap gain
   * node. Tap gains stay at 0 — action handlers open them on demand.
   *
   * Safe to call after construction; can be called again to switch
   * mixers (previous connections are cleaned up first).
   */
  attachDJMixer(mixer: DJMixerEngine): void {
    if (this.attachedMixer === mixer) return;
    this.detachDJMixer();
    this.attachedMixer = mixer;
    this._warnedNoMixer = false;  // we have a mixer now — reset warn latch
    let connectedCount = 0;
    for (const deck of DECK_IDS) {
      const mixerTap = mixer.getDeckTap(deck);
      const engineTap = this.deckTaps.get(deck);
      if (!mixerTap || !engineTap) continue;
      try {
        // Bridge Tone.Gain → raw GainNode via native node. Store the native
        // ref (not the Tone wrapper) so detachDJMixer can disconnect using
        // the same node identity — re-unwrapping the wrapper on detach risks
        // returning a different internal node and silently leaking the tap.
        const native = getNativeAudioNode(mixerTap as unknown as Tone.ToneAudioNode);
        if (!native) {
          console.warn(`[DubBus] attachDJMixer deck ${deck}: could not unwrap mixer tap to native node`);
          continue;
        }
        native.connect(engineTap);
        this.mixerTapConnections.push({ nativeFrom: native, to: engineTap });
        connectedCount++;
      } catch (err) {
        console.warn(`[DubBus] attachDJMixer: deck ${deck} tap connect failed:`, err);
      }
    }
    console.log(`[DubBus] attachDJMixer: ${connectedCount}/${DECK_IDS.length} deck taps connected, busEnabled=${this.enabled}`);
  }

  /** Tear down the deck-tap connections to the attached mixer. */
  detachDJMixer(): void {
    for (const { nativeFrom, to } of this.mixerTapConnections) {
      try { nativeFrom.disconnect(to); } catch { /* already gone */ }
    }
    this.mixerTapConnections = [];
    this.attachedMixer = null;
  }

  // ─── Dub Action API ────────────────────────────────────────────────────────
  // High-level operations driven by pad actions. All ramps use `setTargetAtTime`
  // with short time-constants so closures are click-free and composable.
  //
  // Every action returns a releaser. The bus also keeps an internal registry
  // of in-flight releasers keyed by action; pressing the same action while one
  // is already fading cancels the prior fade and starts fresh.

  private _scheduleExclusiveRelease(key: string, release: () => void): () => void {
    // Call any prior releaser for this action key, then register the new one.
    const prior = this.actionReleasers.get(key);
    if (prior) prior();
    this.actionReleasers.set(key, release);
    return () => {
      if (this.actionReleasers.get(key) === release) {
        this.actionReleasers.delete(key);
        release();
        // If this was the LAST active dub releaser, mini-drain the echo /
        // spring internals. Closing a tap only cuts *new* signal entering
        // the bus — the SpaceEcho's delay buffer keeps recirculating the
        // last ~300-600 ms of audio at intensity=0.62 (≈4 dB/loop, so
        // ~2 s of audible tail) and the SpringReverb has a ~2.5 s natural
        // decay. Both continue long after the user thinks the effect is
        // over. The mini-drain slams echo intensity + spring wet to zero
        // the instant the last pad releases, then ramps them back to the
        // user's settings 180 ms later so the next action isn't dry.
        this._miniDrainIfIdle();
      }
    };
  }

  /**
   * If no dub releasers are active, snap echo-intensity + spring-wet to
   * zero so tail decay stops immediately, then restore user settings
   * after a short quiet window. Called on every releaser fire. Skipped
   * while panic is draining (its 2 s drain is authoritative) or while
   * the bus is disabled (nothing to drain).
   */
  /**
   * Public entry for consumers that feed the bus without going through a
   * dub-action releaser — currently: the drumpad synth-pad tap, which
   * detaches on pad release and wants the tail to stop shortly after.
   * Delegates to the same internal mini-drain used by action releasers.
   */
  miniDrainIfIdle(): void { this._miniDrainIfIdle(); }

  /**
   * Abort an in-flight mini-drain and restore echo/spring to the user's
   * current settings immediately. Called when a new consumer attaches to
   * the bus (e.g. a synth pad just triggered) — without this, the drain
   * keeps echo muted for its full window (up to ~1s) while the new pad is
   * playing, so the user hears zero echo on rapid-fire playing.
   *
   * Safe no-op when no drain is pending.
   */
  abortMiniDrain(): void {
    if (!this._miniDrainPending) return;
    this._miniDrainPending = false;
    try {
      this.echo.setIntensity(this.settings.echoIntensity);
      this._setSpringWet(this.settings.springWet);
      console.log(`[DubBus] mini-drain ✗ aborted — new consumer attached; echoIntensity=${this.settings.echoIntensity.toFixed(2)} springWet=${this.settings.springWet.toFixed(2)}`);
    } catch { /* ok */ }
  }

  private _miniDrainIfIdle(): void {
    if (this._draining) return;
    if (!this.enabled) return;
    if (this.actionReleasers.size > 0) return;
    // A throw tail (modulateFeedback) is still ringing: zeroing feedback now
    // cut every skank throw to one repeat (dubThrowTailSurvives.test.ts).
    if (this.feedbackBoosts.size > 0) return;
    // The siren's release rings out over several repeats; draining here cut it.
    if (this.context.currentTime < this._sirenTailUntil) return;
    // Don't stack mini-drains — if one's already pending, let it finish.
    if (this._miniDrainPending) return;
    this._miniDrainPending = true;
    const settings = this.settings;
    // Drain window must be longer than the echo's longest delay head so the
    // buffer fully flushes while feedback is 0. SpaceEchoEffect runs three
    // heads at rate × 1, 2, 3, so the longest tap is `rate * 3`. Add 200 ms
    // of safety margin, and floor at 250 ms for very short rates. Without
    // this scaling a 300 ms echo rate leaves ~720 ms of stale buffer content
    // at restore time — that's the "pulsating bass tail that ever so slowly
    // gets quieter" the user reported (it was the buffer re-entering the
    // feedback loop at intensity=0.45 after restore).
    const drainMs = Math.max(250, settings.echoRateMs * 3 + 200);
    try {
      this.echo.setIntensityInstant(0);
      this._setSpringWet(0);
      console.log(`[DubBus] mini-drain ▶ last releaser fired, zeroed echo+spring (drain ${drainMs} ms)`);
    } catch { /* ok */ }
    const t = setTimeout(() => {
      this.throwTimers.delete(t);
      this._miniDrainPending = false;
      if (this._disposed) return;
      // Abort the restore if panic fired during our quiet window — panic's
      // own 2 s drain now owns the state, don't fight it.
      if (this._draining) return;
      // A new dub pad may have already engaged during the quiet window,
      // in which case the user's settings are already back in force. Only
      // restore if we're still the only reason echo/spring are muted.
      if (this.actionReleasers.size > 0) return;
      try {
        this.echo.setIntensity(this._echoIntensityTarget());
        this._setSpringWet(settings.springWet);
        console.log(`[DubBus] mini-drain ◀ restored echoIntensity=${settings.echoIntensity.toFixed(2)} springWet=${settings.springWet.toFixed(2)}`);
      } catch { /* ok */ }
    }, drainMs);
    this.throwTimers.add(t);
  }

  /**
   * Open a deck tap to `amount` immediately (short ramp for click-safety),
   * hold until the returned releaser is called, then fade to 0 over
   * `releaseSec`. If the bus is disabled, returns a no-op releaser.
   */
  openDeckTap(deck: DeckId | 'ALL', amount = 1.0, attackSec = 0.005, releaseSec = 0.08): () => void {
    if (!this.enabled) {
      // Log only the first time per engine — otherwise the console floods
      // during a live set if the user forgot to enable the bus.
      if (!this._warnedBusDisabled) {
        console.warn('[DubBus] openDeckTap ignored — bus is disabled. Enable via the Dub Bus panel.');
        this._warnedBusDisabled = true;
      }
      return () => {};
    }
    if (!this.attachedMixer && !this._warnedNoMixer) {
      console.warn('[DubBus] openDeckTap: no DJ mixer attached — deck tap will open but no deck audio will flow in (start a deck then retry).');
      this._warnedNoMixer = true;
    }
    const decks: DeckId[] = deck === 'ALL' ? [...DECK_IDS] : [deck];
    const now = this.context.currentTime;
    const clamp = Math.max(0, Math.min(1, amount));
    console.log(`[DubBus] openDeckTap ▶ deck=${decks.join(',')} amount=${clamp.toFixed(2)} attack=${attackSec}s release=${releaseSec}s`);
    for (const d of decks) {
      const g = this.deckTaps.get(d)?.gain;
      if (!g) continue;
      try {
        g.cancelScheduledValues(now);
        g.setValueAtTime(g.value, now);
        g.linearRampToValueAtTime(clamp, now + attackSec);
      } catch (err) { console.warn(`[DubBus] openDeckTap ramp failed for deck ${d}:`, err); }
    }
    const key = `open:${decks.join(',')}`;
    return this._scheduleExclusiveRelease(key, () => {
      const release = this.context.currentTime;
      console.log(`[DubBus] openDeckTap ◀ close deck=${decks.join(',')} releaseSec=${releaseSec}`);
      for (const d of decks) {
        const g = this.deckTaps.get(d)?.gain;
        if (!g) continue;
        try {
          g.cancelScheduledValues(release);
          g.setValueAtTime(g.value, release);
          g.linearRampToValueAtTime(0, release + releaseSec);
        } catch (err) { console.warn(`[DubBus] openDeckTap close failed for deck ${d}:`, err); }
      }
    });
  }

  /**
   * Throw: open the tap immediately, then close after `holdSec` (usually
   * one beat at current BPM) with a slow release so the echo captures the
   * grab and tails out. This is the classic King Tubby "echo throw" on a
   * vocal/snare/effect snippet.
   */
  throwDeck(
    deck: DeckId | 'ALL',
    amount = 1.0,
    holdSec = 0.15,
    releaseSec = 0.25,
  ): void {
    if (!this.enabled) {
      console.warn('[DubBus] throwDeck ignored — bus disabled');
      return;
    }
    console.log(`[DubBus] throwDeck ▶ deck=${deck} amount=${amount.toFixed(2)} holdSec=${holdSec} releaseSec=${releaseSec}`);
    const releaser = this.openDeckTap(deck, amount, 0.005, releaseSec);
    const timer = setTimeout(() => {
      console.log(`[DubBus] throwDeck ◀ hold expired, closing tap deck=${deck}`);
      this.throwTimers.delete(timer);
      releaser();
    }, Math.max(0, holdSec * 1000));
    this.throwTimers.add(timer);
  }

  /**
   * Mute the deck's dry signal in the main mix while also opening its dub
   * tap at full — the classic "drop": dry deck disappears, the echo tail
   * becomes the only thing heard. Releaser restores the deck and closes tap.
   */
  muteAndDub(deck: DeckId, amount = 1.0, releaseSec = 0.35): () => void {
    if (!this.attachedMixer) {
      console.warn('[DubBus] muteAndDub ignored — no mixer attached');
      return () => {};
    }
    console.log(`[DubBus] muteAndDub ▶ deck=${deck} amount=${amount.toFixed(2)} releaseSec=${releaseSec}`);
    const restoreMute = this.attachedMixer.muteChannelForDub(deck);
    const closeTap = this.openDeckTap(deck, amount, 0.005, releaseSec);
    const key = `mutedub:${deck}`;
    return this._scheduleExclusiveRelease(key, () => {
      console.log(`[DubBus] muteAndDub ◀ restoring dry deck=${deck}`);
      closeTap();
      restoreMute();
    });
  }

  /**
   * Ramp the feedback gain up to drive the echo into self-oscillation (siren).
   * `amount` is capped internally at 0.95 — above that, the tape saturation
   * isn't strong enough to contain the loop and output clips to infinity.
   */
  /**
   * Dub Siren — fires the existing DubSirenSynth into the bus input so echo +
   * spring process the pitch-swept tone. Lazy-instantiated on first call and
   * kept alive for the life of the bus. Returns a dispose function that
   * calls triggerRelease on the synth.
   */
  private _sirenSynth: import('./DubSirenSynth').DubSirenSynth | null = null;
  private _sirenSynthConnected = false;
  /** Level gain for the siren, referenced to the programme (X11). */
  private _sirenLevelGain: GainNode | null = null;
  async _ensureSirenSynth(): Promise<import('./DubSirenSynth').DubSirenSynth | null> {
    if (this._sirenSynth) return this._sirenSynth;
    try {
      const { DubSirenSynth } = await import('./DubSirenSynth');
      const synth = new DubSirenSynth({
        oscillator: { type: 'square', frequency: 440 },
        lfo: { enabled: true, type: 'triangle', rate: 1.2, depth: 250 },
        delay: { enabled: false, time: 0.3, feedback: 0, wet: 0 },
        filter: { enabled: true, type: 'lowpass', frequency: 3000, rolloff: -12 },
        reverb: { enabled: false, decay: 1, wet: 0 },
      });
      await synth.ready;
      this._sirenSynth = synth;
      return synth;
    } catch (err) {
      console.warn('[DubBus] DubSirenSynth init failed:', err);
      return null;
    }
  }

  /**
   * Stop everything the bus GENERATES, as opposed to processes.
   *
   * The siren is a synth with its own envelope: it plays until told to stop,
   * and nothing in the disable or panic paths was telling it. Safe to call at
   * any time — releasing a synth that is not sounding does nothing.
   */
  silenceGeneratedSynths(): void {
    try { this._sirenSynth?.releaseAll(); } catch (err) {
      console.error('[DubBus] siren release failed:', err);
    }
    // SID mode has no equivalent: its generators hand back a releaser per
    // call rather than exposing a global stop, and inventing one here would be
    // a second way to do the same thing. Its releasers already run through
    // `actionReleasers` above.
  }

  /**
   * Hold the siren. With a `taste` (Auto Dub's persona) each fire draws its own
   * voice: a preset, bent in pitch, LFO rate and depth, swept over the hold.
   * Without one the siren plays the voice the player set up.
   */
  startSiren(taste?: SirenTaste): () => void {
    if (!this.enabled) return () => {};
    // Oldskool song: the siren of its own chip
    const sid = this._chipSynths();
    if (sid) {
      const v = taste ? pickSirenVoice(taste, true) : presetSirenVoice(this.settings.sirenPreset);
      const p = (sid.constructor as unknown as ChipDubSynthsClass).sirenPresets.find((x) => x.id === v.presetId);
      // A synth preset picked while a SID song plays: the chip's own preset.
      if (!p) return sid.startSiren();
      // This fire's preset only: the chip's selected preset stays active.
      const prior = sid.sirenPresetId;
      sid.setSirenPreset(p.id);
      const stop = sid.startSiren(p.baseNote, Math.max(1, Math.round(p.range * v.depthMul)), p.rateHz * v.rateMul);
      sid.setSirenPreset(prior);
      return stop;
    }


    // Read at fire time: the persona's draw, or the player's Siren voice pick.
    const voice = taste ? pickSirenVoice(taste, false) : presetSirenVoice(this.settings.sirenPreset);
    let released = false;
    let release: (() => void) | null = null;
    void this._ensureSirenSynth().then((synth) => {
      if (!synth || released) return;
      if (!this._sirenSynthConnected) {
        try {
          // X11: the siren goes through a level gain referenced to the
          // programme, not straight into the bus at whatever the synth
          // produces. A generated tone at a fixed amplitude is a level
          // relative to FULL SCALE, and a tracker mix plays nowhere near it.
          if (!this._sirenLevelGain) {
            this._sirenLevelGain = this.context.createGain();
            this._sirenLevelGain.connect(this.input);
            // Straight to the return too, as the snare crack goes: into the
            // bus input alone the siren was heard only through the echo and
            // spring, 10.7 dB down, and reached the master ~21 dB under the
            // music - "i saw siren light up but there was no siren sound"
            // (2026-09-30, measured with measure_dub_echo_response).
            this._sirenLevelGain.connect(this.return_ as unknown as AudioNode);
          }
          synth.output.connect(this._sirenLevelGain);
          this._sirenSynthConnected = true;
        } catch (err) {
          console.warn('[DubBus] siren synth connect failed:', err);
        }
      }
      // Set per attack: the programme's level now is what matters, not what it
      // was when the siren was first connected.
      if (this._sirenLevelGain) {
        // The synth's own peak at this note is SIREN_SYNTH_PEAK of full scale:
        // scale so the siren reaches the peak generatedPeak asks for (it came
        // out 7.7 dB under it).
        const peak = generatedPeak('siren') / SIREN_SYNTH_PEAK;
        this._sirenLevelGain.gain.setTargetAtTime(peak, this.context.currentTime, 0.01);
      }
      const stopSweep = this._applySirenVoice(synth, voice);
      // No note: the voice sets the pitch. (A MIDI note used to land in the
      // time slot here, so the gate opened at t = note seconds.)
      try { synth.triggerAttack(); } catch { /* ok */ }
      release = () => { stopSweep(); try { synth.triggerRelease(); } catch { /* ok */ } };
      if (released) release();
    });
    // The siren drives the echo loop to the `sirenFeedback` setting while held
    // (D2). setSirenFeedback is a move's own entry point; the setting is the
    // level it lands on, and releasing the siren releases the loop.
    const releaseFeedback = this.setSirenFeedback(this.settings.sirenFeedback);
    return () => {
      released = true;
      releaseFeedback();
      if (release) release();
    };
  }

  /**
   * Put the siren synth on a voice and sweep it over the hold, through
   * DubSirenSynth.set() - the path the MIDI joystick drives. Returns the sweep's stop.
   */
  private _applySirenVoice(synth: import('./DubSirenSynth').DubSirenSynth, v: SirenVoice): () => void {
    const cfg = DUB_SIREN_PRESETS.find((p) => p.id === v.presetId)?.config as Partial<DubSirenConfig> | undefined;
    if (!cfg) {
      // A SID preset picked while a non-SID song plays: the synth's defaults.
      synth.setOscType('square'); synth.setLFOType('triangle');
      synth.setFrequency(440); synth.setLFORate(1.2); synth.setLFODepth(250); synth.setFilterFreq(3000);
      return () => {};
    }
    synth.setOscType(cfg.oscillator?.type ?? 'square');
    synth.setLFOType(cfg.lfo?.type ?? 'triangle');
    const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
    const f0 = v.baseHz ?? cfg.oscillator?.frequency ?? 440;
    const r0 = (cfg.lfo?.rate ?? 1.2) * v.rateMul;
    const d = (cfg.lfo?.depth ?? 250) * v.depthMul;
    const cutoff = cfg.filter?.type === 'lowpass' ? cfg.filter.frequency : 3000;
    const f1 = f0 * 2 ** (v.sweepSemis / 12);
    const r1 = r0 * v.sweepRateMul;
    // The joystick's param path: same 0..1 axes, same mapping.
    const put = (f: number, r: number): void => {
      synth.set('frequency', clamp01((f - 100) / 900));
      synth.set('lfoRate', clamp01((r - 0.1) / 19.9));
    };
    put(f0, r0);
    synth.set('lfoDepth', clamp01(d / 500));
    synth.set('cutoff', clamp01(Math.log(cutoff / 200) / Math.log(50)));
    const SWEEP_SEC = 2, STEP_MS = 50;
    const t0 = Date.now();
    const id = setInterval(() => {
      const k = Math.min(1, (Date.now() - t0) / (SWEEP_SEC * 1000));
      put(f0 * (f1 / f0) ** k, r0 * (r1 / r0) ** k);
      if (k >= 1) clearInterval(id);
    }, STEP_MS);
    return () => clearInterval(id);
  }

  setSirenFeedback(amount: number, rampSec = 0.08): () => void {
    if (!this.enabled) {
      console.warn('[DubBus] setSirenFeedback ignored — bus disabled');
      return () => {};
    }
    // Clamp to target level. On rapid retriggers the ramp always lands on
    // `target` rather than accumulating from whatever mid-decay value the
    // gain held — without this, mashing a siren pad could sneak the
    // feedback up past the 0.95 cap via multiple overlapping ramps. The
    // clamp preserves the "escalating scream" character by letting decay
    // through naturally, but caps the re-ignite level.
    const target = sirenLoopFeedback(amount, this._echoIntensityTarget());
    const now = this.context.currentTime;
    const g = this.feedback.gain;
    const prior = g.value;
    console.log(`[DubBus] setSirenFeedback ▶ amount=${amount.toFixed(2)} target=${target.toFixed(2)} prior=${prior.toFixed(3)} rampSec=${rampSec}`);
    try {
      g.cancelScheduledValues(now);
      // Hold at LOWER of (current value, target) so retriggers never bump
      // feedback higher than the intended cap even if gain is already above it.
      const startFrom = Math.min(g.value, target);
      g.setValueAtTime(startFrom, now);
      g.linearRampToValueAtTime(target, now + rampSec);
    } catch (err) { console.warn('[DubBus] setSirenFeedback ramp failed:', err); }
    const key = 'siren';
    return this._scheduleExclusiveRelease(key, () => {
      const release = this.context.currentTime;
      // Close the loop over several echo repeats, not 0.2 s: the echo rings out.
      const tailSec = SIREN_TAIL_REPEATS * Math.max(0.05, this.settings.echoRateMs / 1000);
      console.log(`[DubBus] setSirenFeedback ◀ releasing over ${tailSec.toFixed(2)}s priorGain=${g.value.toFixed(3)}`);
      try {
        g.cancelScheduledValues(release);
        g.setValueAtTime(g.value, release);
        g.linearRampToValueAtTime(0, release + tailSec);
        this._sirenTailUntil = release + tailSec;
      } catch (err) { console.warn('[DubBus] setSirenFeedback release failed:', err); }
    });
  }

  /**
   * Dub Panic — hard-flush the entire dub bus. Instantly silences audible
   * output AND drains the SpaceEcho tape heads + SpringReverb tank so the
   * bus is ready for a clean re-start instead of replaying whatever was
   * caught in the internal delay lines.
   *
   * Called from:
   *   - The "KILL" button in DubBusPanel
   *   - The `dub-panic` window event (so keyboard shortcuts / panic hotkeys
   *     can trigger it without React component coupling)
   *   - The existing `dj-panic` (ESC in DJ view) event — dub bus is part of
   *     "stop everything" semantics
   *
   * Sequence:
   *   1. Cancel every in-flight releaser + throw timer — no late-firing ramps
   *   2. Close deck taps immediately (no glide — a click here is preferable
   *      to a lingering tail)
   *   3. Zero siren feedback, open LPF fully
   *   4. Ramp return gain to 0 (smooth — avoids click at the output)
   *   5. Mute the bus input so no new audio enters the echo/spring while
   *      draining. Echo's own feedback path (intensity ~0.62) continues
   *      recirculating the currently-buffered signal — but with the return
   *      gain at 0 it's inaudible, and at 300 ms / 0.62 feedback it drops
   *      ~4 dB per loop, reaching -40 dB within 2 s naturally.
   *   6. Flip the enabled flag — caller is expected to also update the store
   *      so the UI reflects the kill state.
   */
  dubPanic(): void {
    const now = this.context.currentTime;
    // Verbose live-gig logging: print the bus state BEFORE we start tearing
    // it down so the DJ can see from the console what was active when
    // panic fired. Cheap, fires once per panic, and makes post-gig diffs
    // trivial.
    try {
      console.warn('[DubPanic] firing', {
        enabled: this.enabled,
        inputGain: this.input.gain.value,
        returnGain: this.return_.gain.value,
        feedbackGain: this.feedback.gain.value,
        lpfHz: this.lpf.frequency.value,
        echoIntensity: this.settings.echoIntensity,
        springWet: this.settings.springWet,
        activeReleasers: this.actionReleasers.size,
        pendingTimers: this.throwTimers.size,
        activeDeckTaps: this.deckTaps.size,
      });
    } catch { /* logging never breaks panic */ }

    // 1. Cancel every pending timer + releaser — no ghost ramps firing later.
    for (const t of this.throwTimers) clearTimeout(t);
    this.throwTimers.clear();
    this.feedbackBoosts.clear();
    this.tapeThrows = 0;
    // Also cancel pending quantized throws that are waiting for a beat
    // boundary. These live in a module-level set inside DubActions; without
    // this call, a "bar"-quantized throw scheduled 2 s in the future would
    // still fire during / after panic.
    clearAllPendingThrows();
    // Reset warn latches — next attempted throw should log again if bus
    // is still disabled or mixer still detached.
    this._warnedBusDisabled = false;
    this._warnedNoMixer = false;
    // Snapshot releasers before calling — each releaser mutates
    // actionReleasers (via _scheduleExclusiveRelease's cleanup function),
    // and iterating while mutating a Map is subtle. Snapshot + clear
    // up-front, then fire the snapshots, guarantees every registered hold
    // gets a release call even if the callbacks reorder the map.
    const releasers = Array.from(this.actionReleasers.values());
    this.actionReleasers.clear();
    for (const release of releasers) {
      try { release(); } catch { /* ok */ }
    }

    // 2. Slam deck taps shut. No ramp — a faint click is better than audio
    //    slipping through during panic.
    for (const tap of this.deckTaps.values()) {
      try {
        tap.gain.cancelScheduledValues(now);
        tap.gain.setValueAtTime(0, now);
      } catch { /* ok */ }
    }

    // 3. Kill siren feedback + reset LPF to open + neutralize bass shelf comp.
    //    Also clear any tape wobble intervals + EQ sweep — otherwise they keep
    //    modulating from zombie setIntervals after panic.
    for (const h of this.wobbleHandles) clearInterval(h);
    this.wobbleHandles.clear();
    this.stopEQSweep();
    try {
      this.feedback.gain.cancelScheduledValues(now);
      this.feedback.gain.setValueAtTime(0, now);
      // Leave the compensation filters MATCHED, not zeroed. They are cuts
      // that cancel bassShelf / hpfResonance on each trip round the loop, and
      // `this.feedback.gain = 0` above has already broken the loop, so they do
      // no harm sitting correct. Zeroing them used to persist after panic —
      // setSettings restores them but short-circuits on an equality check, and
      // moving a channel fader changes no DubBusSetting — so the next time
      // feedback came back the bass was uncompensated and grew on every pass.
      // The panic button armed the next runaway (2026-09-17).
      const safeBassDb = Math.max(-12, Math.min(12, this.settings.bassShelfGainDb));
      this.feedbackShelfComp.gain.cancelScheduledValues(now);
      this.feedbackShelfComp.gain.setValueAtTime(-safeBassDb, now);
      this.feedbackResonanceComp.gain.cancelScheduledValues(now);
      this.feedbackResonanceComp.gain.setValueAtTime(-Math.max(0, Math.min(12, this.settings.hpfResonanceDb ?? 0)), now);
      this.lpf.frequency.cancelScheduledValues(now);
      this.lpf.frequency.setValueAtTime(20000, now);
    } catch { /* ok */ }

    // 4. Fast but smooth return ramp — 20 ms cuts audible tail almost
    //    instantly without the click of an instant value change.
    try {
      const g = this.return_.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(0, now + 0.02);
    } catch { /* ok */ }

    // 5. Mute the bus input AND kill the echo/spring internal feedback so
    //    the delay buffers drain rather than recirculate. Input mute alone
    //    isn't enough — at `intensity=0.62` with `rate=300 ms`, the buffer
    //    only loses ~4 dB per loop, so 1 s of tail survives at ~-13 dB
    //    and becomes audible the moment the user re-enables the bus.
    //
    //    `_draining` flag suppresses echo/spring writes from setSettings
    //    during the 2 s drain window — otherwise the mirror effect's writes
    //    (triggered by store changes, including the store.setDubBus({
    //    enabled:false}) that usually accompanies panic) would restore the
    //    user's intensity values mid-drain and stomp the zero.
    try {
      const ig = this.input.gain;
      ig.cancelScheduledValues(now);
      ig.setValueAtTime(ig.value, now);
      ig.linearRampToValueAtTime(0, now + 0.02);
    } catch { /* ok */ }
    this._draining = true;
    try {
      // Instant zero — setIntensity() ramps over 100 ms and lets the
      // delay line keep recirculating during the ramp, which is the
      // "echo lingers forever" tail users hit during live panic.
      this.echo.setIntensityInstant(0);
      this._setSpringWet(0);
    } catch (err) { console.warn('[DubPanic] echo/spring zero failed:', err); }
    const drainTimer = setTimeout(() => {
      this.throwTimers.delete(drainTimer);
      if (this._disposed) return;
      this._draining = false;
      // Restore from the CURRENT settings (not a closure snapshot) so any
      // knob tweaks the user made during the drain window are honored.
      try {
        this.echo.setIntensity(this.settings.echoIntensity);
        this._setSpringWet(this.settings.springWet);
        // Panic cleared any tape throw that held the plate back.
        if (this.plateSend) this._setColourStageGain(this.plateSend.gain, this._plateMixTarget(), 0.03);
      } catch { /* ok */ }
      // ...and re-converge `enabled` with the desired state, which is the
      // one thing panic above left behind. `settings` mirrors the store, so
      // this reads the performer's actual intent rather than a guess.
      //
      // The old comment here said to let the caller's `setDubBus({enabled:
      // false})` flow through instead. That only holds for the KILL button,
      // which writes the store: an emergency panic for runaway feedback has
      // no such caller, so it muted the engine while the store still said
      // enabled, and nothing ever pushed the store's value back — the bus
      // stayed dead with the panel reading ON, and no knob did anything.
      // Measured 2026-10-02: engine enabled=false, inputGain 0, returnRms 0
      // while the master chain carried signal. Enabling again was a no-op
      // because the store's value never changed, so the mirror never pushed.
      //
      // Running it through setSettings takes the full enable path — input
      // gain ramp, generated-synth un-silencing, the disabled warning reset —
      // rather than poking `enabled` and leaving the bus half-open.
      try {
        this.setSettings({ enabled: this.settings.enabled });
      } catch { /* ok */ }
    }, DubBus.DRAIN_MS);
    this.throwTimers.add(drainTimer);

    // 6. Flip the engine's enabled flag. Intentionally do NOT write to
    //    `this.settings.enabled` — that's the "desired state" mirror
    //    of the store, and pre-writing it would make the store's mirror
    //    effect short-circuit via the equality check in setSettings
    //    when it later pushes the same value. The KILL button's
    //    `store.setDubBus({enabled:false})` does flow through normally and
    //    lands in settings.enabled; a panic with no store write (runaway
    //    feedback) leaves it true, and the drain timer re-converges the
    //    engine with it when the window closes.
    // Generated synths keep sounding on their own. Panic cancelled every
    // timer, tap and feedback path but never told the siren to stop, so a
    // siren left holding kept going and disabling the bus only HID it by
    // cutting its input. Reported 2026-09-18 as "a siren is stuck".
    this.silenceGeneratedSynths();

    // An audition in flight owns five colour gains and holds the values to
    // restore. Panic resets those gains itself, so a snapshot left standing
    // would hand back pre-panic levels the moment the button came up.
    this.endAudition();

    const wasEnabled = this.enabled;
    this.enabled = false;
    if (wasEnabled) {
      console.log('[DubBus] PANIC — bus flushed, internal buffers draining (2s).');
    }
  }

  /**
   * Sweep the bus LPF from open (20 kHz) down to `targetHz` over `durationSec`,
   * then back up over the same duration when released. Gives the classic
   * "filter drop" muffle-then-open move.
   */
  filterDrop(targetHz = 300, downSec = 0.4, upSec = 0.6): () => void {
    if (!this.enabled) return () => {};
    const now = this.context.currentTime;
    const f = this.lpf.frequency;
    try {
      f.cancelScheduledValues(now);
      f.setValueAtTime(f.value, now);
      // Exponential ramp sounds natural across the audible range.
      f.exponentialRampToValueAtTime(Math.max(40, targetHz), now + downSec);
    } catch { /* ok */ }
    const key = 'filterdrop';
    return this._scheduleExclusiveRelease(key, () => {
      const release = this.context.currentTime;
      try {
        f.cancelScheduledValues(release);
        f.setValueAtTime(f.value, release);
        f.exponentialRampToValueAtTime(20000, release + upSec);
      } catch { /* ok */ }
    });
  }

  // ─── Bus audition — a solo button for the send ─────────────────────────

  /**
   * How long an audition takes to come in or go out. Long enough not to click,
   * short enough that the ear holds what it just heard alongside what it hears
   * now — which is the whole point of pressing it.
   */
  private static readonly AUDITION_RAMP_SEC = 0.04;

  /** Which colour gains are held down, and where to put them back. */
  private _audition = new AuditionHold();

  get auditioning(): boolean {
    return this._audition.active;
  }

  /**
   * Momentarily drop the PARALLEL colour stages, leaving the core wet chain.
   *
   * X6, raised 2026-09-17 while writing test instructions that began "first
   * switch off Perry" — which is a smell. Hearing what a gesture is doing
   * should not cost the user their voicing. This is standard desk behaviour:
   * solo the send to hear what you are actually sending.
   *
   * Out: plate, ring mod, lo-fi, the phaser/comb sweep, and the external
   * feedback loop. In: echo, spring, sidechain, glue and EQ — the chain that
   * carries the gesture itself.
   *
   * It touches GAINS only. In particular it never writes `characterPreset`,
   * which would flip the preset to 'custom' and silently destroy the user's
   * voicing (see dubBusCharacterCoherence.test.ts), and it never writes
   * `settings`, so the restore has something true to restore to.
   *
   * **Never automatic.** The engine must not decide to switch colour off
   * because a gesture is hard to pick out — Perry's wash is Perry working, and
   * an engineer chooses it on purpose. Safety stays automatic and
   * persona-independent; musical masking stays the user's call.
   *
   * Returns a releaser. Calling twice is harmless: the second call returns a
   * releaser for the audition already in progress rather than snapshotting the
   * ducked values as if they were the user's.
   */
  beginAudition(): (() => void) | null {
    // Null, not a no-op releaser.
    //
    // This returned `() => {}` — truthy — so the caller treated a bus that
    // could not act as success, lit the button and changed nothing. Reported
    // twice as "the audition button seems dead": it looked engaged and was
    // not. A caller that gets null can arm the bus and try again, or say why.
    if (!this.enabled) return null;

    const started = this._audition.begin([
      this.plateSend?.gain,        // plate — null when plateStage is 'off'
      this.ringModSend.gain,       // ring modulator
      this.lofiSend.gain,          // lo-fi / voltage starve
      this.sweepOutput.gain,       // phaser / comb sweep, whichever is selected
      this.extFeedbackGain.gain,   // external feedback loop
    ], this.context.currentTime, DubBus.AUDITION_RAMP_SEC);

    // The sweep is ducked for the audition, so the main path plays whole.
    if (started) this._rampSweepDry(1);

    // Already auditioning — hand back a releaser for THAT one rather than
    // snapshotting the ducked values as if they were the user's.
    if (!started) return () => { this.endAudition(); };

    // Nothing engaged to duck is also not an audition.
    //
    // The stages this solos away are the PARALLEL colour: plate, ring mod,
    // lo-fi, the sweep and the external feedback loop. Under a preset that
    // uses little of that — `tubby` engages only the plate — pressing the
    // button changes almost nothing, and it said nothing about that either.
    // Better to report it than to pretend.
    if (this._audition.duckedCount === 0) {
      this.endAudition();
      console.log('[DubBus] audition: no colour stage is engaged — nothing to solo away');
      return null;
    }

    // The lo-fi bypass is the other half of a crossfade, not a stage of its
    // own: dropping the send without opening the bypass would mute that path
    // rather than clear it.
    this._rampLofiBypassForAudition(true);

    console.log('[DubBus] audition ON — colour stages ducked, core wet chain audible');
    return () => { this.endAudition(); };
  }

  /**
   * Hand the colour back.
   *
   * Restores the snapshot rather than re-reading `settings`, so a stage the
   * user had part-way down comes back part-way down and not at whatever the
   * preset nominally says.
   */
  endAudition(): void {
    if (!this._audition.active) return;
    this._audition.end(this.context.currentTime, DubBus.AUDITION_RAMP_SEC);
    // The main path takes its share of the sweep mix back.
    this._rampSweepDry(sweepMix(this._sweepAmountNow).dry);
    this._rampLofiBypassForAudition(false);
    console.log('[DubBus] audition OFF — colour restored');
  }

  /**
   * Write a colour stage's gain, honouring an audition in progress.
   *
   * While auditioning, the live gain belongs to the audition — writing the
   * user's new value there would undo the duck, and the restore afterwards
   * would then hand back the value from BEFORE their change. So the change
   * goes into the snapshot instead: the stage stays ducked, and comes back at
   * what the user asked for. Same intent-versus-reality separation the dub
   * sends use.
   */
  /**
   * Set the liquid sweep's amount: the branch's and the main path's shares of
   * an equal-power mix (sweepLevel.ts), so the sweep colours without adding
   * level. Every writer (settings, the sweep move and its release) goes
   * through here. While auditioning, the branch stays ducked (its new share
   * is noted for the restore) and the main path stays whole.
   */
  private _setSweepAmount(amount: number, timeConstant: number): void {
    this._sweepAmountNow = Math.max(0, Math.min(1, amount));
    const mix = sweepMix(this._sweepAmountNow);
    this._setColourStageGain(this.sweepOutput.gain, mix.wet, timeConstant);
    if (this._audition.active) return;
    const now = this.context.currentTime;
    this.sweepDry.gain.cancelScheduledValues(now);
    this.sweepDry.gain.setTargetAtTime(mix.dry, now, timeConstant);
  }

  /** The active sweep engine at its unity gain for its feedback; the other off. */
  private _applySweepBranchGains(m: DubBusSettings, now: number): void {
    const isPhaser = m.sweepMode === 'phaser';
    this._settle(this.combOutput.gain, isPhaser ? 0 : sweepBranchNorm('comb', Math.min(0.85, m.sweepFeedback ?? 0)), now, 0.01);
    this._settle(this.phaserOutput.gain, isPhaser ? sweepBranchNorm('phaser', m.phaserFeedback ?? 0) : 0, now, 0.01);
  }

  private _setColourStageGain(param: AudioParam, value: number, timeConstant: number): void {
    if (this._audition.noteChange(param, value)) return;
    param.setTargetAtTime(value, this.context.currentTime, timeConstant);
  }

  private _rampSweepDry(target: number): void {
    const now = this.context.currentTime;
    try {
      this.sweepDry.gain.cancelScheduledValues(now);
      this.sweepDry.gain.setValueAtTime(this.sweepDry.gain.value, now);
      this.sweepDry.gain.linearRampToValueAtTime(target, now + DubBus.AUDITION_RAMP_SEC);
    } catch { /* ok */ }
  }

  private _rampLofiBypassForAudition(auditioning: boolean): void {
    const param = this.lofiBypass.gain;
    const target = auditioning ? 1 : (this.settings.lofiEnabled ? 0 : 1);
    const now = this.context.currentTime;
    try {
      param.cancelScheduledValues(now);
      param.setValueAtTime(param.value, now);
      param.linearRampToValueAtTime(target, now + DubBus.AUDITION_RAMP_SEC);
    } catch { /* ok */ }
  }

  /**
   * Put the bus LPF at `hz` now, gliding over `glideSec`.
   *
   * The counterpart to `filterDrop`, which schedules a whole down-then-up
   * shape of its own. This one sets a single position, so something outside
   * can trace the shape instead — a gesture whose length the player decides
   * as they hold it, which no pre-scheduled ramp can express.
   *
   * The glide is short and deliberate: stepping a filter frequency without one
   * is the zipper noise every knob implementation learns about once.
   */
  setLpfCutoffNow(hz: number, glideSec = 0.03): void {
    if (!this.enabled) return;
    const target = Math.max(40, Math.min(20000, hz));
    const f = this.lpf.frequency;
    const now = this.context.currentTime;
    try {
      f.cancelScheduledValues(now);
      f.setValueAtTime(f.value, now);
      f.exponentialRampToValueAtTime(target, now + Math.max(0.001, glideSec));
    } catch { /* ok */ }
  }

  /**
   * startHpfRise — Tubby's "Big Knob" gesture: sweep the HPF UP through
   * Altec positions to peakHz, hold, then sweep back to the original position.
   *
   * In stepped mode the frequency snaps to Altec positions at each interval;
   * in continuous mode it ramps smoothly. The resonance node tracks along so
   * the Altec hump follows every position change.
   *
   * Returns a dispose fn that cancels pending timers and snaps back to the
   * user's current hpfCutoff (used when the hold is released early).
   */
  startHpfRise(peakHz = 2000, holdMs = 1000): () => void {
    if (!this.enabled) return () => {};

    const originHz = this.settings.hpfStepped
      ? snapToAltecStep(this.settings.hpfCutoff)
      : this.settings.hpfCutoff;
    const targetHz = this.settings.hpfStepped
      ? snapToAltecStep(peakHz)
      : peakHz;

    const timers: ReturnType<typeof setTimeout>[] = [];

    const setHpf = (hz: number) => {
      const now = this.context.currentTime;
      rampBiquadParam(this.hpf.frequency, hz, now);
      rampBiquadParam(this.hpf2.frequency, hz, now);
      rampBiquadParam(this.hpf3.frequency, hz, now);
      rampBiquadParam(this.hpfResonance.frequency, hz, now);
      rampBiquadParam(this.masterHpf.frequency, masterHpfHzFor(hz, originHz), now);  // full-mix HPF, only above the knob's setting
      // Every step of the Altec climb, so the slider does the sweep with it
      // rather than sitting still while the whole mix filters.
      this.announce('dub.hpfCutoff', hpfHzToNormalized(hz));
    };

    if (this.settings.hpfStepped) {
      // Step up through Altec positions at 80 ms intervals — the rhythmic
      // click pattern that is Tubby's signature filter sweep sound.
      const steps = ([...ALTEC_HPF_STEPS] as number[]).filter(s => s > originHz && s <= targetHz);
      steps.forEach((hz, i) => {
        const t = setTimeout(() => {
          timers.splice(timers.indexOf(t), 1);
          setHpf(hz);
        }, (i + 1) * 80);
        timers.push(t);
      });
      // At peak: briefly boost the resonance gain for extra Altec character —
      // the T-network rings more audibly at the top of the sweep.
      const riseMs = (steps.length + 1) * 80;
      const peakResonanceTimer = setTimeout(() => {
        timers.splice(timers.indexOf(peakResonanceTimer), 1);
        const n = this.context.currentTime;
        const baseDb = this.settings.hpfResonanceDb ?? 0;
        rampBiquadParam(this.hpfResonance.gain, baseDb + 2.5, n, 0.06);
        // Decay back to base after holdMs
        const decayTimer = setTimeout(() => {
          timers.splice(timers.indexOf(decayTimer), 1);
          rampBiquadParam(this.hpfResonance.gain, baseDb, this.context.currentTime, 0.15);
        }, holdMs);
        timers.push(decayTimer);
      }, riseMs);
      timers.push(peakResonanceTimer);

      const downSteps = [...steps].reverse();
      downSteps.push(originHz);
      downSteps.forEach((hz, i) => {
        const t = setTimeout(() => {
          timers.splice(timers.indexOf(t), 1);
          setHpf(hz);
        }, riseMs + holdMs + (i + 1) * 80);
        timers.push(t);
      });
    } else {
      // Continuous mode: smooth ramp up over 400ms, hold, ramp back.
      const now = this.context.currentTime;
      const baseDb = this.settings.hpfResonanceDb ?? 0;
      rampBiquadParam(this.hpf.frequency, targetHz, now, 0.4);
      rampBiquadParam(this.hpf2.frequency, targetHz, now, 0.4);
      rampBiquadParam(this.hpf3.frequency, targetHz, now, 0.4);
      rampBiquadParam(this.hpfResonance.frequency, targetHz, now, 0.4);
      rampBiquadParam(this.masterHpf.frequency, masterHpfHzFor(targetHz, originHz), now, 0.4);
      // Resonance gain boost at peak — same as stepped mode.
      const peakTimer = setTimeout(() => {
        timers.splice(timers.indexOf(peakTimer), 1);
        rampBiquadParam(this.hpfResonance.gain, baseDb + 2.5, this.context.currentTime, 0.06);
      }, 400);
      timers.push(peakTimer);
      const restoreTimer = setTimeout(() => {
        timers.splice(timers.indexOf(restoreTimer), 1);
        const n = this.context.currentTime;
        rampBiquadParam(this.hpf.frequency, originHz, n, 0.6);
        rampBiquadParam(this.hpf2.frequency, originHz, n, 0.6);
        rampBiquadParam(this.hpf3.frequency, originHz, n, 0.6);
        rampBiquadParam(this.hpfResonance.frequency, originHz, n, 0.6);
        rampBiquadParam(this.masterHpf.frequency, masterHpfHzFor(originHz, originHz), n, 0.6);
        rampBiquadParam(this.hpfResonance.gain, baseDb, n, 0.15);
      }, 400 + holdMs);
      timers.push(restoreTimer);
    }

    return () => {
      for (const t of timers) clearTimeout(t);
      timers.length = 0;
      setHpf(originHz);
    };
  }

  /** Update the dub bus settings (enable, gains, delay params). */
  /**
   * What one settings write actually costs, and how often one arrives.
   *
   * "when i pull these sliders audio crackles thats not good for live dubbing"
   * (2026-09-21). The obvious cause — stepped `AudioParam.value =` writes —
   * is not it: every parameter on this path is already ramped, and the bare
   * writes the ledger pointed at are constructor-time, before audio flows.
   *
   * The other way a slider crackles is main-thread contention: a settings
   * write walks about a hundred parameters, and the BUS tab's sliders call
   * straight through on every pointermove. If that runs at pointer rate and
   * costs milliseconds, the audio thread starves and the result is a click
   * that no amount of ramping prevents.
   *
   * So measure it rather than guess again. Read through `get_dub_bus_state`.
   */
  private readonly _settingsMeter = {
    calls: 0,
    totalMs: 0,
    maxMs: 0,
    /** Arrival times of recent writes, for the rate figure. */
    recent: [] as number[],
  };

  /**
   * RMS at each point along the master insert, right now.
   *
   * Read this when the mix has gone quiet and every gain looks right. The
   * first stage whose level collapses is where the audio is being lost; if
   * `insertIn` is already near zero the bus is not the culprit at all and the
   * engine upstream is.
   */
  /**
   * Passive level taps along the master insert.
   *
   * "turning off the bus plays music turning it on silences it again after a
   * bit" (2026-09-21). Every gain on this path reads correct — envelope 1,
   * master volume 0 dB, no channel muted — and the music still disappears,
   * which means the reading that would explain it is one nobody takes: the
   * SIGNAL, not the settings. Three diagnoses have now been argued from gain
   * values alone and none survived contact with a measurement.
   *
   * An AnalyserNode does not alter what passes it, but Chrome processes it
   * every quantum, so each tap joins only while the app sounds (`_tap`).
   * Called once the whole graph exists, since `return_` is built late.
   */
  /**
   * A measuring tap that joins the graph only while the app sounds. Chrome
   * processes every AnalyserNode each quantum, with everything upstream of it,
   * read or not - fifteen of them kept a switched-off bus running in a silent
   * app (measured 2026-10-12). Silent, every probe would read silence anyway.
   */
  private _tap(source: AudioNode, probe: AudioNode, into: Array<() => void> = this._probeUntaps): void {
    let untap: (() => void) | null = null;
    // A sleeping bus is not measured either: each analyser would pull its whole wet chain.
    const sync = () => {
      if (this._returnDetached === !untap) return;
      if (untap) { untap(); untap = null; }
      else untap = tapWhileSounding(() => source.connect(probe), () => source.disconnect(probe));
    };
    sync();
    this._tapSyncs.add(sync);
    into.push(() => { this._tapSyncs.delete(sync); untap?.(); untap = null; });
  }
  private _tapSyncs = new Set<() => void>();
  private _probeUntaps: Array<() => void> = [];
  private _stageUntaps: Array<() => void> = [];
  private _preInsertUntap: (() => void) | null = null;

  private _wireProbeTaps(): void {
    const points: Array<[string, AudioNode | undefined]> = [
      ['insertIn', this.masterToneTrim],
      ['lowSat', this.lowOut],
      ['afterLow', this.lowSum],
      ['preClip', this.masterLowMidDip],
      ['returnAtClip', this.returnTrim],
      ['afterClip', this.masterSafetyClip],
      ['afterWidth', this.masterMerge],
      ['insertOut', this.masterInsertEnvelope],
      // `input` and `return_` already carry analysers (`_inputProbe`,
      // `_returnProbe`); reuse them rather than tapping the same nodes twice.
      ['busInput', undefined],
      ['busReturn', undefined],
    ];
    // A rewire (the sub bed starting) replaces the taps: the old analysers
    // leave the graph instead of staying pulled for the rest of the session.
    this._stageUntaps.forEach((u) => u());
    this._stageUntaps = [];
    this._probeTaps = [];
    for (const [name, node] of points) {
      if (!node) continue;
      const analyser = this.context.createAnalyser();
      analyser.fftSize = 2048;
      this._tap(node, analyser, this._stageUntaps);
      this._probeTaps.push({ name, analyser });
    }
    // The Sub Bass Bed's own output, registered for as long as it runs.
    //
    // Bed was declared inaudible three times over while running correctly and
    // adding measurable signal, and every level probe in the system called it
    // dead because none of them touched it. "Is this thing producing anything"
    // is the whole question a generated layer raises, so the layer gets a tap
    // of its own rather than being inferred from a stage downstream.
    // The analyser is already connected to the bed in `startSubBassBed`; this
    // only registers it so `getMasterInsertLevels` reports it alongside the
    // master stages.
    if (this._subBedTap) {
      this._probeTaps.push({ name: 'subBedOut', analyser: this._subBedTap });
    }
  }

  /** Read the Sub Bass Bed's own output, or 0 when it is not running. */
  getSubBedLevel(): number {
    if (!this._subBedTap) return 0;
    try {
      const buf = new Float32Array(this._subBedTap.fftSize);
      this._subBedTap.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      return Math.round(Math.sqrt(sum / buf.length) * 1e6) / 1e6;
    } catch {
      return -1;
    }
  }

  getMasterInsertLevels(): Record<string, number> {
    const out: Record<string, number> = {};
    const taps = [
      ...this._probeTaps,
      ...(this._inputProbe ? [{ name: 'busInput', analyser: this._inputProbe }] : []),
      ...(this._returnProbe ? [{ name: 'busReturn', analyser: this._returnProbe }] : []),
    ];
    for (const { name, analyser } of taps) {
      try {
        const buf = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        out[name] = Math.round(Math.sqrt(sum / buf.length) * 1e6) / 1e6;
      } catch {
        out[name] = -1;   // tap unavailable, which is itself worth seeing
      }
    }
    return out;
  }

  /** Cost of the settings path, as measured. Resets the window it reports. */
  getSettingsMeter(): { calls: number; totalMs: number; maxMs: number; avgMs: number; peakPerSecond: number } {
    const m = this._settingsMeter;
    const now = performance.now();
    // Highest number of writes seen inside any one-second window that is still
    // in the buffer — an average over a drag would hide the burst.
    let peak = 0;
    for (let i = 0; i < m.recent.length; i++) {
      let n = 0;
      for (let j = i; j < m.recent.length && m.recent[j] - m.recent[i] < 1000; j++) n++;
      if (n > peak) peak = n;
    }
    const out = {
      calls: m.calls,
      totalMs: Math.round(m.totalMs * 100) / 100,
      maxMs: Math.round(m.maxMs * 100) / 100,
      avgMs: m.calls ? Math.round((m.totalMs / m.calls) * 1000) / 1000 : 0,
      peakPerSecond: peak,
    };
    m.calls = 0; m.totalMs = 0; m.maxMs = 0;
    m.recent = m.recent.filter((t) => now - t < 1000);
    return out;
  }

  setSettings(settings: Partial<DubBusSettings>): void {
    const _t0 = performance.now();
    try {
      this._applySettings(settings);
    } finally {
      const dt = performance.now() - _t0;
      const m = this._settingsMeter;
      m.calls++;
      m.totalMs += dt;
      if (dt > m.maxMs) m.maxMs = dt;
      m.recent.push(_t0);
      if (m.recent.length > 600) m.recent.splice(0, m.recent.length - 600);
    }
  }

  private _applySettings(settings: Partial<DubBusSettings>): void {
    // Short-circuit no-op writes. PadGrid + DJSamplerPanel mirror this state
    // every time the store's `dubBus` OR the active deck's BPM changes —
    // during a crossfader sweep that's ~60 Hz of identical settings being
    // pushed. Without this guard we'd schedule dozens of AudioParam ramps
    // per second across 6 params for zero audible change.
    // Drop any key a move currently owns, before anything else looks at them.
    //
    // Otherwise a mirror push carrying the store's older values lands on top of
    // a live gesture and reverts it mid-hold — `ringModEnabled: false` while
    // the pad is still down. The move is the authority on its own keys until it
    // releases them.
    if (this._ownedSettingKeys.size > 0) {
      const filtered: Partial<DubBusSettings> = {};
      let dropped = false;
      for (const key of Object.keys(settings) as (keyof DubBusSettings)[]) {
        if (this.isSettingOwned(key)) { dropped = true; continue; }
        (filtered as Record<string, unknown>)[key] = settings[key];
      }
      if (dropped) settings = filtered;
    }

    // Judged against the engine's actual enabled state, so the write that
    // re-converges it after a panic is not mistaken for a mirror re-push.
    const engineEnabled = this._draining ? this.settings.enabled : this.enabled;
    if (!settingsWriteChangesBus(this.settings, settings, engineEnabled)) return;

    const merged: DubBusSettings = { ...this.settings, ...settings };

    /* Character preset transition — log a compact one-liner for support
       triage. Verbose per-biquad diagnostic dumps are no longer needed
       (the 2026-04-29 Tubby crash was fixed by installing a NaN-scrubber
       AudioWorklet on the feedback tap — see _loadFeedbackScrubberWorklet).
       Left as a breadcrumb so future crashes can be correlated with the
       preset pick that triggered them. */
    if (typeof settings.characterPreset === 'string'
        && settings.characterPreset !== this.settings.characterPreset) {
      console.log(`[DubBus] characterPreset: ${this.settings.characterPreset} → ${settings.characterPreset} (fbScrub=${this._feedbackScrubberIsWorklet ? 'worklet' : 'passthrough'} fwdScrub=${this._forwardScrubberIsWorklet ? 'worklet' : 'passthrough'})`);
    }

    // Log every *meaningful* settings write — enable flag, non-zero echo /
    // spring / feedback / return changes. Skips incidental tweaks like
    // tiny returnGain adjustments that happen during live mixing so the
    // console doesn't flood. Suspicious-lingering-noise diagnostics rely
    // on this to show which knob stayed high after the set ended.
    try {
      const flags: string[] = [];
      if (typeof settings.enabled === 'boolean') flags.push(`enabled=${settings.enabled}`);
      if (settings.echoIntensity !== undefined) flags.push(`echoIntensity=${settings.echoIntensity.toFixed(2)}`);
      if (settings.echoWet !== undefined) flags.push(`echoWet=${settings.echoWet.toFixed(2)}`);
      if (settings.springWet !== undefined) flags.push(`springWet=${settings.springWet.toFixed(2)}`);
      if (settings.returnGain !== undefined) flags.push(`returnGain=${settings.returnGain.toFixed(2)}`);
      if (settings.sidechainAmount !== undefined) flags.push(`sidechain=${settings.sidechainAmount.toFixed(2)}`);
      if (settings.hpfCutoff !== undefined) flags.push(`hpfCutoff=${Math.round(settings.hpfCutoff)}Hz`);
      if (flags.length > 0) {
        console.log(`[DubBus] setSettings ${flags.join(' ')} _draining=${this._draining}`);
      }
    } catch { /* logging never breaks the setter */ }
    this.settings = merged;
    if (settings.sidechainSource !== undefined || settings.sidechainChannelIndex !== undefined) {
      this._sidechainRouter.apply(merged.sidechainSource, merged.sidechainChannelIndex);
    }
    if (typeof settings.enabled === 'boolean') {
      // Turning the bus off must STOP what it is generating, not just
      // disconnect it. Cutting the input leaves the synth running, which is
      // how a siren survived the bus being switched off.
      if (!settings.enabled) this.silenceGeneratedSynths();
      this.enabled = settings.enabled;
      // Load the song's chip now, so the first sound already comes from it.
      if (settings.enabled) this._chipSynths();
      this._syncReturnAttached();
      // A song analysed while the bus was off gets its auto EQ now.
      if (settings.enabled) this._applyReadyAnalysis();
      // The master insert follows the bus, and only the bus. Re-derived here
      // rather than by whichever view happens to be mounted — see
      // `registerMasterInsertPoint` for why that ownership moved.
      this._syncMasterInsertToEnabled();
      // Post-master vinyl chain follows the bus. Off means off — see
      // _applyVinylLevel(); the JA slider is unreachable while disabled.
      this._applyVinylLevel();
      // Reset "bus disabled" warn latch so the user gets a fresh warning if
      // they later toggle back off without re-enabling — helpful during
      // soundcheck when knobs move around.
      if (settings.enabled) this._warnedBusDisabled = false;
      // SID make-up boost: when the dub bus goes live in SID mode the SID's
      // dry signal can sit much quieter than the wet effects chain. Ramp
      // the SID master up by _sidBoostAmount on enable, back to unity on
      // disable. Handler is installed by NativeEngineRouting on SID init.
      if (this._sidBoostHandler && this._sidMode) {
        try {
          this._sidBoostHandler(settings.enabled ? this._sidBoostAmount : 1);
        } catch { /* ok */ }
      }
      // Gate the pink-noise source level alongside the bus return. Pure
      // silence when disabled — no rogue noise floor, no wasted CPU
      // feeding inaudible samples through the whole chain.
      try {
        // Gig fix: keep the pink-noise floor at zero at all times. See the
        // constructor note — the -55 dBFS floor was compounding through the
        // echo/spring feedback loop into audible white noise the instant
        // the user opened the drumpad view with a persisted enabled bus.
        const t = this.context.currentTime;
        this.noiseGain.gain.cancelScheduledValues(t);
        this.noiseGain.gain.setValueAtTime(0, t);
      } catch { /* ok */ }
      // Pre-warm reverseCapture on initial enable (the drain-cancel path
      // above handles re-enable, but a cold first-enable also needs this
      // so Reverse/Backward work immediately on the first send open).
      if (settings.enabled && !this._draining) {
        void this._ensureReverseCapture().catch(() => { /* worklet optional */ });
      }

      // Restore the bus input gain when re-enabling. dubPanic() mutes it
      // to 0 to drain the echo — re-enable needs to open the gate back up
      // or the bus would accept audio but produce nothing audible from new
      // throws because no signal reaches the echo/spring chain.
      if (settings.enabled) {
        try {
          const t = this.context.currentTime;
          const ig = this.input.gain;
          ig.cancelScheduledValues(t);
          ig.setValueAtTime(ig.value, t);
          ig.linearRampToValueAtTime(1, t + 0.02);
        } catch { /* ok */ }
        // If the user re-enables mid-drain, cancel the drain and apply
        // live echo/spring settings immediately. Otherwise the bus would
        // run "mostly dry" for the remainder of the 2 s drain window —
        // confusing when the user just clicked Enabled expecting full bus.
        if (this._draining) {
          this._draining = false;
          try {
            this.echo.setIntensity(merged.echoIntensity);
            this._setSpringWet(merged.springWet);
          } catch { /* ok */ }
        }
        // Pre-warm the reverse-capture ring so the FIRST reverseEcho /
        // backwardReverb fire has audio to reverse. The worklet captures
        // audio continuously, but the ring is empty for ~1 s after the
        // worklet boots. Without this kick, the first fire hits the
        // `if (!frames)` abort path and produces silence (sweep Δpk
        // 0.006 vs 0.103 on subsequent fires — 2026-04-20 run).
        // Also called on the initial-enable path (below the drain-cancel block).
        void this._ensureReverseCapture().catch(() => { /* worklet optional */ });
      } else {
        // Disabling: truly silence the bus. return_.gain alone isn't enough
        // because echo feedback + spring keep looping on stale content, and
        // any future re-enable (or a drain bug) would leak that stale tail.
        // Close input → no new signal enters. Zero echo intensity + spring
        // wet → feedback loops decay naturally. Return gain handled below.
        try {
          const t = this.context.currentTime;
          const ig = this.input.gain;
          ig.cancelScheduledValues(t);
          ig.setValueAtTime(ig.value, t);
          ig.linearRampToValueAtTime(0, t + 0.04);
        } catch { /* ok */ }
        try { this.echo.setIntensity(0); } catch { /* ok */ }
        try { this._setSpringWet(0); } catch { /* ok */ }
      }
    }
    const now = this.context.currentTime;
    // Stepped mode: snap HPF cutoff to the nearest Altec position before
    // writing. Keeps the "Big Knob" staccato character on presets + user
    // drags alike. Continuous mode passes the raw value through.
    const hpfFreq = merged.hpfStepped ? snapToAltecStep(merged.hpfCutoff) : merged.hpfCutoff;
    rampBiquadParam(this.hpf.frequency, hpfFreq, now);
    rampBiquadParam(this.hpf2.frequency, hpfFreq, now);
    rampBiquadParam(this.hpf3.frequency, hpfFreq, now);
    // Resonance node tracks the same frequency so the peak follows the sweep.
    rampBiquadParam(this.hpfResonance.frequency, hpfFreq, now);
    rampBiquadParam(this.hpfResonance.gain, merged.hpfResonanceDb ?? 0, now);
    // The knob's steady value filters the bus only; the full mix rests
    // transparent at any setting (a Rise move sweeps it above the setting).
    rampBiquadParam(this.masterHpf.frequency, masterHpfHzFor(hpfFreq, hpfFreq), now);
    // Guard: skip return_.gain write when a mute hold is active (swap
    // or warmup). A re-entrant setSettings call (PadGrid mirror, DJ sync)
    // would insert a setTargetAtTime event that defeats the warmup hold,
    // letting the spring burst through to master. Queue the settings so
    // the hold-release callback can replay them.
    if (this._muteHoldActive) {
      this._pendingPostHoldSettings = merged;
    } else {
      // _settle, not a bare setTargetAtTime: a ramp scheduled earlier for a
      // later time (a swap's or a chain-order splice's restore, scheduled at
      // boot while the audio clock was still frozen) outlived it and pinned
      // the return at 0 - the bus enabled, fed and silent after every reload
      // ("i still hear almost none of the dub moves", 2026-09-30).
      this._settle(this.return_.gain, this.enabled ? merged.returnGain : 0, now, 0.02);
    }
    // ── Echo engine swap ──────────────────────────────────────────────────
    // When echoEngine changes (character preset or manual selection), tear
    // down the old effect and install the new one in the same graph position.
    // Detect an upcoming preset transition so we can defer the spring param
    // writes into the swap callback (after return_ is at 0).
    const incomingPreset = settings.characterPreset;
    const presetTransitioning =
      typeof incomingPreset === 'string' &&
      incomingPreset !== 'custom' &&
      incomingPreset !== this._lastAppliedPreset;
    const engineChanging = !!(settings.echoEngine && settings.echoEngine !== this._currentEchoEngine);

    if (engineChanging) {
      this._swapEchoEngine(
        merged,
        presetTransitioning ? (incomingPreset as Exclude<typeof incomingPreset, 'custom'>) : undefined,
      );
    }
    // Suppress echo/spring writes while panic is draining the delay lines.
    // The drain restore timer applies the user's settings at the end of the
    // 2 s window. Without this guard, mirror-effect writes during drain
    // would restore intensity mid-flight and leave residual echo on re-enable.
    // Also suppress when bus is disabled — the enable-flag handler already
    // zeroed these; re-writing merged.* here would revive the feedback loop
    // on a disabled bus, defeating the whole point of the disable path.
    if (!this._draining && this.enabled) {
      // Through the target, or a settings write mid-throw brings the spring back over the repeats.
      this._setSpringWet(this._springWetTarget(merged.springWet));
      // Keep a running throw boost: a settings write mid-throw used to drop the
      // tail back to the knob value.
      this.echo.setIntensity(this._echoIntensityTarget(merged.echoIntensity));
      this.echo.wet = this._echoWetTarget(merged.echoWet);
      if (this.tapeThrows > 0) this._setSpringWet(this._springWetTarget(merged.springWet));
    }
    this.echo.setRate(merged.echoRateMs);
    // Route mode to the correct engine: SpaceEcho uses echoMode (1-12),
    // RE-201 uses re201DelayMode (0-10). Both go through setMode() on the adapter.
    if (merged.echoEngine === 're201' && merged.re201DelayMode !== undefined) {
      try { this.echo.setMode(merged.re201DelayMode); } catch { /* ok */ }
    } else if (merged.echoMode !== undefined) {
      try { this.echo.setMode(merged.echoMode); } catch { /* ok */ }
    }
    // Sidechain depth maps to compressor threshold — more duck = lower threshold.
    // 0 → -6 dB threshold (barely compresses), 1 → -36 dB (heavy pumping).
    // Skip during an echo swap — the swap sets threshold to 0dB during the
    // transition and schedules its own restoration. Writing here would
    // override that protection.
    if (!engineChanging && !this._muteHoldActive) {
      const threshold = sidechainThresholdDb(merged.sidechainAmount);
      this._settle(this.sidechain.threshold, threshold, now, 0.05);
    }
    // Each compressor's make-up gain follows its settings; so does its trim.
    this._settle(this.sidechainTrim.gain, this._sidechainTrimFor(merged), now, 0.05);
    this._settle(this.glueTrim.gain, this._glueTrimFor(merged), now, 0.05);

    // Glue compressor bypass — Scientist mode. The research quotes him:
    // "If you want to see a goddamn monster come out of me, try mastering
    // a song with compression." When bypassed, set ratio to 1:1 (unity)
    // and threshold to 0 dB so the compressor passes everything untouched.
    if (!this._muteHoldActive) {
      if (merged.glueBypass) {
        this.glue.ratio.setTargetAtTime(1, now, 0.05);
        this.glue.threshold.setTargetAtTime(0, now, 0.05);
      } else {
        this.glue.ratio.setTargetAtTime(GLUE_RATIO, now, 0.05);
        this.glue.threshold.setTargetAtTime(GLUE_THRESHOLD_DB, now, 0.05);
      }
    }

    // ── Coloring params (research doc §3) ───────────────────────────────
    // All smoothed via setTargetAtTime so mid-gig knob twitches don't click.
    // Bass shelf gain is clamped to ±12 dB — the shelf sits INSIDE the echo
    // feedback loop, so extreme boosts (+18 dB = 8× linear) cause runaway
    // that overflows to NaN and permanently kills the audio graph.
    const safeBassGain = Math.max(-12, Math.min(12, merged.bassShelfGainDb));
    rampBiquadParam(this.bassShelf.frequency, merged.bassShelfFreqHz, now);
    rampBiquadParam(this.bassShelf.Q, merged.bassShelfQ, now);
    rampBiquadParam(this.bassShelf.gain, safeBassGain, now);
    // Mirror compensating cut in feedback path — negated gain, same freq/Q
    rampBiquadParam(this.feedbackShelfComp.frequency, merged.bassShelfFreqHz, now);
    rampBiquadParam(this.feedbackShelfComp.Q, merged.bassShelfQ, now);
    rampBiquadParam(this.feedbackShelfComp.gain, -safeBassGain, now);
    // Mirror the Altec resonance peak as a cut in the feedback path so the
    // round trip stays unity no matter how the hump is dialled.
    {
      const resDb = Math.max(0, Math.min(12, merged.hpfResonanceDb ?? 0));
      rampBiquadParam(this.feedbackResonanceComp.frequency, this.hpfResonance.frequency.value, now);
      rampBiquadParam(this.feedbackResonanceComp.Q, this.hpfResonance.Q.value, now);
      rampBiquadParam(this.feedbackResonanceComp.gain, -resDb, now);
    }
    rampBiquadParam(this.extFeedbackShelfComp.frequency, merged.bassShelfFreqHz, now);
    rampBiquadParam(this.extFeedbackShelfComp.Q, merged.bassShelfQ, now);
    rampBiquadParam(this.extFeedbackShelfComp.gain, -safeBassGain, now);
    rampBiquadParam(this.midScoop.frequency, merged.midScoopFreqHz, now);
    rampBiquadParam(this.midScoop.Q, merged.midScoopQ, now);
    rampBiquadParam(this.midScoop.gain, merged.midScoopGainDb, now);
    this._applyStereoWidth(merged.stereoWidth);
    // Master-insert TONE EQ — drives the whole mix (dry + wet) when wired.
    // Gain writes are gated so a disabled bus stays transparent on master.
    this._applyMasterInsertTone(merged);
    // Liquid sweep params — clamp + smooth. sweepAmount=0 fully silences
    // the branch, and unlinks its LFO from the delay so neither is computed.
    //
    // Gated on ownership. Dropping the key from `settings` above is NOT enough:
    // `merged` falls back to `this.settings`, and a move that writes the
    // AudioParam without also updating the settings mirror leaves the stale
    // resting value there — so every settings write recomputed the gain from
    // 0 and muted a sweep that was holding perfectly well. That is the Liquid
    // bug of 2026-10-01: branch passing 0.126 RMS, `sweepOutput.gain` 0.
    if (!this.isSettingOwned('sweepAmount')) {
      const sweepAmt = Math.max(0, Math.min(1, merged.sweepAmount));
      this._setSweepAmount(sweepAmt, 0.02);
      this.sweepLink.set(sweepAmt > 0);
    }
    const sweepRate = Math.max(0.05, Math.min(5, merged.sweepRateHz));
    this._settle(this.sweepLfo.frequency, sweepRate, now, 0.02);
    const sweepDepthSec = Math.max(0, Math.min(9, merged.sweepDepthMs)) / 1000;
    this._settle(this.sweepLfoGain.gain, sweepDepthSec, now, 0.02);
    const sweepFb = Math.max(0, Math.min(0.85, merged.sweepFeedback));
    this._settle(this.sweepFeedback.gain, sweepFb, now, 0.02);
    this._applySweepBranchGains(merged, now);
    // Tape sat mode crossfade — both gates ramp over 60ms so switching
    // mid-gig doesn't click. Same time constant intentional: gains sum
    // near 1 during the overlap which is fine (quiet crossfade dip is
    // inaudible on dub tails). 'tape15ips' shares the single-path gate
    // but rebuilds the WaveShaper curve with a heavier drive + treble
    // roll-off (see _applyCharacterPreset + the mode-transition block
    // below).
    const wantStack = merged.tapeSatMode === 'stack';
    this._settle(this.tapeSatBypass.gain, wantStack ? 0 : 1, now, 0.03);
    this._settle(this.tapeStackMix.gain, wantStack ? 1 : 0, now, 0.03);
    for (const link of this.stackLinks) link.set(wantStack);

    // In-feedback filter params — all engines implement setFeedbackHpf/Lpf
    // via the DubEchoEngine interface. SpaceEcho and AnotherDelay route to
    // dedicated biquad nodes; RE-201 and RETapeEcho adapt to their native APIs.
    if (merged.echoFeedbackHpfHz !== undefined) {
      try { this.echo.setFeedbackHpf(merged.echoFeedbackHpfHz); } catch { /* ok */ }
    }
    if (merged.echoFeedbackLpfHz !== undefined) {
      try { this.echo.setFeedbackLpf(merged.echoFeedbackLpfHz); } catch { /* ok */ }
    }

    // Plate-stage changes — swap the insert if the type changed, OR
    // update the wet send if only the mix moved. Type change is
    // relatively expensive (WASM teardown + worklet init for the new
    // plate) so we gate on a real transition.
    if (settings.plateStage !== undefined && settings.plateStage !== this._lastPlateStage) {
      this._lastPlateStage = settings.plateStage;
      this.setPlateStage(settings.plateStage);
    }
    if (settings.plateStageMix !== undefined && this.plateSend) {
      this._setColourStageGain(this.plateSend.gain, this._plateMixTarget(settings.plateStageMix), 0.03);
    }
    // Apply the 15ips curve when that mode is selected. Rebuild triggered
    // only on mode transition to avoid hot-path curve allocation.
    if (merged.tapeSatMode !== this._lastTapeMode) {
      this._lastTapeMode = merged.tapeSatMode;
      // Replacing a WaveShaper's curve changes the transfer function between
      // one sample and the next: the output jumps to wherever the new curve
      // maps the current input. A click, straight from the dropdown.
      //
      // The bypass/stack gates around it already crossfade over 30ms, but the
      // curve UNDER them was swapped bare, so `single` <-> `tape15ips` (both on
      // the same gate) had nothing covering it. The identical write inside
      // `_applyCharacterPreset` is safe only because it runs under the warmup
      // mute — this path had no such cover.
      //
      // Duck the saturator's own output, swap in the gap, bring it back.
      const nextCurve = (() => {
        if (merged.tapeSatMode === 'tape15ips') return makeTapeSatCurve(0.7);
        if (merged.tapeSatMode === 'single') {
          const p = this._lastAppliedPreset;
          const drive = p && p !== 'custom' ? (DUB_CHARACTER_PRESETS[p]?.tapeSatDrive ?? 0.35) : 0.35;
          return makeTapeSatCurve(drive);
        }
        return null;
      })();
      if (nextCurve) {
        const DUCK_SEC = 0.008;
        const gate = this.tapeSatBypass.gain;
        const restore = gate.value;
        try {
          gate.cancelScheduledValues(now);
          gate.setValueAtTime(gate.value, now);
          gate.linearRampToValueAtTime(0, now + DUCK_SEC);
        } catch { /* ok */ }
        setTimeout(() => {
          if (this._disposed) return;
          try { this.tapeSat.curve = nextCurve; } catch { /* ok */ }
          const back = this.context.currentTime;
          try {
            gate.cancelScheduledValues(back);
            gate.setValueAtTime(0, back);
            gate.linearRampToValueAtTime(restore, back + DUCK_SEC);
          } catch { /* ok */ }
        }, Math.ceil(DUCK_SEC * 1000) + 2);
      }
    }

    // ─── Return EQ ─────────────────────────────────────────────────────────
    // Skipped on preset transitions — applied after the warmup by
    // _applyCharacterPreset so the resonant peak (Tubby Q=3 +8dB) never
    // activates while spring tail is still flowing through return_.
    if (!presetTransitioning && (settings.returnEqEnabled !== undefined || settings.returnEqFreq !== undefined ||
        settings.returnEqGain !== undefined || settings.returnEqQ !== undefined)) {
      const enabled = merged.returnEqEnabled;
      this.returnEQ.setB2Freq(merged.returnEqFreq);
      this.returnEQ.setB2Gain(enabled ? merged.returnEqGain : 0);
      this.returnEQ.setB2Q(merged.returnEqQ);
    }
    // Advanced bands (MCP/power users)
    if (settings.returnEqB1Freq !== undefined) this.returnEQ.setB1Freq(merged.returnEqB1Freq);
    if (settings.returnEqB1Gain !== undefined) this.returnEQ.setB1Gain(merged.returnEqB1Gain);
    if (settings.returnEqB1Q !== undefined) this.returnEQ.setB1Q(merged.returnEqB1Q);
    if (settings.returnEqB3Freq !== undefined) this.returnEQ.setB3Freq(merged.returnEqB3Freq);
    if (settings.returnEqB3Gain !== undefined) this.returnEQ.setB3Gain(merged.returnEqB3Gain);
    if (settings.returnEqB3Q !== undefined) this.returnEQ.setB3Q(merged.returnEqB3Q);
    if (settings.returnEqB4Freq !== undefined) this.returnEQ.setB4Freq(merged.returnEqB4Freq);
    if (settings.returnEqB4Gain !== undefined) this.returnEQ.setB4Gain(merged.returnEqB4Gain);
    if (settings.returnEqB4Q !== undefined) this.returnEQ.setB4Q(merged.returnEqB4Q);
    if (settings.returnEqHpEnabled !== undefined || settings.returnEqHpFreq !== undefined || settings.returnEqHpQ !== undefined) {
      this.returnEQ.setHP(merged.returnEqHpEnabled, merged.returnEqHpFreq, merged.returnEqHpQ);
    }
    if (settings.returnEqLpEnabled !== undefined || settings.returnEqLpFreq !== undefined || settings.returnEqLpQ !== undefined) {
      this.returnEQ.setLP(merged.returnEqLpEnabled, merged.returnEqLpFreq, merged.returnEqLpQ);
    }

    // ─── Sweep mode (comb vs phaser) ───────────────────────────────────────
    if (settings.sweepMode !== undefined || settings.sweepAmount !== undefined) {
      const amt = Math.max(0, Math.min(1, merged.sweepAmount));
      // Crossfade: one branch at its unity gain (sweepLevel.ts), other at 0
      this._applySweepBranchGains(merged, now);
      // Same ownership gate as above — while a move holds sweepAmount it is the
      // authority on the wet mix, and re-deriving it from the store's resting
      // value is what muted Liquid mid-gesture.
      if (!this.isSettingOwned('sweepAmount')) {
        this._setSweepAmount(amt, 0.02);
        this.sweepLink.set(amt > 0);
      }
    }
    // Phaser params — update even when mode is 'comb' (no harm, WASM just idles)
    if (settings.phaserRate !== undefined) this.phaser.setRate(merged.phaserRate);
    if (settings.phaserDepth !== undefined) this.phaser.setDepth(merged.phaserDepth);
    if (settings.phaserStages !== undefined) this.phaser.setStages(merged.phaserStages);
    if (settings.phaserFeedback !== undefined) {
      this.phaser.setFeedback(merged.phaserFeedback);
      this._applySweepBranchGains(merged, now);
    }

    // ─── Post-echo tape saturation ────────────────────────────────────────
    if (settings.postEchoSatEnabled !== undefined || settings.postEchoSatDrive !== undefined) {
      const enabled = merged.postEchoSatEnabled;
      this._settle(this.postEchoSatBypass.gain, enabled ? 0 : 1, now, 0.01);
      this._settle(this.postEchoSatWet.gain, enabled ? 1 : 0, now, 0.01);
      if (settings.postEchoSatDrive !== undefined
          && merged.postEchoSatDrive !== this._lastPostEchoSatDrive) {
        // Coalesced to the end of the gesture rather than run per event.
        //
        // `makeTapeSatCurve` allocates a 4096-point Float32Array and runs 8192
        // tanh calls, and this fired on EVERY pointer event of the Drive
        // slider: main-thread churn plus a transfer-function step per pixel,
        // each one an instant jump in the output.
        //
        // Quantised to 0.02 so a drag settles on a value instead of rebuilding
        // for changes too small to hear, and deferred so the rebuild happens
        // once the slider stops moving.
        const drive = Math.round(merged.postEchoSatDrive * 50) / 50;
        this._lastPostEchoSatDrive = merged.postEchoSatDrive;
        if (this._postEchoSatCurvePending !== null) clearTimeout(this._postEchoSatCurvePending);
        this._postEchoSatCurvePending = setTimeout(() => {
          this._postEchoSatCurvePending = null;
          if (this._disposed) return;
          try { this.postEchoSat.curve = makeTapeSatCurve(drive); } catch { /* ok */ }
        }, 60);
      }
    }

    // ─── Ring modulator ───────────────────────────────────────────────────
    if (settings.ringModEnabled !== undefined || settings.ringModAmount !== undefined) {
      const amt = merged.ringModEnabled ? merged.ringModAmount : 0;
      this._setColourStageGain(this.ringModSend.gain, amt, 0.02);
    }
    if (settings.ringModFreq !== undefined) this.ringMod.setFrequency(merged.ringModFreq);
    if (settings.ringModWaveform !== undefined) this.ringMod.setWaveform(merged.ringModWaveform);
    if (settings.ringModMix !== undefined) this.ringMod.setMix(merged.ringModMix);

    // ─── Lo-fi / voltage starve ───────────────────────────────────────────
    if (settings.lofiEnabled !== undefined || settings.lofiBits !== undefined) {
      const enabled = merged.lofiEnabled;
      // The bypass is left alone while auditioning — it is held open, and
      // `endAudition` recomputes it from settings, so the new value lands then.
      if (!this.auditioning) this.lofiBypass.gain.setTargetAtTime(enabled ? 0 : 1, now, 0.01);
      this._setColourStageGain(this.lofiSend.gain, enabled ? 1 : 0, 0.01);
      if (settings.lofiBits !== undefined) this.lofi.setCrush(merged.lofiBits);
    }

    // ─── External feedback loop ───────────────────────────────────────────
    // Recomputed when EITHER the fader or the loop's EQ moves: raising the EQ
    // boost lowers the ceiling, so a fader already at the old limit has to come
    // down with it.
    if (settings.extFeedbackGain !== undefined || settings.extFeedbackEqGain !== undefined) {
      const clamped = clampExtFeedback(merged.extFeedbackGain, merged.extFeedbackEqGain);
      this._setColourStageGain(this.extFeedbackGain.gain, clamped, 0.02);
    }
    if (settings.extFeedbackEqFreq !== undefined) {
      this.extFeedbackEq.frequency.setTargetAtTime(merged.extFeedbackEqFreq, now, 0.01);
    }
    if (settings.extFeedbackEqGain !== undefined) {
      this.extFeedbackEq.gain.setTargetAtTime(merged.extFeedbackEqGain, now, 0.01);
    }
    if (settings.extFeedbackEqQ !== undefined) {
      this.extFeedbackEq.Q.setTargetAtTime(merged.extFeedbackEqQ, now, 0.01);
    }

    // ─── Club simulation ──────────────────────────────────────────────────
    if (settings.clubSimEnabled !== undefined || settings.clubSimMix !== undefined) {
      const enabled = merged.clubSimEnabled;
      const mix = enabled ? merged.clubSimMix : 0;
      this.clubDry.gain.setTargetAtTime(enabled ? 1 - mix : 1, now, 0.02);
      this.clubWet.gain.setTargetAtTime(mix, now, 0.02);
      // Make and wire the convolver only while it is used.
      if (enabled && !this._clubConvolverWired) {
        this._wireClubConvolver(merged.clubSimPreset);
      } else if (!enabled && this._clubConvolverWired) {
        // Let the tail finish before cutting the wire.
        //
        // `clubWet` is faded with setTargetAtTime, which approaches zero
        // asymptotically and never actually reaches it, and the disconnects ran
        // in the SAME tick — severing a 2.5s reverb tail at full gain. That is
        // a chop, not a click, and it is why disabling club sim sounded like
        // the audio dropped out.
        //
        // Ramp properly to zero, then disconnect once it has landed. The flag
        // is cleared immediately so a re-enable inside the window does not
        // double-wire.
        this._clubConvolverWired = false;
        const fadeSec = 0.12;
        try {
          this.clubWet.gain.cancelScheduledValues(now);
          this.clubWet.gain.setValueAtTime(this.clubWet.gain.value, now);
          this.clubWet.gain.linearRampToValueAtTime(0, now + fadeSec);
        } catch { /* ok */ }
        const convolver = this.clubConvolver;
        const wet = this.clubWet;
        setTimeout(() => {
          if (this._disposed) return;
          // Re-enabled during the fade — leave the wiring alone.
          if (this._clubConvolverWired) return;
          if (!convolver) return;
          try { this.return_.disconnect(convolver.input); } catch { /* ok */ }
          try { convolver.output.disconnect(wet); } catch { /* ok */ }
        }, Math.ceil(fadeSec * 1000) + 20);
      }
    }
    if (settings.clubSimPreset !== undefined && merged.clubSimPreset !== this._clubSimPreset) {
      // Swapping a live ConvolverNode's buffer truncates whatever tail is still
      // sounding — an instant dropout of the room. Duck the wet, swap while it
      // is silent, bring it back.
      //
      // Not the full two-convolver crossfade `setPlateStage` uses: that is right
      // for a stage that must stay continuous, while a room CHANGE is allowed
      // to re-start its tail. What is not allowed is the chop.
      const preset = CLUB_IR_PRESETS[merged.clubSimPreset] ?? CLUB_IR_PRESETS.soundSystem;
      const wired = this._clubConvolverWired;
      const targetMix = merged.clubSimEnabled ? merged.clubSimMix : 0;
      if (!wired) {
        this.clubConvolver?.setResponse(generateIR(this.context, preset));
      } else {
        const duckSec = 0.06;
        try {
          this.clubWet.gain.cancelScheduledValues(now);
          this.clubWet.gain.setValueAtTime(this.clubWet.gain.value, now);
          this.clubWet.gain.linearRampToValueAtTime(0, now + duckSec);
        } catch { /* ok */ }
        setTimeout(() => {
          if (this._disposed) return;
          try { this.clubConvolver?.setResponse(generateIR(this.context, preset)); } catch { /* ok */ }
          const backAt = this.context.currentTime;
          try {
            this.clubWet.gain.cancelScheduledValues(backAt);
            this.clubWet.gain.setValueAtTime(0, backAt);
            this.clubWet.gain.linearRampToValueAtTime(targetMix, backAt + duckSec);
          } catch { /* ok */ }
        }, Math.ceil(duckSec * 1000) + 10);
      }
      this._clubSimPreset = merged.clubSimPreset;
    }

    // Chain order: live-switchable reordering of echo/spring core routing.
    if (settings.chainOrder !== undefined && merged.chainOrder !== this._chainOrder) {
      this.setChainOrder(merged.chainOrder);
    }

    // Character-preset selection: apply the DSP-side bits (spring, tape
    // saturator curve) when the preset NAME transitions. The settings-side
    // overrides have already been rewritten upstream by the store's
    // setDubBus action — we don't need to re-apply them here. Gate on a
    // real transition so a mirror-effect render with unchanged preset
    // doesn't rebuild the WaveShaper curve on every tick.
    if (presetTransitioning) {
      if (engineChanging) {
        // Swap is in progress — _swapEchoEngine will apply the preset
        // inside its setTimeout callback (after return_ is at 0 and
        // sidechain is disabled). Just record the name here.
        this._lastAppliedPreset = incomingPreset;
      } else {
        /* Same-engine preset transition (e.g. Tubby→MadProfessor, both
           re201). No echo swap fires, but spring param writes still
           produce a burst that can lock the sidechain compressor. Gate
           with warmup mute + sidechain disable. */
        this._warmupMute(merged.sidechainAmount);
        this._applyCharacterPreset(incomingPreset as Exclude<typeof incomingPreset, 'custom'>);
        this._lastAppliedPreset = incomingPreset;
      }
    } else if (incomingPreset === 'custom') {
      this._lastAppliedPreset = 'custom';
    }
  }

  /**
   * Hold feedback + return_ at 0 for 120ms, then ramp back to their prior
   * values. Used for character-preset transitions that don't involve an
   * engine swap. The short warmup shields the bus from transient level
   * spikes during simultaneous multi-effect param writes (bass shelf,
   * tape saturation etc.) — the spring reverb itself is protected by
   * sample-accurate per-param smoothing inside Aelapse.worklet.js, so
   * no long ride-out is needed here.
   */
  /** Hold the spring wet output off on a preset change, then ramp it back
   *  in. Both edges ramp (AelapseEffect.muteOutput / unmuteOutput): the old
   *  stepped writes clicked, and the 400 ms hold was a gap the owner heard.
   *  A newer hold supersedes an older one's unmute. */
  private _holdSpringOutput(): void {
    const token = ++this._springHoldToken;
    try { this.spring.muteOutput(); } catch { /* ok */ }
    setTimeout(() => {
      if (this._disposed || token !== this._springHoldToken) return;
      try { this.spring.unmuteOutput(SPRING_FADE_IN_SEC); } catch { /* ok */ }
    }, SPRING_HOLD_SEC * 1000);
  }

  private _warmupMute(sidechainAmount = 0.15): void {
    const ctx = this.context;
    const RAMP_SEC = 0.02;
    const WARMUP_SEC = 0.40; // spring I/O mute handles burst; 400ms for settle
    const priorFeedback = this.feedback.gain.value;
    const targetThreshold = sidechainThresholdDb(sidechainAmount);
    console.log(`[DubBusCtrl] _warmupMute fired | feedback ${priorFeedback.toFixed(3)}→0→${priorFeedback.toFixed(3)} return_ open hold=${(WARMUP_SEC*1000).toFixed(0)}ms`);
    this._muteHoldActive = true;
    this._pendingPostHoldSettings = null;
    // Spring param changes can excite waveguide resonances: hide the
    // spring's wet output during the warmup. Its input and the return stay
    // open - in echoSpring order the echo reaches the return through the
    // spring's dry path, so muting either was a 400 ms hole in the whole wet
    // mix on every persona switch (owner 2026-12-05).
    this._holdSpringOutput();
    try {
      const now = ctx.currentTime;
      this.feedback.gain.cancelScheduledValues(now);
      this.feedback.gain.setValueAtTime(this.feedback.gain.value, now);
      this.feedback.gain.linearRampToValueAtTime(0, now + RAMP_SEC);
      this.feedback.gain.setValueAtTime(0, now + WARMUP_SEC);
      this.feedback.gain.linearRampToValueAtTime(priorFeedback, now + WARMUP_SEC + RAMP_SEC);

      this.sidechain.ratio.cancelScheduledValues(now);
      this.sidechain.ratio.setValueAtTime(1, now);
      this.sidechain.ratio.setTargetAtTime(SIDECHAIN_RATIO, now + WARMUP_SEC, 0.02);
      this.glue.ratio.cancelScheduledValues(now);
      this.glue.ratio.setValueAtTime(1, now);
      this.glue.ratio.setTargetAtTime(this.settings.glueBypass ? 1 : GLUE_RATIO, now + WARMUP_SEC, 0.02);
      if (!this.settings.glueBypass) {
        this.glue.threshold.setTargetAtTime(GLUE_THRESHOLD_DB, now + WARMUP_SEC, 0.02);
      }
      this.sidechain.threshold.cancelScheduledValues(now);
      this.sidechain.threshold.setValueAtTime(0, now);
      this.sidechain.threshold.setTargetAtTime(targetThreshold, now + WARMUP_SEC, 0.05);
    } catch (err) {
      console.warn('[DubBusCtrl] _warmupMute threw:', err);
      this._muteHoldActive = false;
      this._pendingPostHoldSettings = null;
    }
    // The master-insert envelope stays at 1: it carries the dry mix, and the
    // warmup only rewires the wet echo/spring path (dubSwapKeepsDry.test.ts).

    // Release the hold after warmup completes
    setTimeout(() => {
      this._muteHoldActive = false;
      if (this._pendingPostHoldSettings) {
        const pending = this._pendingPostHoldSettings;
        this._pendingPostHoldSettings = null;
        this.setSettings(pending);
      }
    }, (WARMUP_SEC + RAMP_SEC) * 1000 + 20);
  }

  /** Dense one-liner snapshot of the bus's live audio state. Use to pair with
   *  user-triggered actions so we can correlate "pushed button X" → "bus
   *  looks like Y" without needing many verbose log lines per event. */
  private _snap(label: string): void {
    try {
      console.log(
        `[DubBusSnap] ${label} | enabled=${this.enabled}`
        + ` input=${this.input.gain.value.toFixed(3)}`
        + ` feedback=${this.feedback.gain.value.toFixed(3)}`
        + ` return_=${this.return_.gain.value.toFixed(3)}`
        + ` springWet=${this._springWetCache.toFixed(3)}`
        + ` echo=${this._currentEchoEngine}`
        + ` preset=${this._lastAppliedPreset}`
        + ` masterInsert=${this.masterInsertActive}`
        + ` draining=${this._draining}`,
      );
    } catch { /* ok */ }
  }

  /**
   * Apply the DSP-only bits of a character preset — spring params + tape
   * saturator curve. The settings-side fields (hpfCutoff, bassShelfGainDb,
   * etc.) are applied upstream by the store's setDubBus action, which
   * rewrites those values into the store BEFORE the mirror effect fires
   * setSettings on us. So by the time we land here, this.settings already
   * matches the preset; we only need to touch the things the store can't:
   * the spring worklet params and the tape-sat WaveShaper curve.
   *
   * Called once per preset-transition from setSettings — idempotent, so
   * repeat writes are cheap (setParamById is a no-op at the same value).
   */
  private _applyCharacterPreset(name: Exclude<DubBusSettings['characterPreset'], 'custom'>): void {
    const preset = DUB_CHARACTER_PRESETS[name];
    if (!preset) return;
    console.log(
      `[DubBusCtrl] _applyCharacterPreset ${name} |`
      + ` springsLength=${preset.springsLength} damp=${preset.springsDamp}`
      + ` chaos=${preset.springsChaos} scatter=${preset.springsScatter}`
      + ` tone=${preset.springsTone} tapeSatDrive=${preset.tapeSatDrive}`,
    );
    /* Spring param writes are smoothed inside the worklet (43ms linear
       ramp per param — see Aelapse.worklet.js _applyParam / _advanceParamRamps).
       Node.js WASM test confirmed the spring's own transient from a raw
       5-param switch is only peak 0.49 (-6.1dB) — well within range.
       The 2.5 peak measured in earlier browser tests came from the echo
       swap transient flowing THROUGH the spring, NOT from the spring's
       param change. That transient is already blocked by return_=0
       during the swap warmup (_swapEchoEngine holds return_ at 0 for
       120ms) or the same-engine _warmupMute.
       Previous approach (muteInput+muteOutput for 600ms) starved the
       spring's delay lines of audio, requiring 500ms+ to refill after
       unmute — effectively killing the reverb tail. Removed. */
    try {
      if (preset.springsLength  !== undefined) this.spring.setParamById(PARAM_SPRINGS_LENGTH,  preset.springsLength);
      if (preset.springsDamp    !== undefined) this.spring.setParamById(PARAM_SPRINGS_DAMP,    preset.springsDamp);
      if (preset.springsChaos   !== undefined) { this.spring.setParamById(PARAM_SPRINGS_CHAOS, preset.springsChaos); this._springsChaosCache = preset.springsChaos; }
      if (preset.springsScatter !== undefined) this.spring.setParamById(PARAM_SPRINGS_SCATTER, preset.springsScatter);
      if (preset.springsTone    !== undefined) this.spring.setParamById(PARAM_SPRINGS_TONE,    preset.springsTone);
    } catch (err) { console.warn('[DubBusCtrl] spring param write threw:', err); }
    if (preset.tapeSatDrive !== undefined) {
      try { this.tapeSat.curve = makeTapeSatCurve(preset.tapeSatDrive); } catch { /* ok */ }
    }
    // Apply returnEQ changes after a short delay so the return_ ramp (20ms)
    // completes before the resonant peak is activated. Avoids the Q=3 +8dB
    // Tubby peak ringing against the spring tail during the warmup window.
    const ov = preset.overrides;
    if (ov.returnEqEnabled !== undefined || ov.returnEqGain !== undefined ||
        ov.returnEqFreq !== undefined || ov.returnEqQ !== undefined) {
      setTimeout(() => {
        try {
          const enabled = ov.returnEqEnabled ?? false;
          if (ov.returnEqFreq !== undefined) this.returnEQ.setB2Freq(ov.returnEqFreq);
          this.returnEQ.setB2Gain(enabled ? (ov.returnEqGain ?? 0) : 0);
          if (ov.returnEqQ !== undefined) this.returnEQ.setB2Q(ov.returnEqQ);
        } catch { /* ok */ }
      }, 35); // 35ms > RAMP_SEC (20ms) — return_ is fully at 0 before the EQ activates
    }
    this._snap(`after _applyCharacterPreset(${name})`);
    this._measureSpringOutput(`after preset ${name}`);
  }

  /** Tap the spring output with a transient AnalyserNode, log RMS every
   *  200ms for 2s. Used to diagnose whether the spring worklet is
   *  latching silent after a preset transition. Disposes itself. */
  private _measureSpringOutput(label: string): void {
    try {
      const springOut = (this.spring as unknown as { output: Tone.ToneAudioNode }).output;
      const native = getNativeAudioNode(springOut as unknown);
      if (!native) { console.log(`[SpringTap] ${label} — could not get native spring.output`); return; }
      const analyser = this.context.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0;
      (native as AudioNode).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      let ticks = 0;
      const tick = () => {
        analyser.getFloatTimeDomainData(buf);
        let sumSq = 0, peak = 0;
        for (let i = 0; i < buf.length; i++) {
          const s = buf[i]; sumSq += s * s;
          const a = Math.abs(s); if (a > peak) peak = a;
        }
        const rms = Math.sqrt(sumSq / buf.length);
        const rmsDb = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
        console.log(`[SpringTap] ${label} t+${ticks*200}ms | rms=${rms.toFixed(5)} (${rmsDb.toFixed(1)}dB) peak=${peak.toFixed(5)}`);
        ticks++;
        if (ticks < 10) setTimeout(tick, 200);
        else {
          try { (native as AudioNode).disconnect(analyser); } catch { /* ok */ }
        }
      };
      setTimeout(tick, 200);
    } catch (err) {
      console.warn('[SpringTap] measurement failed:', err);
    }
  }

  /**
   * Tell the bus where its master insert belongs, once, for the life of the
   * bus. `DrumPadEngine` calls this during its dub-routing bootstrap with the
   * native `masterEffectsInput` and `blepInput` nodes from ToneEngine.
   *
   * Registering does NOT splice anything by itself — it hands the bus the
   * endpoints and then lets `enabled` decide, which is the whole point: after
   * this call the insert's presence in the graph is derived from engine state
   * and from nothing else.
   *
   * Level note (house rule: name the level the root belongs to). The bug could
   * have been patched one level up, inside `DubDeckStrip` — keep the effect
   * but drop the teardown, or hoist it to a component that never unmounts.
   * That is the wrong level: it leaves a React component the owner of an audio
   * graph edge, so the next remount, breakpoint, route change or hot reload is
   * free to reintroduce the same class of bug, and the correctness of the
   * master path would depend on which view happens to be on screen. The root
   * is ownership, and ownership belongs in the audio layer, so the splice
   * moves out of React entirely. Debouncing or delaying the unmount teardown
   * would have been a band-aid — it only shortens the window in which a
   * layout change is audible, it does not stop a layout change from reaching
   * the audio graph.
   */
  registerMasterInsertPoint(source: AudioNode, dest: AudioNode): void {
    this.masterInsertPoints = { source, dest };
    // Meter the master BEFORE the insert. `getProgrammeLevel` reads the
    // master after it, so the trim measured its own boost on every slider
    // step and ratcheted up faster than the shelf — "at 90% it sounds heavier
    // than at 100%" (2026-09-22). A tap must never break the chain it
    // measures, so failure here just leaves the fallback in place.
    this._releasePreInsertProbe();
    try {
      const probe = this.context.createAnalyser();
      probe.fftSize = 2048;
      probe.smoothingTimeConstant = 0.4;
      this._preInsertUntap = tapWhileSounding(() => source.connect(probe), () => source.disconnect(probe));
      this._preInsertProbe = probe;
      this._preInsertLevel = null;
    } catch {
      this._preInsertProbe = null;
    }
    this._syncMasterInsertToEnabled();
  }

  private _joinReturnAtInsert(): void {
    if (this._returnJoinedAtInsert) return;
    if (!this._returnDetached) {
      try { this.returnSum.disconnect(this.master); } catch { /* ok */ }
      try { this.returnSum.connect(this.returnTrim); } catch { /* ok */ }
    }
    this._returnJoinedAtInsert = true;
  }

  private _joinReturnAtMaster(): void {
    if (!this._returnJoinedAtInsert) return;
    if (!this._returnDetached) {
      try { this.returnSum.disconnect(this.returnTrim); } catch { /* ok */ }
      try { this.returnSum.connect(this.master); } catch { /* ok */ }
    }
    this._returnJoinedAtInsert = false;
  }

  /**
   * A switched-off bus leaves the graph: its return is unplugged, so Chrome
   * stops processing the echo, spring, filters and everything else behind it.
   * It used to come back with the first sound of the app, and cost 17 % of the
   * audio thread under every song played with the bus off (2026-12-23), though
   * the return of an off bus is shut and lets nothing through. It plugs back
   * in, synchronously, when the bus is switched on.
   */
  private _returnDetached = false;
  /** Switched on, or its echoes may still be ringing behind the closed return. */
  private _holdsTail = false;
  private _drainTimer: ReturnType<typeof setTimeout> | null = null;
  private _syncReturnAttached(): void {
    if (this.enabled) {
      this._holdsTail = true;
      if (this._drainTimer) clearTimeout(this._drainTimer);
      this._drainTimer = null;
    } else if (!isSounding()) {
      this._holdsTail = false;
    } else if (this._holdsTail && !this._drainTimer) {
      // Its return is shut, so nobody hears the tail; but it must ring out, or it would sound when the bus comes on again.
      this._drainTimer = setTimeout(() => { this._drainTimer = null; this._holdsTail = false; this._syncReturnAttached(); }, BUS_DRAIN_MS);
    }
    const detach = !this.enabled && !this._holdsTail && !this._disposed;
    if (detach === this._returnDetached) return;
    const target = this._returnJoinedAtInsert ? this.returnTrim : this.master;
    try {
      if (detach) this.returnSum.disconnect(target);
      else this.returnSum.connect(target);
    } catch { /* ok */ }
    this._returnDetached = detach;
    this._tapSyncs.forEach((sync) => sync());
  }
  private _unsubReturnAttach: (() => void) | null = null;

  /** Read by the MCP probe: does the return skip the low-end stages right now? */
  get returnBypassesLowEnd(): boolean { return this._returnJoinedAtInsert; }

  private _startTrimWatch(): void {
    if (this._trimWatch) return;
    this._trimWatch = setInterval(() => {
      if (!this.masterInsertActive || this._disposed) { this._stopTrimWatch(); return; }
      try {
        // Keep the reference for generated sounds current. Read only on a
        // press, it was 0 at the first press and seconds behind after that.
        getProgrammeLevel();
        // The ride is stepped HERE only. `_applyMasterTrim` also runs on every
        // settings write, and a slider drag would otherwise release the ride
        // as fast as it produced writes.
        this._trimRide = rideTrim(this._trimRide, this._clipInputPeak(), this._clipReferencePeak());
        // No return governor here any more. It held the wet return under a
        // multiple of the dry programme (unity, then 4x), and on a dub bus
        // that premise is wrong: four sends at 0.8 through the echo is the
        // performer's intent, not a runaway, and the governor answered it by
        // sitting at its -18 dB floor for the whole performance — the return
        // at 12 %, every colour move colouring a return nobody could hear
        // ("completely dead" with the faders at max, twice on 2026-09-23;
        // measured live: governor -18 before any move was pressed). Runaway is
        // bounded structurally (echo feedback ceilings, the external loop
        // closing at the echo output, the limiter in that loop) and level is
        // the safety clipper's and the trim ride's business.
        // The ride moves the shelf as well as the trim now, so the whole
        // master tone is re-derived, not the trim alone.
        this._applyMasterInsertTone();
      } catch { /* keep watching */ }
    }, TRIM_WATCH_MS);
  }

  private _stopTrimWatch(): void {
    if (this._trimWatch) clearInterval(this._trimWatch);
    this._trimWatch = null;
    this._trimRide = RIDER_REST;
  }

  /**
   * Stop the record when the music stops.
   *
   * The vinyl chain is post-master and generates its own surface noise, so a
   * stopped transport left the hiss and the pops running — "the vinyl noise
   * keep playing when i stop the song" (2026-09-23, again 2026-12-05). The
   * record turns from PLAY STATE, not from a level meter: the old rule kept
   * it turning while anything above -60 dB reached the master (send-return
   * tails, an engine's idle floor), and only re-asked from the trim watch.
   * Subscribed like ToneEngine._followTransport, so it answers on the edge.
   */
  private _followRecordSpinning(): void {
    const sync = () => this._setVinylSpinning(isRecordSpinning(
      useTransportStore.getState().isPlaying,
      Object.values(useDJStore.getState().decks).some((d) => d.isPlaying),
    ));
    const unsubTransport = useTransportStore.subscribe(sync);
    const unsubDj = useDJStore.subscribe(sync);
    this._unsubRecordSpinning = () => { unsubTransport(); unsubDj(); };
    sync();
  }

  private _setVinylSpinning(spinning: boolean): void {
    if (spinning === this._vinylSpinning) return;
    this._vinylSpinning = spinning;
    if (this._vinylStopTimer) clearTimeout(this._vinylStopTimer);
    this._vinylStopTimer = null;
    if (spinning) { this._applyVinylLevel(); return; }
    // Fade the noise out on the wet ramps first; zeroing the params at once
    // cuts it mid-crackle, which is a click.
    try {
      if (this.vinylEffect) this.vinylEffect.wet = 0;
      if (this.toneArmEffect) this.toneArmEffect.wet = 0;
    } catch { /* ok */ }
    this._vinylStopTimer = setTimeout(() => {
      this._vinylStopTimer = null;
      this._applyVinylLevel();
    }, VINYL_STOP_FADE_MS);
  }

  private _clipInputPeak(): number {
    return this._probePeak(this._clipInProbe);
  }

  private _clipReferencePeak(): number {
    return this._probePeak(this._clipRefProbe);
  }

  private _probePeak(probe: AnalyserNode | undefined): number {
    if (!probe) return 0;
    const buf = new Float32Array(probe.fftSize);
    probe.getFloatTimeDomainData(buf);
    return bufferPeak(buf);
  }

  /** Read by the MCP probe: how far the measured ride is holding the trim down, dB. */
  get trimRideDb(): number { return this._trimRide.db; }

  private _releasePreInsertProbe(): void {
    const probe = this._preInsertProbe;
    if (!probe) return;
    this._preInsertProbe = null;
    this._preInsertUntap?.();
    this._preInsertUntap = null;
  }

  /**
   * The programme as it arrives at the insert — what the trim has to protect.
   * Smoothed the same way the shared reference is, so a rest or a hit under
   * the slider does not swing the trim. Falls back to the post-insert reading
   * when no insert point has been registered.
   */
  private _programmeBeforeInsert(): ProgrammeLevel {
    const probe = this._preInsertProbe;
    if (!probe) return getProgrammeLevel();
    try {
      this._preInsertLevel = smoothProgrammeLevel(this._preInsertLevel, readProgrammeFromAnalyser(probe));
      return this._preInsertLevel;
    } catch {
      return getProgrammeLevel();
    }
  }

  /**
   * Bring the graph in line with `enabled`. Idempotent in both directions —
   * `wireMasterInsert` returns early when the same nodes are already spliced,
   * and `unwireMasterInsert` does nothing when the graph is already whole — so
   * it is safe to call on every settings write.
   */
  private _syncMasterInsertToEnabled(): void {
    const points = this.masterInsertPoints;
    if (!points) return;
    if (this.enabled) {
      void this.wireMasterInsert(points.source, points.dest);
    } else {
      this.unwireMasterInsert();
    }
  }

  /**
   * Splice the master-side TONE EQ chain between `source` and `dest`. Driven
   * by `_syncMasterInsertToEnabled` off the bus's own `enabled` flag, using
   * the native `masterEffectsInput` and `blepInput` nodes registered by
   * `registerMasterInsertPoint`, so we intercept the whole master signal, not
   * just the wet return.
   *
   * Idempotent: re-calling while active is a no-op. Safe to call with the
   * same nodes after a hot-reload — we undo the previous wiring first.
   */
  async wireMasterInsert(source: AudioNode, dest: AudioNode): Promise<void> {
    console.log('[DubBusCtrl] wireMasterInsert');
    this._snap('pre-wireMasterInsert');
    if (this.masterInsertActive &&
        this.masterInsertSource === source &&
        this.masterInsertDest === dest) {
      return;
    }
    // Cancel any in-flight rewire timer — rapid enable/disable cycles
    // would otherwise race (pending rewire fires after we've already
    // moved on). Safe to call when no timer is pending.
    // CRITICAL: When a pending disconnect is cancelled, complete the stale
    // disconnection immediately. Without this, the old insert chain nodes
    // remain physically connected but logically inactive, and the subsequent
    // reconnect silently fails — permanently killing audio output.
    if (this.masterInsertPending !== null) {
      clearTimeout(this.masterInsertPending);
      this.masterInsertPending = null;
      // Complete the stale disconnect immediately so nodes are available
      // The cancelled timer was going to do this; it no longer will, and the
      // graph is still spliced. Read that from the splice record rather than
      // from the source/dest fields, which the unwire already nulled.
      this._restoreMasterInsertPassthrough();
      this.masterInsertActive = false;
      this.masterInsertSource = null;
      this.masterInsertDest = null;
    }
    if (this.masterInsertActive) this.unwireMasterInsert();
    // G15: mute the insert envelope BEFORE touching the audio graph so
    // the source→dest disconnect + new-chain connect happens while the
    // insert path is silent. Then ramp the envelope back up to 1 over
    // ~10 ms. Imperfect (the direct source→dest cut still happens
    // inside the mute window; caller sees a brief silence) but avoids
    // the mid-buffer click the old hard rewire produced.
    const now = this.context.currentTime;
    const FADE_SEC = 0.01;
    // Ramp the envelope down and rewire AFTER it lands, rather than stepping to
    // zero and cutting in the same tick.
    //
    // The old comment here admitted the flaw: "the direct source->dest cut
    // still happens inside the mute window; caller sees a brief silence". At
    // full gain that cut is a click, and the silence is audible as a chop every
    // time the bus is enabled. Reported 2026-09-21 — choppy, cut-out audio
    // matters as much as distortion on a live surface.
    //
    // `unwireMasterInsert` already ramps and then defers its disconnect; this
    // is the same shape, so the two sides of the insert behave alike.
    try {
      this.masterInsertEnvelope.gain.cancelScheduledValues(now);
      this.masterInsertEnvelope.gain.setValueAtTime(this.masterInsertEnvelope.gain.value, now);
      this.masterInsertEnvelope.gain.linearRampToValueAtTime(0, now + FADE_SEC);
    } catch { /* ok */ }
    await new Promise<void>((r) => setTimeout(r, Math.ceil(FADE_SEC * 1000) + 2));
    if (this._disposed) return;
    try { source.disconnect(dest); } catch { /* ok */ }
    try {
      source.connect(this.masterInsertHead);
      this.masterInsertTail.connect(dest);
      // The graph is spliced from here. Recorded before anything else can
      // throw, so a later failure still knows how to put the direct path back.
      this.masterInsertSplice = { source, dest };
      // Direct tap for vinyl clicks/scratches — lands right next to the
      // main signal at the destination, so they're NOT filtered by any
      // master-side FX.
      this.vinylDirect.connect(dest);
      this._joinReturnAtInsert();
      this.masterInsertSource = source;
      this.masterInsertDest = dest;
      this.masterInsertActive = true;
      this._startTrimWatch();
      // Re-run the master-side gain writes now that masterActive is true.
      //
      // NOT through `setSettings`. That short-circuits when nothing CHANGED:
      //
      //     for (const key of Object.keys(settings))
      //       if (this.settings[key] !== settings[key]) { changed = true; break; }
      //     if (!changed) return;
      //
      // This first passed `{}` — no keys, so `changed` stayed false and the
      // call did nothing. That was "fixed" by passing the three settings the
      // master path depends on, read from `this.settings` — which are by
      // definition EQUAL to what is already stored, so `changed` stayed false
      // and it still did nothing. The master tone EQ therefore stayed flat
      // from the moment the bus was enabled until some unrelated write
      // happened to arrive, which is why the BASS slider appeared dead even
      // after its own clamping bug was fixed (2026-09-22).
      //
      // The event here is "the graph changed, re-derive", not "a setting
      // changed". Routing it through a settings change-detector cannot work,
      // so it calls the master-side application directly.
      this._applyMasterInsertTone();
      // Ramp envelope back to 1 — insert fades in smoothly. Timed from NOW,
      // not from the pre-fade `now`, which is already in the past by the length
      // of the fade and would make this ramp land instantly.
      try {
        const upAt = this.context.currentTime;
        this.masterInsertEnvelope.gain.cancelScheduledValues(upAt);
        this.masterInsertEnvelope.gain.setValueAtTime(this.masterInsertEnvelope.gain.value, upAt);
        this.masterInsertEnvelope.gain.linearRampToValueAtTime(1, upAt + FADE_SEC);
      } catch { /* ok */ }
    } catch (err) {
      console.warn('[DubBus] wireMasterInsert failed, restoring passthrough:', err);
      this.masterInsertSplice = { source, dest };
      this._restoreMasterInsertPassthrough();
      this.masterInsertActive = false;
    }
  }

  /**
   * Put the direct `source -> dest` connection back and take the insert out.
   *
   * Idempotent, and keyed on what the GRAPH holds rather than on
   * `masterInsertActive`, so every path that abandons the insert — a normal
   * unwire, a re-wire that supersedes one, a disable, a dispose — leaves the
   * master with a route to the destination. Nothing may return early past
   * this while `masterInsertSplice` is set.
   */
  /**
   * The master low end the BASS and PUNCH controls resolve to.
   *
   * masterBassPunchDb is dry-path bass weight. The master path is OUTSIDE
   * the echo feedback loop, so it can be pushed harder than the wet bus's
   * bassShelfGainDb, which self-oscillates above about +12 dB even with the
   * feedback compensator.
   *
   * TWO STAGES, NOT ONE SUM. These were added together and the total clamped
   * to +9 dB. With the shipped defaults that is 9 + 6 = 15 clamped to 9, so
   * the shelf arrived pinned at the ceiling and the BASS slider did nothing
   * from +3 upward. Each control now drives its own shelf and neither can
   * silence the other; the ceiling is spent on PUNCH, never on BASS.
   *
   * The ceiling is 12 dB. It was 18, and at 150 Hz — where the programme
   * actually is — 18 dB of linear lift put the insert well over full scale
   * on every loud passage ("it clips/distorts", 2026-09-22). The weight band
   * now carries the top of the control as harmonics, so the linear stages no
   * longer have to.
   */
  private _resolveMasterLowEnd(safeBassGain: number, m: DubBusSettings): {
    /** Shelf gain after the ride has spent what it must. */
    bassDb: number;
    /** Punch gain after the ceiling and the ride. */
    punchDb: number;
    /** dB the trim has to pay for: both stages. The saturator bounds its own peak. */
    costDb: number;
    /** What the ride could not take from the boost — the trim's share. */
    rideRemainderDb: number;
  } {
    const wantPunch = Math.max(-18, Math.min(18, m.masterBassPunchDb ?? 0));
    // The ceiling is measured against the REQUESTED bass, so a shelf the
    // ride has taken down does not hand its headroom back to the punch.
    const punchHeadroom = Math.max(0, MASTER_LOW_CEILING_DB - Math.max(0, safeBassGain));
    const safeMasterPunch = wantPunch > 0 ? Math.min(wantPunch, punchHeadroom) : wantPunch;
    // The ride spends the boost first (see `spendRide`): what the shelf,
    // the punch, the band and the dip are derived from is the bass that
    // FITS, not the bass that was asked for.
    const { bassDb, punchDb, trimDb: rideRemainderDb } = spendRide(safeBassGain, safeMasterPunch, this._trimRide.db);
    return { bassDb, punchDb, costDb: bassDb + punchDb, rideRemainderDb };
  }

  /**
   * Pay for the low-end boost before applying it. A +9 dB shelf with no trim
   * put the mix 9 dB over the limiter's -1 dB threshold; at ratio 4 that
   * still leaves +1.25 dB at the destination, which clips. Only what will
   * not fit is charged — see `shelfTrimDb` — against the programme as it
   * arrives at the insert, and re-read every `TRIM_WATCH_MS` while the
   * insert is active so a loud passage after a quiet one is still paid for.
   */
  private _applyMasterTrim(m: DubBusSettings, now: number): void {
    const masterActive = this.enabled && this.masterInsertActive;
    // The whole mix's bass is its own control (masterBassDb); the echo-input
    // shelf (bassShelfGainDb) no longer moves it.
    const safeBassGain = Math.max(-12, Math.min(12, m.masterBassDb ?? 0));
    // The ride spends the boost first; only what the boost could not pay
    // reaches the trim, so the rest of the mix stays where it was.
    const { costDb, rideRemainderDb } = this._resolveMasterLowEnd(safeBassGain, m);
    // Predicted cost, corrected by what the clipper actually receives.
    const trimDb = masterActive
      ? shelfTrimDb(costDb, this._programmeBeforeInsert()) + rideRemainderDb
      : 0;
    const trim = Math.pow(10, trimDb / 20);
    // Ramped over most of a tick, so the riders' steps join into one
    // continuous movement rather than a stair the ear reads as pumping.
    this._settle(this.masterToneTrim.gain, trim, now, TRIM_RAMP_SEC);
    // The return pays the same trim. Nothing else holds it down: the
    // governor that kept it "under the music" is gone (see _startTrimWatch).
    this._settle(this.returnTrim.gain, trim, now, TRIM_RAMP_SEC);
  }

  /**
   * Write the master-insert tone stages — low shelf, punch, trim, mid scoop,
   * stereo width — from the current settings.
   *
   * Called from `_applySettings`, and again the moment the splice completes.
   * That second call is the point: `wireMasterInsert` is async, so when the
   * bus is enabled `_applySettings` runs while `masterInsertActive` is still
   * false and writes 0 to every stage here. Without a re-derive on
   * completion the master tone stays flat until some unrelated setting
   * happens to change — which is why the BASS slider read as dead even after
   * its own clamping bug was fixed.
   *
   * It must NOT be reached through `setSettings`: that returns early when no
   * value differs, and re-deriving after a graph change passes values equal
   * to the ones already stored by definition.
   */
  private _applyMasterInsertTone(settings?: DubBusSettings): void {
    const m = settings ?? this.settings;
    const now = this.context.currentTime;
    // Same clamp the wet bus applies to its own shelf: the master low shelf
    // tracks the Master BASS control (masterBassDb), the punch stage on top.
    // The whole mix's bass is its own control (masterBassDb); the echo-input
    // shelf (bassShelfGainDb) no longer moves it.
    const safeBassGain = Math.max(-12, Math.min(12, m.masterBassDb ?? 0));
    const masterActive = this.enabled && this.masterInsertActive;
    // masterBassPunchDb is dry-path bass weight. The master path is OUTSIDE
    // the echo feedback loop, so it can be pushed far harder than the wet
    // bus's bassShelfGainDb, which self-oscillates above about +12 dB even
    // with the feedback compensator.
    //
    // TWO STAGES, NOT ONE SUM. These were added together and the total
    // clamped to +9 dB. With the shipped defaults that is 9 + 6 = 15 clamped
    // to 9, so the shelf arrived pinned at the ceiling and the BASS slider
    // did nothing from +3 upward — nine dB of a twenty-four dB control.
    // Measured 2026-09-22 against the live bus: bassShelfGainDb 0 gave 6 dB,
    // 3 gave 9, and 9 gave 9.
    //
    // Dub is drums and bass, so the low end has to be able to get genuinely
    // heavy. Each control now drives its own shelf and neither can silence
    // the other. Headroom is handled where headroom belongs: `masterToneTrim`
    // below pays for the TOTAL, proportionally to how much of the programme
    // actually lives down there, and `masterSafetyClip` sits downstream of
    // both stages to catch what is left.
    // The total still has a ceiling — the insert only ever ADDS level, and
    // uncapped it produced "the dub bus clipping and disting most of the
    // time" (2026-09-18). But the ceiling is now spent on PUNCH, never on
    // BASS: the slider the user rides always gets exactly what it asks for,
    // and the voicing control gives way. 18 dB rather than the old 9, because
    // dub is drums and bass and the low end has to be able to get heavy;
    // +12 bass with the default +6 punch now lands exactly on it, so the
    // whole BASS travel is live.
    // The ride spends the boost first (see `spendRide`): what the shelf,
    // the punch, the band and the dip are derived from is the bass that
    // FITS, not the bass that was asked for.
    const { bassDb, punchDb } = this._resolveMasterLowEnd(safeBassGain, m);
    // The crossover corner follows the BASS corner setting; the low band is
    // lifted and saturated, the high band is untouched.
    for (const f of [this.xoLowA, this.xoLowB, this.xoHighA, this.xoHighB]) {
      rampBiquadParam(f.frequency, m.bassShelfFreqHz, now);
    }
    const low = lowBandGainsFor(bassDb);
    this._settle(this.lowDrive.gain, masterActive ? low.drive : 1, now, 0.02);
    this._settle(this.lowOut.gain, masterActive ? low.ceiling : 1, now, 0.02);
    rampBiquadParam(this.masterBassPunch.frequency, m.bassShelfFreqHz, now);
    rampBiquadParam(this.masterBassPunch.Q, m.bassShelfQ, now);
    rampBiquadParam(this.masterBassPunch.gain, masterActive ? punchDb : 0, now);
    // Heavy but clean: the low mids come down as the low end goes up.
    rampBiquadParam(this.masterLowMidDip.frequency, m.bassShelfFreqHz * 2, now);
    rampBiquadParam(this.masterLowMidDip.gain, masterActive ? lowMidDipDbFor(bassDb) : 0, now);
    this._applyMasterTrim(m, now);
    rampBiquadParam(this.masterMidScoop.frequency, m.midScoopFreqHz, now);
    rampBiquadParam(this.masterMidScoop.Q, m.midScoopQ, now);
    rampBiquadParam(this.masterMidScoop.gain, masterActive ? m.midScoopGainDb : 0, now);
    // Master width: 4-gain coeff matrix matching the bus-level pattern.
    // Neutral (width=1 → coeffA=1, coeffB=0) when bus disabled or inactive
    // so the master stays untouched.
    const mw = masterActive ? Math.max(0, Math.min(2, m.stereoWidth)) : 1;
    const mA = 0.5 + 0.5 * mw;
    const mB = 0.5 - 0.5 * mw;
    const masterInvertL = (this.masterSide as unknown as { _invertL?: GainNode })._invertL;
    this._settle(this.masterMid.gain, mA, now, 0.02);
    this._settle(this.masterSide.gain, mA, now, 0.02);
    this._settle(this.masterInvertR.gain, mB, now, 0.02);
    if (masterInvertL) masterInvertL.gain.setTargetAtTime(mB, now, 0.02);
  }

  private _restoreMasterInsertPassthrough(): void {
    const splice = this.masterInsertSplice;
    if (!splice) return;
    this.masterInsertSplice = null;
    const { source, dest } = splice;
    try { source.disconnect(this.masterInsertHead); } catch { /* ok */ }
    try { this.masterInsertTail.disconnect(dest); } catch { /* ok */ }
    try { this.vinylDirect.disconnect(dest); } catch { /* ok */ }
    this._joinReturnAtMaster();
    // The one line that matters. Everything above is tidying.
    try { source.connect(dest); } catch { /* ok */ }
    try { this.masterInsertEnvelope.gain.setValueAtTime(1, this.context.currentTime); } catch { /* ok */ }
  }

  /** Reverse the master insert. Safe to call when inactive. */
  unwireMasterInsert(): void {
    console.log('[DubBusCtrl] unwireMasterInsert');
    this._snap('pre-unwireMasterInsert');
    if (!this.masterInsertActive || !this.masterInsertSource || !this.masterInsertDest) {
      // Inactive by the flag does NOT mean unspliced. A previous unwire clears
      // the flag 15 ms before it touches the graph, and this used to return
      // straight through that window and leave the master with no direct path
      // at all. The restorer is idempotent and does nothing when the graph is
      // already whole.
      this._restoreMasterInsertPassthrough();
      this.masterInsertActive = false;
      return;
    }
    // G15: ramp the insert envelope down to 0 first. After the ramp
    // completes, disconnect the insert chain and restore the direct
    // source→dest passthrough. Scheduling the swap inside a setTimeout
    // (after the ramp) means the hard reconnect happens while the
    // insert's contribution is already silent — no click from the
    // insert dropping out, only the direct-path pop-in to contend with.
    const now = this.context.currentTime;
    const FADE_SEC = 0.01;
    // The nodes to rewire live in `masterInsertSplice`, not in local copies of
    // the fields this method is about to null.
    try {
      this.masterInsertEnvelope.gain.cancelScheduledValues(now);
      this.masterInsertEnvelope.gain.setValueAtTime(this.masterInsertEnvelope.gain.value, now);
      this.masterInsertEnvelope.gain.linearRampToValueAtTime(0, now + FADE_SEC);
    } catch { /* ok */ }
    // Mark inactive immediately so setSettings (if called during the
    // pending-disconnect window) doesn't keep writing master-side gains
    // into a chain that's on its way out.
    this.masterInsertActive = false;
    this.masterInsertSource = null;
    this.masterInsertDest = null;
    this._stopTrimWatch();
    this.masterInsertPending = setTimeout(() => {
      this.masterInsertPending = null;
      // Restores the direct path and resets the envelope to 1, so the next
      // wire starts from a known state.
      this._restoreMasterInsertPassthrough();
    }, (FADE_SEC * 1000) + 5);
    // Reset master-side gains to neutral so even a dangling reference is silent.
    this._settle(this.lowDrive.gain, 1, now, 0.02);
    this._settle(this.lowOut.gain, 1, now, 0.02);
    rampBiquadParam(this.masterBassPunch.gain, 0, now);
    rampBiquadParam(this.masterLowMidDip.gain, 0, now);
    this.masterToneTrim.gain.setTargetAtTime(1, now, 0.02);
    this.returnTrim.gain.setTargetAtTime(1, now, 0.02);
    rampBiquadParam(this.masterMidScoop.gain, 0, now);
    try {
      this.masterMid.gain.setTargetAtTime(1, now, 0.02);
      this.masterSide.gain.setTargetAtTime(1, now, 0.02);
      this.masterInvertR.gain.setTargetAtTime(0, now, 0.02);
      const iL = (this.masterSide as unknown as { _invertL?: GainNode })._invertL;
      if (iL) iL.gain.setTargetAtTime(0, now, 0.02);
    } catch { /* ok */ }
  }

  /**
   * Update the M/S matrix gain coefficients per `width`:
   *   coeffA = 0.5 + 0.5*width (straight through from own side)
   *   coeffB = 0.5 - 0.5*width (cross-bleed to the other side)
   * width=0 → both sides see (L+R)/2 = mono
   * width=1 → identity (L→L, R→R)
   * width=2 → doubled side content (wide Mad Professor)
   */
  private _applyStereoWidth(width: number): void {
    const w = Math.max(0, Math.min(2, width));
    const a = 0.5 + 0.5 * w;
    const b = 0.5 - 0.5 * w;
    const now = this.context.currentTime;
    const invertL = (this.stereoSide as unknown as { _invertL?: GainNode })._invertL;
    try {
      this.stereoMid.gain.setTargetAtTime(a, now, 0.02);       // L→left
      this.stereoSide.gain.setTargetAtTime(a, now, 0.02);      // R→right
      this.stereoInvertR.gain.setTargetAtTime(b, now, 0.02);   // L→right
      if (invertL) invertL.gain.setTargetAtTime(b, now, 0.02); // R→left
    } catch { /* ok */ }
  }

  getSettings(): DubBusSettings {
    return { ...this.settings };
  }

  /** Lightweight live snapshot for AutoDub / MCP diagnostics. */
  /** RMS of an analyser's current time-domain block. 0 when absent. */
  private static _probeRms(node: AnalyserNode | null): number {
    if (!node) return 0;
    try {
      const buf = new Float32Array(node.fftSize);
      node.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      return Math.sqrt(sum / buf.length);
    } catch {
      return 0;
    }
  }

  /** The echo engine's own report of what it is running with. */
  describeEcho(): Record<string, unknown> | null {
    try { return this.echo.describe?.() ?? null; } catch { return null; }
  }

  getDiagnosticSnapshot(): Record<string, number | boolean | string | null> {
    const round = (value: number): number => +value.toFixed(4);
    return {
      enabled: this.enabled,
      draining: this._draining,
      miniDrainPending: this._miniDrainPending,
      masterInsertActive: this.masterInsertActive,
      // false = the phaser is a passthrough cable, so the liquid sweep does
      // nothing in phaser mode no matter what the gate and branch gain say.
      sweepPhaserWasmReady: this.phaser.wasmReady,
      // Sub Bass Bed's own output. Non-zero while the bed runs means it is
      // generating; zero means the layer is not wired, which is a different bug
      // from "too quiet to hear" and must not be diagnosed as one.
      subBedRms: this.getSubBedLevel(),
      // Signal actually arriving at / leaving the phaser. Both near zero while
      // the bus is hot means the branch is severed, NOT that the effect is
      // subtle — which is the fault these exist to distinguish.
      sweepPhaserInRms: +DubBus._probeRms(this.phaserInProbe).toFixed(5),
      sweepPhaserOutRms: +DubBus._probeRms(this.phaserOutProbe).toFixed(5),
      // Post-branch, so this is the sweep's actual contribution to the mix.
      sweepOutRms: +DubBus._probeRms(this.sweepOutProbe).toFixed(5),
      // What the branch output reaches after the wet-mix gain. `sweepMix(1)`
      // is 0.707, so a value far below it means the move is not at full wet.
      sweepOutputGain: round(this.sweepOutput.gain.value),
      // Whether the sweep is spliced into the master path at all.
      sweepConnected: this.sweepOutput.numberOfOutputs > 0,
      echoEngine: this.settings.echoEngine,
      characterPreset: this.settings.characterPreset,
      inputGain: round(this.input.gain.value),
      feedbackGain: round(this.feedback.gain.value),
      returnGainNode: round(this.return_.gain.value),
      storeReturnGain: round(this.settings.returnGain),
      storeEchoIntensity: round(this.settings.echoIntensity),
      storeEchoWet: round(this.settings.echoWet),
      storeSpringWet: round(this.settings.springWet),
      storeSidechainAmount: round(this.settings.sidechainAmount),
      storeHpfCutoff: Math.round(this.settings.hpfCutoff),
      echoRateMs: Math.round(this.settings.echoRateMs),
      activeActionReleasers: this.actionReleasers.size,
      activeThrowTimers: this.throwTimers.size,
      activeWobbles: this.wobbleHandles.size,
      registeredChannelTaps: this.channelTaps.size,
      sidMode: this._sidMode,
      // ── Where is the signal, actually? ───────────────────────────────
      // If inputRms is non-zero while every injecting gain below reads 0,
      // something is feeding the ring that this list does not cover.
      inputRms: round(DubBus._probeRms(this._inputProbe)),
      returnRms: round(DubBus._probeRms(this._returnProbe)),
      wholeMixTapGainMax: round(Math.max(0, ...Array.from(this.wholeMixTaps.values()).map(e => e.busGain.gain.value))),
      channelTapGainMax: round(Math.max(0, ...Array.from(this.channelTaps.values()).map(t => t.gain.value))),
      deckTapGainMax: round(Math.max(0, ...Array.from(this.deckTaps.values()).map(t => t.gain.value))),
      // ── Feedback-ring gain stages ────────────────────────────────────
      // Every boosting stage inside the ring multiplies on each pass, so a
      // runaway is diagnosed by reading these together rather than guessing
      // which loop is live. Each boost should have a matching negative
      // mirror; a mismatch is an over-unity ring.
      preferChannelIsolation: this._preferChannelIsolation,
      wholeMixTaps: this.wholeMixTaps.size,
      bassShelfDb: round(this.bassShelf.gain.value),
      bassShelfMirrorDb: round(this.feedbackShelfComp.gain.value),
      hpfResonanceDb: round(this.hpfResonance.gain.value),
      hpfResonanceMirrorDb: round(this.feedbackResonanceComp.gain.value),
      extFeedbackGain: round(this.extFeedbackGain.gain.value),
      extFeedbackMirrorDb: round(this.extFeedbackShelfComp.gain.value),
      extFeedbackEqDb: round(this.extFeedbackEq.gain.value),
      sweepAmount: round(this.settings.sweepAmount),
      sweepFeedback: round(this.settings.sweepFeedback),
      sweepMode: this.settings.sweepMode,
      tapeSatMode: this.settings.tapeSatMode,
      tapeStackMix: round(this.tapeStackMix.gain.value),
      tapeSatBypass: round(this.tapeSatBypass.gain.value),
      chainOrder: this._chainOrder,
      postEchoSatWet: round(this.postEchoSatWet.gain.value),
      ringModAmount: round(this.settings.ringModAmount),
      plateStage: this.settings.plateStage,
    };
  }

  /**
   * Desired vs actual, paired per parameter.
   *
   * `getDiagnosticSnapshot()` is a flat field bag that mixes the store's
   * DESIRED values with the graph's ACTUAL ones and does not say which is
   * which — `echoRateMs` there is the setting, not the delay time the node is
   * running, which is how a working Tape Stop hold reads as "nothing
   * happened". Two knobs with the same name in different halves of the bag is
   * exactly the ambiguity this method removes.
   *
   * Every entry is `{ desired, actual, delta }` read at one instant, so a
   * parameter that is not reaching the graph shows a non-zero delta instead of
   * having to be inferred. `delta` is `actual - desired`; `null` when the live
   * value cannot be read (an engine that does not expose it), which is honest
   * rather than a silent zero that looks like a working-but-silent control.
   */
  getLiveState(): Record<string, { desired: number | null; actual: number | null; delta: number | null }> {
    const round = (value: number): number => +value.toFixed(4);
    const read = (desired: number | undefined, readActual: () => number | null | undefined) => {
      const actual = readActual();
      const d = typeof desired === 'number' ? round(desired) : null;
      const a = typeof actual === 'number' && Number.isFinite(actual) ? round(actual) : null;
      return { desired: d, actual: a, delta: d !== null && a !== null ? round(a - d) : null };
    };

    const out: Record<string, { desired: number | null; actual: number | null; delta: number | null }> = {
      enabled: read(this.settings.enabled ? 1 : 0, () => (this.enabled ? 1 : 0)),
      lpfCutoffHz: read(20000, () => this.lpf.frequency.value),
      hpfCutoffHz: read(this.settings.hpfCutoff, () => this.hpf.frequency.value),
      // The targets the bus itself ramps to, so a drain or a disabled bus is
      // not reported as a delta.
      returnGain: read(this._returnGainTarget(), () => this.return_.gain.value),
      inputGain: read(this._inputGainTarget(), () => this.input.gain.value),
      // The setting drives the comb sweep's own loop. `this.feedback` is the
      // siren loop, closed only while a siren is held, so pairing the two read
      // a permanent -0.72 "fault" on a healthy bus (2026-10-06).
      sweepFeedbackGain: read(Math.max(0, Math.min(0.85, this.settings.sweepFeedback)), () => this.sweepFeedback.gain.value),
      plateSend: read(this.settings.plateStageMix, () => (this.plateSend ? this.plateSend.gain.value : null)),
      sweepOutput: read(this.settings.sweepAmount, () => this.sweepOutput.gain.value),
      echoWet: read(this.settings.echoWet, () => this.echo.wet),
      springWet: read(this.settings.springWet, () => this._springWetCache),
    };
    // Echo delay time is the parameter moves actually move (tapeStop's sibling
    // `tapeStop()` one-shot, throw, tapeStop). The adapter's describe() is the
    // existing seam for what the engine is really running with.
    const echoDesc = (this.echo as unknown as { describe?: () => Record<string, unknown> }).describe?.();
    const liveRate = echoDesc?.delayTimeMs ?? echoDesc?.rateMs ?? echoDesc?.delayTime;
    out.echoRateMs = read(this.settings.echoRateMs, () => (typeof liveRate === 'number' ? liveRate : null));
    return out;
  }

  // ─── Tracker Channel Tap API ───────────────────────────────────────────────

  /**
   * Called by ChannelRoutedEffects when a per-channel tap is created.
   * `baseline` is the fader's current curve-mapped gain; without it we fall
   * back to the node's value, which is only right if no move is in flight.
   */
  registerChannelTap(channelId: number, tap: GainNode, baseline?: number): void {
    this.channelTaps.set(channelId, tap);
    this.channelTapBaselines.set(channelId, baseline ?? tap.gain.value);
    // A channel output now feeds this tap: the engine isolates, whatever the
    // mode presumed. Only when nothing reported yet - an engine that started
    // and said it cannot isolate (Fred) keeps its word.
    if (this._engineIsolation === null) this.setEngineIsolation(true);
  }

  /** Called by ChannelRoutedEffects on every fader write, so a move that
   *  releases later restores to where the fader IS, not where it was. */
  setChannelTapBaseline(channelId: number, gain: number): void {
    this.channelTapBaselines.set(channelId, gain);
  }

  /** Called by ChannelRoutedEffects when a tap is torn down (dubSend → 0). */
  unregisterChannelTap(channelId: number): void {
    this.channelTaps.delete(channelId);
    this.channelTapBaselines.delete(channelId);
  }

  hasWholeMixTap(): boolean {
    return this.wholeMixTaps.size > 0;
  }

  /**
   * Is the whole-mix fallback actually carrying audio?
   *
   * `hasWholeMixTap()` only says a tap object is registered — and one is
   * registered unconditionally at DrumPadEngine construction
   * ('tracker-master-input'), so it is effectively always true. Callers that
   * use it to decide "there is already a fallback, so per-channel activation
   * is not worth retrying" need this instead: on an isolation-capable engine
   * the fallback is deliberately silenced, so abandoning activation leaves the
   * channel with no audio at all rather than a degraded path.
   *
   * That distinction is why AHX had registeredChannelTaps: 0 — Hively resolves
   * through a dynamic import, so the first fader move can arrive before the
   * engine is ready, and the bailout turned a transient race into a permanent
   * state. libopenmpt wins the same race because it is already instantiated as
   * the main playback engine, which is why MOD was unaffected.
   */
  hasUsableWholeMixFallback(): boolean {
    return this.wholeMixTaps.size > 0 && !this._preferChannelIsolation;
  }

  private getWholeMixTargetForBaseline(baseline: number): number {
    const sliderMax = applyDubSendCurve(Math.max(0, ...this.wholeMixChannelDubSends));
    return Math.max(baseline, sliderMax);
  }

  registerWholeMixTap(key: string, source: AudioNode, baseline = 0): void {
    this.unregisterWholeMixTap(key);

    const busGain = this.context.createGain();
    busGain.gain.value = this._preferChannelIsolation
      ? 0
      : this.getWholeMixTargetForBaseline(Math.max(0, Math.min(1, baseline)));
    try {
      source.connect(busGain);
      busGain.connect(this._ensureWholeMixFx().input);
    } catch (e) {
      console.warn(`[DubBus] registerWholeMixTap(${key}) connect failed:`, e);
      try { busGain.disconnect(); } catch { /* ok */ }
      return;
    }

    const disposeSource = () => {
      try { source.disconnect(busGain); } catch { /* ok */ }
    };
    this.wholeMixTaps.set(key, {
      busGain,
      disposeSource,
      baseline: Math.max(0, Math.min(1, baseline)),
    });
    console.log(`[DubBus] whole-mix tap registered: ${key}`);
  }

  /** Ramp every whole-mix tap to silence. Used when the active engine exposes
   *  real per-channel outputs, so the shared fallback must not contribute. */
  private _silenceWholeMixTaps(): void {
    const now = this.context.currentTime;
    for (const entry of this.wholeMixTaps.values()) {
      try {
        entry.busGain.gain.cancelScheduledValues(now);
        entry.busGain.gain.setValueAtTime(entry.busGain.gain.value, now);
        entry.busGain.gain.linearRampToValueAtTime(0, now + 0.02);
      } catch { /* ok */ }
    }
  }

  unregisterWholeMixTap(key: string): void {
    const entry = this.wholeMixTaps.get(key);
    if (!entry) return;
    try { entry.disposeSource(); } catch { /* ok */ }
    try { entry.busGain.disconnect(); } catch { /* ok */ }
    this.wholeMixTaps.delete(key);
    console.log(`[DubBus] whole-mix tap unregistered: ${key}`);
  }

  setWholeMixDubSend(channelId: number, amount: number): boolean {
    if (this.wholeMixTaps.size === 0) return false;

    // Isolation-capable engine: the whole-mix tap must be SILENT, not merely
    // unwritten. `registerWholeMixTap` opens a new tap at max-of-sliders, so
    // an early return here left it stuck at whatever it registered with and
    // no fader could close it again — the entire mix fed the bus forever.
    // Drive it to zero and report unhandled, so the per-channel routing the
    // caller already invoked stays the only writer.
    // Recorded either way: when the playing engine turns out not to isolate,
    // the fallback opens to these faders (_applyIsolationPreference).
    const idx = Math.max(0, channelId | 0);
    if (idx >= this.wholeMixChannelDubSends.length) {
      this.wholeMixChannelDubSends.length = idx + 1;
      this.wholeMixChannelDubSends.fill(0, 32);
    }
    this.wholeMixChannelDubSends[idx] = Math.max(0, Math.min(1, amount));
    if (this._preferChannelIsolation) {
      this._silenceWholeMixTaps();
      return false;
    }
    const now = this.context.currentTime;
    for (const entry of this.wholeMixTaps.values()) {
      const target = this.getWholeMixTargetForBaseline(entry.baseline);
      entry.busGain.gain.cancelScheduledValues(now);
      entry.busGain.gain.setValueAtTime(entry.busGain.gain.value, now);
      entry.busGain.gain.linearRampToValueAtTime(target, now + 0.02);
    }
    return true;
  }

  // ─── DJ deck per-channel taps ──────────────────────────────────────────
  //
  // Caller provides `sourceGain` — a GainNode the DJ deck returned from
  // DeckEngine.openChannelTap() that carries one channel's audio. Bus
  // creates a busGain at 0 (idle silent) and connects
  //   sourceGain → busGain → deckHpf → input.
  // openChannelTap(..., ctx: { deckId }) ramps busGain up for the
  // duration of the move and back to 0 on release.
  //
  // Keyed by `${deckId}:${ch}` so two decks can own the same channel
  // index without aliasing the tracker-view `channelTaps` map.

  registerDeckChannelTap(deckId: DeckId, channelIndex: number, sourceGain: GainNode): void {
    const key = `${deckId}:${channelIndex}`;
    // Re-registration: tear down the previous entry first. Common on song
    // reload or when the FX-target set changes membership.
    const existing = this.deckChannelTaps.get(key);
    if (existing) {
      try { existing.disposeSource(); } catch { /* ok */ }
      try { existing.busGain.disconnect(); } catch { /* ok */ }
      this.deckChannelTaps.delete(key);
    }

    const busGain = this.context.createGain();
    busGain.gain.value = 0; // idle silent until a move opens the tap
    try {
      sourceGain.connect(busGain);
      busGain.connect(this.deckHpf);
    } catch (e) {
      console.warn(`[DubBus] registerDeckChannelTap(${key}) connect failed:`, e);
      try { busGain.disconnect(); } catch { /* ok */ }
      return;
    }

    const disposeSource = () => {
      try { sourceGain.disconnect(busGain); } catch { /* ok */ }
    };
    this.deckChannelTaps.set(key, { busGain, disposeSource });
  }

  unregisterDeckChannelTap(deckId: DeckId, channelIndex: number): void {
    const key = `${deckId}:${channelIndex}`;
    const entry = this.deckChannelTaps.get(key);
    if (!entry) return;
    try { entry.disposeSource(); } catch { /* ok */ }
    try { entry.busGain.disconnect(); } catch { /* ok */ }
    this.deckChannelTaps.delete(key);
  }

  // ─── DJ deck per-stem taps (continuous send) ─────────────────────────────
  //
  // Unlike channel taps (move-activated, busGain starts at 0), stem taps are
  // continuous sends: busGain starts at STEM_DUB_SEND_GAIN so the stem audio
  // immediately feeds the dub effects chain (echo, spring, etc.). This mirrors
  // how hardware dub mixers route individual channels to effect sends.
  //
  // Keyed by `${deckId}:stem:${stemName}` in the same deckChannelTaps map.

  private static readonly STEM_DUB_SEND_GAIN = 0.7;

  registerDeckStemTap(deckId: DeckId, stemName: string, sourceGain: GainNode): void {
    const key = `${deckId}:stem:${stemName}`;
    const existing = this.deckChannelTaps.get(key);
    if (existing) {
      try { existing.disposeSource(); } catch { /* ok */ }
      try { existing.busGain.disconnect(); } catch { /* ok */ }
      this.deckChannelTaps.delete(key);
    }

    const busGain = this.context.createGain();
    busGain.gain.value = DubBus.STEM_DUB_SEND_GAIN;
    try {
      sourceGain.connect(busGain);
      busGain.connect(this.deckHpf);
    } catch (e) {
      console.warn(`[DubBus] registerDeckStemTap(${key}) connect failed:`, e);
      try { busGain.disconnect(); } catch { /* ok */ }
      return;
    }

    const disposeSource = () => {
      try { sourceGain.disconnect(busGain); } catch { /* ok */ }
    };
    this.deckChannelTaps.set(key, { busGain, disposeSource });
    console.log(`[DubBus] stem tap registered: ${key} (gain=${DubBus.STEM_DUB_SEND_GAIN})`);
  }

  unregisterDeckStemTap(deckId: DeckId, stemName: string): void {
    const key = `${deckId}:stem:${stemName}`;
    const entry = this.deckChannelTaps.get(key);
    if (!entry) return;
    try { entry.disposeSource(); } catch { /* ok */ }
    try { entry.busGain.disconnect(); } catch { /* ok */ }
    this.deckChannelTaps.delete(key);
    console.log(`[DubBus] stem tap unregistered: ${key}`);
  }

  /** Remove all stem taps for a deck (e.g. on track change). */
  unregisterAllDeckStemTaps(deckId: DeckId): void {
    const prefix = `${deckId}:stem:`;
    for (const [key, entry] of this.deckChannelTaps) {
      if (!key.startsWith(prefix)) continue;
      try { entry.disposeSource(); } catch { /* ok */ }
      try { entry.busGain.disconnect(); } catch { /* ok */ }
      this.deckChannelTaps.delete(key);
    }
  }

  // Activation callback — set by DubDeckStrip on mount. Lets openChannelTap
  // lazy-activate a channel's dub send when the user fires a move on a
  // channel whose fader is at 0 (no tap registered yet). Without this, the
  // whole move library (Echo Throw, Dub Stab, Channel Throw, Spring Slam,
  // etc.) was silent on cold channels because the tap only exists after
  // setChannelDubSend's async worklet activation.
  // `amount === null` means RELEASE: hand the channel back to whatever the
  // user's fader says. Passing 0 here used to be the release value, which
  // silently overwrote a user's non-zero send with 0 (and, paired with the
  // moves that snapshot the store, ratcheted sends to 1.0 the other way).
  private channelActivate: ((channelId: number, amount: number | null) => void) | null = null;

  setChannelActivationCallback(cb: ((channelId: number, amount: number | null) => void) | null): void {
    this.channelActivate = cb;
  }

  /**
   * Echo Throw entry point — momentarily bump the channel's tap gain to
   * `amount` (regardless of the user's baseline dubSend), then close back
   * to the baseline when the returned releaser fires. Mirrors openDeckTap.
   *
   * Returns a releaser that ramps the tap back to its baseline.
   *
   * Warm path: tap already registered (fader > 0) — ramp existing gain.
   * Cold path: tap not yet registered — drive the mixer store's dubSend
   * via activation callback so the worklet spins up its dub slot, then on
   * release hand the channel back to the user's fader (the callback owns
   * that restore; see `src/lib/dub/channelSendBaseline.ts`).
   */
  openChannelTap(
    channelId: number,
    amount: number,
    attackSec = 0.005,
    ctx?: { deckId?: DeckId },
  ): () => void {
    if (!this.enabled) return () => {};
    const clamped = Math.min(1, Math.max(0, amount));

    // DJ deck routing takes precedence when a deckId is present. Deck
    // taps are pre-registered by the DJ store→engine bridge on
    // fxTargetChannels change (no cold path — no DJ fader controlling
    // a baseline send). If the tap isn't registered yet, silently
    // return a no-op so the move's release still runs without
    // errors — the user simply won't hear any contribution from this
    // channel for this fire.
    if (ctx?.deckId) {
      const key = `${ctx.deckId}:${channelId}`;
      const entry = this.deckChannelTaps.get(key);
      if (entry) {
        const gain = entry.busGain.gain;
        const baseline = 0; // DJ deck taps rest at 0 (no UI fader baseline)
        const now = this.context.currentTime;
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(gain.value, now);
        gain.linearRampToValueAtTime(clamped, now + attackSec);
        return () => {
          const release = this.context.currentTime;
          gain.cancelScheduledValues(release);
          gain.setValueAtTime(gain.value, release);
          gain.linearRampToValueAtTime(baseline, release + 0.08);
        };
      }
      return () => {};
    }

    const tap = this.channelTaps.get(channelId);

    if (tap) {
      // Fallback only — used if no fader write has reached us for this tap.
      // Never the restore target by itself: when a second throw lands inside
      // this one's hold or its 80 ms release ramp, or a solo move snapshots
      // mid-throw, the node reads a transient, and restoring a transient
      // ratchets the tap toward 1.0 ("stuck firing" bass, 2026-09-18).
      const sampledAtOpen = tap.gain.value;
      const now = this.context.currentTime;
      tap.gain.cancelScheduledValues(now);
      tap.gain.setValueAtTime(tap.gain.value, now);
      tap.gain.linearRampToValueAtTime(clamped, now + attackSec);
      fireParamLiveSubscribers(`dub.channelSend.ch${channelId}`, clamped);
      return () => {
        // Resolved at RELEASE time so a fader moved during the hold is honoured.
        const baseline = this.channelTapBaselines.resolve(channelId, sampledAtOpen);
        const release = this.context.currentTime;
        tap.gain.cancelScheduledValues(release);
        tap.gain.setValueAtTime(tap.gain.value, release);
        tap.gain.linearRampToValueAtTime(baseline, release + 0.08);
        fireParamLiveSubscribers(`dub.channelSend.ch${channelId}`, baseline);
      };
    }

    // SID mode — no per-channel worklet taps exist. Instead, boost the
    // global SID dub send gain (full-mix throw). This is the authentic dub
    // technique: SID's 3 voices are like instruments on one channel strip,
    // and the engineer pushes the strip's aux send for the throw.
    if (this._sidMode && this._sidDubSendGain) {
      const gain = this._sidDubSendGain.gain;
      // Baseline is the higher of the registered baseline and any manual channel slider
      const sliderMax = Math.max(...this._sidChannelDubSends);
      const baseline = Math.max(this._sidDubSendBaseline, sliderMax);
      const now = this.context.currentTime;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(clamped, now + attackSec);
      // Animate all SID channel faders to show the tap opening
      for (let ch = 0; ch < 3; ch++) {
        fireParamLiveSubscribers(`dub.channelSend.ch${ch}`, clamped);
      }
      return () => {
        const release = this.context.currentTime;
        gain.cancelScheduledValues(release);
        gain.setValueAtTime(gain.value, release);
        gain.linearRampToValueAtTime(baseline, release + 0.08);
        for (let ch = 0; ch < 3; ch++) {
          fireParamLiveSubscribers(`dub.channelSend.ch${ch}`, this._sidChannelDubSends[ch] ?? 0);
        }
      };
    }

    if (shouldFallBackToWholeMix(this._preferChannelIsolation, this.wholeMixTaps.size)) {
      const now = this.context.currentTime;
      const baselines = new Map<string, number>();
      for (const [key, entry] of this.wholeMixTaps) {
        const baseline = this.getWholeMixTargetForBaseline(entry.baseline);
        baselines.set(key, baseline);
        entry.busGain.gain.cancelScheduledValues(now);
        entry.busGain.gain.setValueAtTime(entry.busGain.gain.value, now);
        entry.busGain.gain.linearRampToValueAtTime(clamped, now + attackSec);
      }
      fireParamLiveSubscribers(`dub.channelSend.ch${channelId}`, clamped);
      return () => {
        const release = this.context.currentTime;
        for (const [key, entry] of this.wholeMixTaps) {
          const baseline = baselines.get(key) ?? this.getWholeMixTargetForBaseline(entry.baseline);
          entry.busGain.gain.cancelScheduledValues(release);
          entry.busGain.gain.setValueAtTime(entry.busGain.gain.value, release);
          entry.busGain.gain.linearRampToValueAtTime(baseline, release + 0.08);
        }
        // This channel's OWN slider, not the max across all of them.
        //
        // The shared tap's GAIN is legitimately max-of-all — there is one tap
        // carrying every channel, so it has to follow the loudest. A channel's
        // FADER is a different question, and using the same number for both
        // ratcheted faders upward: with ch1 at 0.8, a throw on ch2 told ch2's
        // fader "0.8" on release. Throw on ch3 and it climbs too. Across a
        // session every fader touched ends up pinned at the highest one, and
        // at full send each channel feeds the echo continuously — which turns
        // a throw into a permanent reverb wash. Reported 2026-09-17 as "all my
        // faders was at max for some reason".
        fireParamLiveSubscribers(`dub.channelSend.ch${channelId}`, this.wholeMixChannelDubSends[channelId] ?? 0);
      };
    }

    // Cold channel — no tap yet. Activate via callback; the mixer store's
    // setChannelDubSend triggers ChannelRoutedEffects._activateDubChannel
    // which spins up the worklet dub slot + registers the tap with us.
    // Tap will exist shortly after but we don't wait — the gain ramp from
    // setChannelDubSend (0.02 s) is short enough that the move's envelope
    // lands audibly inside the throw window.
    if (!this.channelActivate) return () => {};
    this.channelActivate(channelId, clamped);
    return () => {
      try { this.channelActivate?.(channelId, null); } catch { /* ok */ }
    };
  }

  /** Feedback boosts still running, one per modulateFeedback call. */
  private feedbackBoosts = new Set<{ delta: number }>();

  /** Tape throws still running (voiceTapeThrow), each holding the spring back and the echo fully wet. */
  private tapeThrows = 0;

  /** Spring wet for the bus as it is now: the knob, or a trace of it while a tape throw rings out. */
  private _springWetTarget(base = this.settings.springWet): number {
    return this.tapeThrows > 0 ? base * TAPE_THROW_SPRING_SCALE : base;
  }

  /** Plate send for the bus as it is now: the knob, or a trace of it while a tape throw rings out. */
  private _plateMixTarget(base = this.settings.plateStageMix): number {
    const mix = Math.max(0, Math.min(1, base));
    return this.tapeThrows > 0 ? mix * TAPE_THROW_SPRING_SCALE : mix;
  }

  /** Echo wet for the bus as it is now: the knob, or fully wet while a tape throw rings out. */
  private _echoWetTarget(base = this.settings.echoWet): number {
    return this.tapeThrows > 0 ? 1 : base;
  }

  /**
   * Voice the next `ms` as a tape throw: distinct repeats, not a reverb tail.
   *
   * Measured 2026-12-05 (zzSkankEchoVoice probe, madProfessor, one 80 ms stab
   * into the bus, feedback 0.50): the first repeat came out -12.9 dB under
   * the stab and only 9.5 dB above the gap after it. The spring after the
   * echo (echoSpring) and on the input (parallel) filled every gap with its
   * tail, so the repeats read as a reverb; springWet 0 gave 25 dB gaps. The
   * echo itself ran at echoWet 0.55, 5 dB under full. Spring at 15 % of its
   * knob plus echo wet 1 put repeat 1 at -8.4 dB with 22 dB gaps.
   * Overlapping throws hold until the last one ends; dubPanic clears them.
   */
  voiceTapeThrow(ms: number): void {
    if (!this.enabled) return;
    this.tapeThrows++;
    this._setSpringWet(this._springWetTarget());
    this.echo.wet = this._echoWetTarget();
    if (this.plateSend) this._setColourStageGain(this.plateSend.gain, this._plateMixTarget(), 0.005);
    const t = setTimeout(() => {
      this.throwTimers.delete(t);
      this.tapeThrows = Math.max(0, this.tapeThrows - 1);
      if (!this.enabled || this._draining) return;
      this._setSpringWet(this._springWetTarget());
      this.echo.wet = this._echoWetTarget();
      if (this.plateSend) this._setColourStageGain(this.plateSend.gain, this._plateMixTarget(), 0.03);
    }, ms);
    this.throwTimers.add(t);
  }

  /** Echo intensity the engine should run at: the knob plus the largest running throw boost. */
  private _echoIntensityTarget(base = this.settings.echoIntensity): number {
    return Math.min(0.95, base + Math.max(0, ...[...this.feedbackBoosts].map((b) => b.delta)));
  }

  /**
   * Temporarily boost echo feedback by `delta`, clamp to maxFeedback=0.95,
   * then restore the user's echoIntensity after `ms`. No-ops when disabled.
   * Used by echoThrow + (future) dubStab to create the "swelling echo tail"
   * that is the defining Echo Throw sound.
   */
  modulateFeedback(delta: number, ms: number): void {
    console.log(`[DubBusCtrl] modulateFeedback(delta=${delta.toFixed(3)}, ms=${ms})`);
    if (!this.enabled) return;
    // Overlapping throws: the feedback is the largest boost still running. The
    // first throw's timer used to drop the feedback to the knob in the middle of
    // a later, longer throw; feedbackBoostOverlap.test.ts.
    const boost = { delta: Math.max(0, delta) };
    this.feedbackBoosts.add(boost);
    const boosted = () => this._echoIntensityTarget();
    const target = boosted();
    // Ramped, not stepped.
    //
    // `setIntensityInstant` exists for dubPanic, where the point is to stop the
    // delay recirculating the moment the kill is decided. Using it here made
    // every throw a step change of feedback gain INSIDE a live delay loop —
    // audible as a click on the repeats — while the release below already used
    // the ramped setter. Fire clicked, release did not.
    //
    // Callers: echoThrow, channelThrow, dubStab, skankEchoThrow, versionDrop —
    // the moves fired most often, which is why this read as "clicks sometimes
    // when some stuff fire" (2026-09-21).
    try { this.echo.setIntensity(target); } catch { /* ok */ }
    this.announce('dub.echoIntensity', target);
    const t = setTimeout(() => {
      this.throwTimers.delete(t);
      this.feedbackBoosts.delete(boost);
      const rest = boosted();
      try { this.echo.setIntensity(rest); } catch { /* ok */ }
      this.announce('dub.echoIntensity', rest);
    }, ms);
    this.throwTimers.add(t);
  }

  /**
   * Tell the UI what a move just did to a control the user can see.
   *
   * A move modulates the audio nodes directly — that is deliberate, because
   * routing every gesture through the store would put a React render inside an
   * audio-rate path. The cost is that the sliders show the value the user last
   * set while the bus is doing something else entirely: "i see no action in the
   * eq and dub bus sliders at all they use to move", 2026-09-19.
   *
   * The channel-send faders never had this problem because `openChannelTap`
   * already announces itself this way. This is the same mechanism for the
   * parameters the moves modulate, using the parameter names the MIDI router
   * already defines (`DUB_BUS_PARAMS`) so a control can subscribe with the key
   * it would use for a CC.
   *
   * Announcement only — it changes no state and no audio. `settings` still
   * holds what the USER set, which is what a move restores to.
   */
  /** The bus input and return, for the move audibility log's meters (moveAudibilityLog.ts), which rest while the bus is out of the graph. */
  getAuditNodes(): { input: AudioNode; ret: AudioNode; attached: () => boolean } {
    return { input: this.input, ret: this.return_, attached: () => !this._returnDetached };
  }

  /** The input gate's gain for the bus as it is now: open when enabled, shut while disabled or draining. */
  private _inputGainTarget(): number {
    return this.enabled && !this._draining ? 1 : 0;
  }

  /** The return's gain for the bus as it is now: its setting when enabled, shut while disabled or draining. */
  private _returnGainTarget(): number {
    return this.enabled && !this._draining ? this.settings.returnGain : 0;
  }

  /** The gain that cancels the sidechain compressor's make-up at these settings. */
  private _sidechainTrimFor(settings: Pick<DubBusSettings, 'sidechainAmount'>): number {
    return compressorMakeupTrim(sidechainThresholdDb(settings.sidechainAmount), SIDECHAIN_KNEE_DB, SIDECHAIN_RATIO);
  }

  /** The gain that cancels the glue compressor's make-up (none when bypassed at 1:1). */
  private _glueTrimFor(settings: Pick<DubBusSettings, 'glueBypass'>): number {
    return settings.glueBypass ? 1 : compressorMakeupTrim(GLUE_THRESHOLD_DB, GLUE_KNEE_DB, GLUE_RATIO);
  }

  /**
   * `setTargetAtTime` after clearing whatever was already scheduled.
   *
   * Bare `setTargetAtTime` does not remove pending events, so a settings write
   * landing on a param that a MOVE is already ramping fights it: the move's
   * `linearRampToValueAtTime` events stay queued and the two interleave, which
   * is heard as a jump. The one that bit: touching FX WET while a Tape Stop is
   * held, since that move drives `return_.gain` with its own ramps.
   *
   * Pinning the current value first matters as much as the cancel — otherwise
   * the new curve starts from the last SCHEDULED value rather than the one
   * actually sounding.
   */
  private _settle(param: AudioParam, target: number, now: number, tc: number): void {
    try {
      param.cancelScheduledValues(now);
      param.setValueAtTime(param.value, now);
      param.setTargetAtTime(target, now, tc);
    } catch {
      try { param.setTargetAtTime(target, now, tc); } catch { /* param gone */ }
    }
  }

  /**
   * Keys a MOVE currently owns. `setSettings` skips them.
   *
   * A hold move mutates engine state the store does not know about — ringMod
   * and voltageStarve both call `setSettings` directly — and the next mirror
   * push carries the store's older values, so `ringModEnabled: false` arrives
   * and turns the held effect off WHILE THE PAD IS STILL DOWN. Reported
   * 2026-09-21 among the dropouts: not a click, the effect simply vanishes
   * mid-gesture.
   *
   * Echo rate has been protected from exactly this since `beginRateOverride`;
   * this generalises that to any key, and is ref-counted the same way so
   * overlapping moves do not release each other's claim.
   */
  private _ownedSettingKeys = new Map<string, number>();

  /**
   * How many WET gestures are running right now. While any is, the wet
   * chain is lifted by WET_GESTURE_LIFT (see `holdWetGesture`).
   *
   * The return governor holds the wet return at programme level. That is right
   * while the bus is idling — it is what stopped the echo returning +19 dB
   * above the song — but it also makes the return LEVEL-INVARIANT, so a move
   * whose whole job is to push the return up gets corrected back down within a
   * second. Liquid, Ring, Ping-Pong, Starve, Wide and Wobble all changed the
   * timbre and never got louder, which from the outside is indistinguishable
   * from dead. Reported 2026-09-22, one toggle at a time.
   *
   * While a gesture is held the governor may LOOSEN but never tighten: a
   * deliberate performance is not something to automatically correct. The
   * runaway protection stays, because the moment the hand comes off, the
   * governor is free to pull the return back down again.
   */
  private _wetGestures = 0;

  /** True while a performer is deliberately driving the wet path. */
  get wetGestureActive(): boolean { return this._wetGestures > 0; }

  /**
   * What every colour stage is currently contributing to the return.
   *
   * Read by the MCP probe. Without it there was no way to answer "is this
   * stage actually in circuit" short of reading node gains in a debugger, and
   * a whole week went into asking that question about moves that turned out
   * to be alive but quiet (2026-09-23). A stage at 0 is not engaged; a stage
   * at its amount is. `lofi` is a crossfade, so its two halves are reported
   * together — bypass at 1 with send at 0 means the crusher is out of the
   * path however crushed `lofiBits` says it is.
   */
  get colourStageGains(): Record<string, number | null> {
    const g = (n: GainNode | null | undefined): number | null => (n ? n.gain.value : null);
    return {
      ringModSend: g(this.ringModSend),
      lofiSend: g(this.lofiSend),
      lofiBypass: g(this.lofiBypass),
      sweepOutput: g(this.sweepOutput),
      plateSend: g(this.plateSend),
      extFeedbackGain: g(this.extFeedbackGain),
      return_: g(this.return_),
      input: g(this.input),
    };
  }

  /** Ref-counted, like `claimSettingKeys`, so overlapping moves nest safely. */
  holdWetGesture(): () => void {
    this._wetGestures++;
    this._applyWetGestureLift();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this._wetGestures = Math.max(0, this._wetGestures - 1);
      this._applyWetGestureLift();
    };
  }

  /** The wet chain's gain: unity, lifted while a return processor is held. */
  private _wetLiftTarget(): number {
    return this._wetGestures > 0 ? WET_GESTURE_LIFT : 1;
  }

  /** Ramp the lift to its target; 80 ms so a toggle swells in rather than clicks. */
  private _applyWetGestureLift(): void {
    this._settle(this.wetLift.gain, this._wetLiftTarget(), this.context.currentTime, 0.08);
  }

  claimSettingKeys(keys: readonly string[]): () => void {
    for (const k of keys) this._ownedSettingKeys.set(k, (this._ownedSettingKeys.get(k) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      for (const k of keys) {
        const depth = (this._ownedSettingKeys.get(k) ?? 1) - 1;
        if (depth <= 0) this._ownedSettingKeys.delete(k);
        else this._ownedSettingKeys.set(k, depth);
      }
    };
  }

  /** True while a move owns this setting, so an outside write must not land. */
  isSettingOwned(key: string): boolean {
    return this._ownedSettingKeys.has(key);
  }

  private announce(param: string, value: number): void {
    try {
      fireParamLiveSubscribers(param, value);
    } catch { /* a dead subscriber must never break a move */ }
  }

  /**
   * Keep announcing a value for as long as a move HOLDS it.
   *
   * A single announcement is right for a move that takes a parameter somewhere
   * and immediately hands it back, but wrong for one that holds. Subscribers
   * fall back to the stored value after `LIVE_HOLD_MS` (400 ms), while a
   * version drop keeps the return at zero for BARS — so the fader flicked to 0
   * and then climbed back to the user's resting value while the audio was
   * still killed. The control ended up lying in the opposite direction to the
   * original bug.
   *
   * Refresh rate sits comfortably inside that fallback window; the value is
   * constant, so re-announcing is just telling subscribers the move has not
   * let go yet.
   */
  private announceHeld(param: string, value: number): void {
    this.releaseHeldAnnouncement(param, null);
    this.announce(param, value);
    const timer = setInterval(() => this.announce(param, value), ANNOUNCE_REFRESH_MS);
    this._heldAnnouncements.set(param, timer);
  }

  /**
   * Stop holding a parameter, and say where it landed.
   *
   * `restoreTo` is announced so the control follows the release ramp home
   * rather than waiting out the fallback window; pass null to drop the hold
   * silently (superseding it with another).
   */
  private releaseHeldAnnouncement(param: string, restoreTo: number | null): void {
    const timer = this._heldAnnouncements.get(param);
    if (timer !== undefined) {
      clearInterval(timer);
      this._heldAnnouncements.delete(param);
    }
    if (restoreTo !== null) this.announce(param, restoreTo);
  }

  /**
   * Solo a single channel's dub tap for the window of a move. Snapshot every
   * registered channelTap's gain, zero all except `channelId`, return a
   * releaser that restores the snapshot. Caller schedules the release when
   * the effect completes (triggers) or drives it on pointer release (holds).
   *
   * Effect: while soloed, only `channelId`'s audio feeds the bus chain
   * (echo, spring, etc.). So a Spring Slam or Filter Drop fired "on
   * channel 3" only splashes / sweeps channel 3's content.
   *
   * No-op + empty releaser when bus is disabled.
   */
  soloChannelTap(channelId: number, attackSec = 0.005): () => void {
    if (!this.enabled) return () => {};
    // Snapshot current gains so release can restore exact values (including
    // any mid-flight rampTo on other taps).
    const snapshot = new Map<number, number>();
    for (const [id, tap] of this.channelTaps) {
      snapshot.set(id, tap.gain.value);
    }
    const now = this.context.currentTime;
    for (const [id, tap] of this.channelTaps) {
      if (id === channelId) continue;
      try {
        tap.gain.cancelScheduledValues(now);
        tap.gain.setValueAtTime(tap.gain.value, now);
        tap.gain.linearRampToValueAtTime(0, now + attackSec);
      } catch { /* ok */ }
    }
    // Also bump the target channel to full so the solo "opens" its tap
    // even if the user had its send low.
    const tgt = this.channelTaps.get(channelId);
    if (tgt) {
      try {
        tgt.gain.cancelScheduledValues(now);
        tgt.gain.setValueAtTime(tgt.gain.value, now);
        tgt.gain.linearRampToValueAtTime(1, now + attackSec);
      } catch { /* ok */ }
    }
    return () => {
      const release = this.context.currentTime;
      for (const [id, sampled] of snapshot) {
        const tap = this.channelTaps.get(id);
        if (!tap) continue;
        // Restore to the FADER, not the snapshot. A solo fired during a
        // throw snapshots that channel at 1.0 and would pin it there after
        // the throw's own release — the second route to a stuck tap.
        const baseline = this.channelTapBaselines.resolve(id, sampled);
        try {
          tap.gain.cancelScheduledValues(release);
          tap.gain.setValueAtTime(tap.gain.value, release);
          tap.gain.linearRampToValueAtTime(baseline, release + 0.08);
        } catch { /* ok */ }
      }
    };
  }

  /**
   * Spring Slam — temporarily crank spring wet to `amount` (default 1.0),
   * then restore the user's baseline after `ms`. Designed for rhythmic
   * "splash" hits where a drum/clap gets a sudden tail of metal-tank
   * reverb and then snaps back. Mirrors modulateFeedback's pattern so
   * disposal works the same way. No-op when bus is disabled.
   */
  slamSpring(amount = 1.0, ms = 800): void {
    console.log(`[DubBusCtrl] slamSpring(amount=${amount.toFixed(3)}, ms=${ms})`);
    if (!this.enabled) return;
    const target = Math.min(1.0, Math.max(0, amount));

    // Oldskool song: replace the clean WebAudio sine+noise tandem with the
    // song chip's own thump and noise. The chip output already feeds bus.input, so the
    // audio flows through HPF → tapeSat → spring naturally. We just crank
    // the spring wet for the tail window so the kick rings through clearly.
    const slamChip = this._chipSynths();
    if (slamChip) {
      try {
        slamChip.fireSlam(Math.min(400, ms));
      } catch (err) {
        console.warn('[DubBus] chip slamSpring excitation failed:', err);
      }
      this._setSpringWet(target);
      const t = setTimeout(() => {
        this.throwTimers.delete(t);
        this._setSpringWet(this.settings.springWet);
      }, ms);
      this.throwTimers.add(t);
      return;
    }

    // Kick the tank: TWO stacked layers model the physical reality of
    // hitting a spring reverb unit.
    //   1. SUB-THUMP — a 55 Hz sine with 200 ms exp decay, the tank body
    //      "whumping". Routed through the bus input AND into the return
    //      directly so it hits the output LOUD even when the mix is quiet.
    //   2. METAL SHANG — bandpass-filtered noise at 800 Hz, routed into
    //      the spring's input so every spring in the tank oscillates.
    // Without (1) the user only hears a metallic click; without (2) only
    // a low whump. Stacked they read as THUNDER.
    try {
      const ctx = this.context;
      const now = ctx.currentTime;
      const sr = ctx.sampleRate;

      // ── Layer 1: sub-thump ─────────────────────────────────────────────
      const thumpDur = 0.30;
      const thumpBuf = ctx.createBuffer(2, Math.round(sr * thumpDur), sr);
      for (let c = 0; c < 2; c++) {
        const ch = thumpBuf.getChannelData(c);
        for (let i = 0; i < ch.length; i++) {
          const t = i / sr;
          const env = Math.min(1, t / 0.003) * Math.exp(-t / 0.08);
          // 55 Hz sine, slight detune per channel for stereo body
          const freq = 55 + (c === 0 ? -1 : 1);
          ch[i] = Math.sin(2 * Math.PI * freq * t) * env;
        }
      }
      const thumpSrc = ctx.createBufferSource();
      thumpSrc.buffer = thumpBuf;
      // Measured 2026-09-21: at target 1.0 these two stages put the master
      // peak at 1.072 — over full scale, clipping — against a 0.492 programme
      // baseline. "slam is too loud" was the report; the direct-to-return path
      // alone was 2x full scale before anything else was summed.
      // Referenced to the programme, like every other generated source. The
      // literal stays the move's own balance between its two layers; `slamRef`
      // carries how loud the move should be against THIS music.
      const slamRef = target * (generatedPeak('springSlam') / SILENT_PROGRAMME_PEAK);
      const thumpToInput = ctx.createGain();
      thumpToInput.gain.value = slamRef * 0.9;
      thumpSrc.connect(thumpToInput);
      thumpToInput.connect(this.input);
      // Direct to return so the whump is always audible, not choked by bus sidechain
      const thumpToReturn = ctx.createGain();
      thumpToReturn.gain.value = slamRef * 0.85;
      thumpSrc.connect(thumpToReturn);
      thumpToReturn.connect(this.return_);
      thumpSrc.start(now);
      thumpSrc.stop(now + thumpDur + 0.05);
      thumpSrc.onended = () => {
        try { thumpSrc.disconnect(); thumpToInput.disconnect(); thumpToReturn.disconnect(); } catch { /* ok */ }
      };

      // ── Layer 2: metal shang ───────────────────────────────────────────
      const shangDur = 0.15;
      const shangBuf = ctx.createBuffer(2, Math.round(sr * shangDur), sr);
      for (let c = 0; c < 2; c++) {
        const ch = shangBuf.getChannelData(c);
        for (let i = 0; i < ch.length; i++) {
          const attackSamples = sr * 0.003;
          const attack = Math.min(1, i / attackSamples);
          const decay = Math.exp(-Math.max(0, i - attackSamples) / (ch.length * 0.22));
          ch[i] = (Math.random() * 2 - 1) * attack * decay;
        }
      }
      const shangSrc = ctx.createBufferSource();
      shangSrc.buffer = shangBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2500;
      bp.Q.value = 0.8;
      shangSrc.connect(bp);
      // Add a bright top-end splash — 6 kHz peaking filter in parallel
      // with the main bandpass so the shang has real crystalline sparkle.
      const bright = ctx.createBiquadFilter();
      bright.type = 'peaking';
      bright.frequency.value = 5500;
      bright.Q.value = 2.0;
      bright.gain.value = 9;  // +9 dB presence at 5.5 kHz
      shangSrc.connect(bright);
      const shangToSpring = ctx.createGain();
      shangToSpring.gain.value = slamRef * 3.0;  // hit the tank HARD
      bp.connect(shangToSpring);
      bright.connect(shangToSpring);
      Tone.connect(shangToSpring, this.spring.input as unknown as Tone.InputNode);
      // The SECOND direct-to-return path in this move, and it was missed when
      // the thump above was brought down from 2.0 — slam still summed 1.1 + 1.5
      // straight into the return.
      //
      // The stated multiplier also understates it: `bp` AND `bright` both feed
      // this node, so their outputs sum, and `bright` is a peaking filter at
      // +9 dB. The effective level is well above the number written here.
      const shangToReturn = ctx.createGain();
      shangToReturn.gain.value = slamRef * 0.6;
      bp.connect(shangToReturn);
      bright.connect(shangToReturn);
      shangToReturn.connect(this.return_);
      shangSrc.start(now);
      shangSrc.stop(now + shangDur + 0.05);
      shangSrc.onended = () => {
        try { shangSrc.disconnect(); bp.disconnect(); bright.disconnect(); shangToSpring.disconnect(); shangToReturn.disconnect(); } catch { /* ok */ }
      };
    } catch (err) {
      console.warn('[DubBus] slamSpring impulse failed:', err);
    }
    // Crank wet for a long tail window so the tank ring reads clearly.
    this._setSpringWet(target);
    const t = setTimeout(() => {
      this.throwTimers.delete(t);
      this._setSpringWet(this.settings.springWet);
    }, ms);
    this.throwTimers.add(t);
  }

  /**
   * startPingPong — Mad Professor's Ariwa Sounds SDE-3000 asymmetric L/R
   * ping-pong delay. Creates genuine stereo rhythmic motion by routing two
   * delay lines at different times hard-panned left (3/8 note) and right
   * (1/2 note), with cross-channel feedback. Completely different sonic
   * character from M/S width — stereo content is rhythmically offset.
   *
   * Returns a dispose function that tears down the nodes and disconnects.
   */
  startPingPong(lMs?: number, rMs?: number, feedback?: number, wet?: number): () => void {
    if (!this.enabled) {
      console.warn('[DubBus] startPingPong ignored — bus disabled');
      return () => {};
    }
    const ctx = this.context;
    const now = ctx.currentTime;
    const lDelay = Math.max(10, Math.min(2000, lMs ?? this.settings.pingPongLMs));
    const rDelay = Math.max(10, Math.min(2000, rMs ?? this.settings.pingPongRMs));
    const fb     = Math.max(0,  Math.min(0.9,  feedback ?? this.settings.pingPongFeedback));
    const wetAmt = Math.max(0,  Math.min(1,    wet      ?? this.settings.pingPongWet));
    console.log(`[DubBus] madProfPingPong ▶ L=${lDelay}ms R=${rDelay}ms fb=${fb.toFixed(2)} wet=${wetAmt.toFixed(2)}`);

    // Stereo splitter
    const splitter = ctx.createChannelSplitter(2);
    const merger   = ctx.createChannelMerger(2);

    // L path: delay at lMs, panned hard left
    const delayL    = ctx.createDelay(2.0);
    delayL.delayTime.value = lDelay / 1000;
    const feedbackL = ctx.createGain();
    feedbackL.gain.value = fb;

    // R path: delay at rMs, panned hard right
    const delayR    = ctx.createDelay(2.0);
    delayR.delayTime.value = rDelay / 1000;
    const feedbackR = ctx.createGain();
    feedbackR.gain.value = fb;

    // Input gain.
    //
    // Unity, because there is no longer an outer loop to bound. This used to
    // tap `return_` AND feed `return_`, a closed ring through the output, so
    // it had to divide its own input down by `0.8 / (2*wet/(1-fb))` to stop
    // the thing running away. The arithmetic of that is worth stating: the
    // output ends up at `0.4 * (1 - fb)` of the input REGARDLESS of `wet`,
    // because raising wet raises ringGain and divides straight back out. The
    // wet control was a no-op, and the taps always arrived about 14 dB under
    // the return — which is why the move read as nothing however hard it was
    // pushed (2026-09-23, "no starve or ping pong").
    //
    // The cure is the same one the external feedback loop needed: do not
    // close a ring through the output. It taps the CORE wet chain now and
    // adds its taps to the return in parallel, so the only loop left is the
    // internal L/R cross-feed at gain `fb^2` — 0.25 at the shipped 0.5, and
    // bounded by construction. `wet` is now the output level it claims to be.
    const inputGain = ctx.createGain();
    inputGain.gain.value = 1;

    // Wet gain for output
    const wetGain = ctx.createGain();
    wetGain.gain.value = wetAmt;
    wetGain.gain.setValueAtTime(0, now);
    wetGain.gain.linearRampToValueAtTime(wetAmt, now + 0.05);

    // Routing:
    //   inputGain → delayL → merger(L) → wetGain → return
    //   inputGain → delayR → merger(R) → wetGain → return
    //   Cross feedback: delayL → feedbackL → delayR, delayR → feedbackR → delayL
    inputGain.connect(delayL);
    inputGain.connect(delayR);
    delayL.connect(merger, 0, 0);   // L delay → left channel
    delayR.connect(merger, 0, 1);   // R delay → right channel
    delayL.connect(feedbackL);
    feedbackL.connect(delayR);      // L → R cross-feed
    delayR.connect(feedbackR);
    feedbackR.connect(delayL);      // R → L cross-feed
    merger.connect(wetGain);

    // Tap the END of the core wet chain and add the taps to the return.
    // Parallel, never a ring: see the note on `inputGain` above.
    const sourceNode = this.stereoMerge as unknown as AudioNode;
    const returnNode = this.return_ as unknown as AudioNode;
    try {
      sourceNode.connect(inputGain);
      wetGain.connect(returnNode);
    } catch (err) {
      console.warn('[DubBus] startPingPong connect failed:', err);
    }

    return () => {
      const t = ctx.currentTime;
      wetGain.gain.setValueAtTime(wetGain.gain.value, t);
      wetGain.gain.linearRampToValueAtTime(0, t + 0.08);
      setTimeout(() => {
        try {
          // The tap is on the core chain now, not the return.
          sourceNode.disconnect(inputGain);
          wetGain.disconnect();
          merger.disconnect();
          delayL.disconnect(); delayR.disconnect();
          feedbackL.disconnect(); feedbackR.disconnect();
          splitter.disconnect();
          inputGain.disconnect();
        } catch { /* ok */ }
      }, 100);
    };
  }

  /**
   * kickSpring — inject a 5ms broadband impulse directly into the spring
   * input at massive amplitude. Models physically kicking the reverb tank.
   * All spring resonant modes fire at once → thunderous crash.
   */
  kickSpring(amount = 1.0, holdMs = 600): void {
    console.log(`[DubBusCtrl] kickSpring(amount=${amount.toFixed(3)}, holdMs=${holdMs})`);
    if (!this.enabled) return;
    const gain = Math.min(1.0, Math.max(0, amount));

    try {
      const ctx = this.context;
      const now = ctx.currentTime;
      const sr = ctx.sampleRate;

      // Ultra-short broadband impulse — 5ms of full-spectrum noise
      // shaped by a 0.5ms attack + 4.5ms exponential decay.
      const dur = 0.005;
      const buf = ctx.createBuffer(2, Math.round(sr * dur), sr);
      for (let c = 0; c < 2; c++) {
        const ch = buf.getChannelData(c);
        for (let i = 0; i < ch.length; i++) {
          const t = i / sr;
          const env = Math.min(1, t / 0.0005) * Math.exp(-t / 0.0015);
          ch[i] = (Math.random() * 2 - 1) * env;
        }
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const impulseGain = ctx.createGain();
      // Measured 2026-09-21: kick peaked at 0.438 against a 0.492 baseline —
      // quieter than the programme, i.e. inaudible. Unlike slamSpring it has
      // NO direct-to-return path; all its energy goes through the spring, and
      // a 1.5ms impulse carries very little. Raised here rather than given a
      // direct path, so it stays a struck tank rather than becoming a thump.
      // 6.0 → 14.0 overshot on measurement (peak 0.654, louder than slam's
      // 0.566), so it settled at 10.0.
      // Programme-referenced for the same reason as slam: this was an absolute
      // multiplier, so the kick's weight against the mix changed with the song.
      const kickRef = gain * (generatedPeak('springKick') / SILENT_PROGRAMME_PEAK);
      impulseGain.gain.value = kickRef * 10.0;  // hit HARD
      src.connect(impulseGain);
      Tone.connect(impulseGain, this.spring.input as unknown as Tone.InputNode);
      src.start(now);
      src.stop(now + dur + 0.01);
      src.onended = () => {
        try { src.disconnect(); impulseGain.disconnect(); } catch { /* ok */ }
      };
    } catch (err) {
      console.warn('[DubBus] kickSpring impulse failed:', err);
    }

    // Crank wet so the tank ring is clearly audible
    this._setSpringWet(Math.max(this.settings.springWet, gain));
    const t2 = setTimeout(() => {
      this.throwTimers.delete(t2);
      this._setSpringWet(this.settings.springWet);
    }, holdMs);
    this.throwTimers.add(t2);

    // Perry chaos animation — physically kicking the spring tank causes
    // chaotic resonance that gradually settles. Spike chaos to maximum
    // on the kick, then step it back to the user's setting over ~2 s.
    // This produces the authentic "falling spring tank" crash that Perry
    // was famous for, rather than a clean impulse hit.
    const savedChaos = this._springsChaosCache;
    try { this.spring.setParamById(PARAM_SPRINGS_CHAOS, 0.95); } catch { /* ok */ }
    const chaosSteps: [number, number][] = [
      [100,  0.75],
      [400,  0.55],
      [900,  0.35],
      [1800, savedChaos],
    ];
    for (const [delayMs, chaosVal] of chaosSteps) {
      const t = setTimeout(() => {
        this.throwTimers.delete(t);
        try { this.spring.setParamById(PARAM_SPRINGS_CHAOS, chaosVal); } catch { /* ok */ }
      }, delayMs);
      this.throwTimers.add(t);
    }
  }

  /**
   * Sweep the echo delay time to `targetMs` over `downMs`, hold at target,
   * then return to the user's baseline over `upMs`. When the tape head
   * accelerates/decelerates on a real RE-201, echoes in flight get
   * pitch-shifted — this move emulates that by ramping the delay time
   * faster than one echo period, producing a whoosh as the tail's
   * pitch rises or falls.
   */
  throwEchoTime(targetMs: number, downMs = 120, holdMs = 200, upMs = 300): void {
    console.log(`[DubBusCtrl] throwEchoTime(target=${targetMs}ms, downMs=${downMs}, holdMs=${holdMs}, upMs=${upMs})`);
    if (!this.enabled) return;
    const baseline = this.settings.echoRateMs;
    const target = Math.max(20, Math.min(1500, targetMs));
    // Step the rate through a short linear ramp via sequential setRate calls.
    // SpaceEchoEffect.setRate internally smooths to avoid clicks.
    const steps = 6;
    const stepMs = downMs / steps;
    for (let i = 1; i <= steps; i++) {
      const v = baseline + (target - baseline) * (i / steps);
      const t = setTimeout(() => {
        this.throwTimers.delete(t);
        try { this.echo.setRate(v); } catch { /* ok */ }
      }, stepMs * i);
      this.throwTimers.add(t);
    }
    const returnAt = downMs + holdMs;
    const upSteps = 6;
    const upStepMs = upMs / upSteps;
    for (let i = 1; i <= upSteps; i++) {
      const v = target + (baseline - target) * (i / upSteps);
      const t = setTimeout(() => {
        this.throwTimers.delete(t);
        try { this.echo.setRate(v); } catch { /* ok */ }
      }, returnAt + upStepMs * i);
      this.throwTimers.add(t);
    }
  }

  /**
   * Continuous echo-rate LFO — call to start wobbling the delay line
   * at `depthMs` around the user's baseline at `rateHz`. Returns a
   * releaser that stops the LFO and restores the baseline smoothly.
   * Real tape heads wow on every platter rotation; this emulates that
   * seasick flutter without the RE-201's own wow param (which bakes
   * a fixed-rate wobble into the tape head read point, not the delay
   * time itself).
   */
  /**
   * Lazily install the ReverseCapture worklet and wire it as a silenced tap
   * off `input`. First call fetches the worklet module; subsequent calls
   * resolve immediately. The tap node must have its output connected to
   * something (else Web Audio won't pull audio through it and the ring stays
   * empty) — we route through a silenced gain → destination so no audio
   * leaks out.
   */
  private async _ensureReverseCapture(): Promise<AudioWorkletNode | null> {
    if (this.reverseCapture) return this.reverseCapture;
    if (this.reverseCaptureInit) {
      await this.reverseCaptureInit;
      return this.reverseCapture;
    }
    this.reverseCaptureInit = (async () => {
      try {
        const baseUrl = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL || '/';
        const cacheBuster = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV ? `?v=${Date.now()}` : '';
        await this.context.audioWorklet.addModule(`${baseUrl}dub/ReverseCapture.worklet.js${cacheBuster}`);
        const node = new AudioWorkletNode(this.context, 'reverse-capture', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        const silencer = this.context.createGain();
        silencer.gain.value = 0;
        // Used to tell "the ring has not filled yet" from "nothing is reaching
        // the bus", which look identical in the captured samples.
        this._reverseCaptureReadyAtMs = Date.now() + CAPTURE_RING_FILL_MS;
        node.connect(silencer);
        // The capture records the bus input while the app sounds. Wired to
        // the output for good, it kept the bus input and every channel send
        // behind it running in a silent app (2026-10-12); silent, it would
        // only record silence.
        const destination = this.context.destination;
        this._probeUntaps.push(tapWhileSounding(
          () => { this.input.connect(node); silencer.connect(destination); },
          () => { this.input.disconnect(node); silencer.disconnect(destination); },
        ));
        this.reverseCapture = node;
        this.reverseCaptureSilencer = silencer;
      } catch (e) {
        console.warn('[DubBus] ReverseCapture init failed:', e);
      }
    })();
    await this.reverseCaptureInit;
    return this.reverseCapture;
  }

  /**
   * Backward Reverb — classic dub move where the last N seconds of bus
   * input are time-reversed and played back through the bus chain. Because
   * the reversed signal hits echo + spring on its way out, the reverb
   * "builds up" into the original attack rather than tailing out from it.
   * Not a simple spring-wet swell — that's audibly different.
   *
   * Fire-and-forget: each call snapshots the ring, plays the reversed
   * buffer exactly once, and disconnects the source when playback ends.
   * Stacks cleanly — multiple simultaneous reverses don't collide.
   */
  async backwardReverb(durationSec = 0.8): Promise<void> {
    if (!this.enabled) { console.warn('[DubBus] backwardReverb ignored — bus disabled'); return; }
    const node = await this._ensureReverseCapture();
    if (!node) { console.warn('[DubBus] backwardReverb ignored — capture node missing'); return; }
    console.log(`[DubBus] backwardReverb ▶ captureDur=${durationSec}s`);

    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        console.warn('[DubBus] backwardReverb timeout — worklet did not reply within 1s');
        node.port.removeEventListener('message', handler);
        resolve();
      }, 1000);

      const handler = (ev: MessageEvent) => {
        const msg = ev.data;
        if (!msg || msg.cmd !== 'snapshot') return;
        clearTimeout(timeout);
        node.port.removeEventListener('message', handler);
        try {
          // Copy into fresh ArrayBuffer-backed Float32Arrays so the TS strict
          // Float32Array<ArrayBuffer> signature of copyToChannel matches (the
          // message port's received arrays are Float32Array<ArrayBufferLike>).
          const srcLeft = msg.left as Float32Array;
          const srcRight = msg.right as Float32Array;
          const frames = Number(msg.frames) || srcLeft.length;
          const capPeak = capturedPeak(srcLeft, srcRight, frames);
          console.log(`[DubBus] backwardReverb snapshot received — frames=${frames} peak=${capPeak.toFixed(5)}`);
          if (capPeak < CAPTURE_SILENCE_PEAK) {
            // Frames without signal. The ring is the right length and full of
            // zeros, which the `!frames` check below cannot see.
            console.warn(`[DubBus] backwardReverb abort — captured SILENCE (frames=${frames}, peak=${capPeak.toExponential(2)}); nothing is reaching bus.input`);
            toastCaptureSilence(
              'Backward Reverb: the bus captured silence — raise a CH send and let the song play',
              this._reverseCaptureReadyAtMs,
            );
            resolve();
            return;
          }
          if (!frames) {
            console.warn('[DubBus] backwardReverb abort — empty ring buffer (no audio reached bus.input yet)');
            void import('@stores/useNotificationStore').then(({ notify }) =>
              notify.warning('Backward Reverb: open a CH send and let audio play for a moment first')
            ).catch(() => {});
            resolve();
            return;
          }
          const left = new Float32Array(new ArrayBuffer(frames * 4));
          const right = new Float32Array(new ArrayBuffer(frames * 4));
          left.set(srcLeft);
          right.set(srcRight);
          const buffer = this.context.createBuffer(2, frames, this.context.sampleRate);
          buffer.copyToChannel(left, 0);
          buffer.copyToChannel(right, 1);
          const src = this.context.createBufferSource();
          src.buffer = buffer;
          // Play straight into bus input so echo + spring process the
          // reversed signal. Ramp in/out over 5ms each side to avoid a
          // click on the attack sample and tail sample (which were the
          // live bus's "now" and "N seconds ago", not necessarily zero).
          const shaper = this.context.createGain();
          shaper.gain.value = 0;
          src.connect(shaper);
          shaper.connect(this.input);
          // Route a parallel copy to return_ so the reverse reads LOUD even
          // when bus sidechain/glue damps the wet return.
          const reverseToReturn = this.context.createGain();
          reverseToReturn.gain.value = 0;
          src.connect(reverseToReturn);
          reverseToReturn.connect(this.return_);
          const now = this.context.currentTime;
          const durationPlayed = frames / this.context.sampleRate;
          // Rising swell envelope — reversed audio gets louder as it
          // approaches the "original attack" moment, classic "suck into
          // the downbeat" character. Peaks at 1.5 (hot) and ramps down over
          // final 10ms to avoid click.
          // Referenced to the programme via the measured capture peak, so the
          // swell lands at a listenable level whatever the send was set to.
          const normB = captureNormalisation('backwardReverb', capPeak);
          const peakIn = 1.2 * normB;
          shaper.gain.setValueAtTime(0, now);
          shaper.gain.linearRampToValueAtTime(peakIn, now + durationPlayed * 0.85);
          shaper.gain.setValueAtTime(peakIn, now + Math.max(0.01, durationPlayed - 0.01));
          shaper.gain.linearRampToValueAtTime(0, now + durationPlayed);
          // Parallel direct-to-return at lower gain for body
          const peakRet = 0.6 * normB;
          reverseToReturn.gain.setValueAtTime(0, now);
          reverseToReturn.gain.linearRampToValueAtTime(peakRet, now + durationPlayed * 0.85);
          reverseToReturn.gain.setValueAtTime(peakRet, now + Math.max(0.01, durationPlayed - 0.01));
          reverseToReturn.gain.linearRampToValueAtTime(0, now + durationPlayed);
          // Spring wet swell — crank to 1.0 peaking at the end of the
          // reverse so the spring tank rings out as the reverse lands.
          const priorWet = this._springWetCache;
          this._setSpringWet(1.0);
          const wetRestoreTimer = setTimeout(() => {
            this.throwTimers.delete(wetRestoreTimer);
            this._setSpringWet(priorWet);
          }, (durationPlayed + 0.3) * 1000);
          this.throwTimers.add(wetRestoreTimer);
          src.start(now);
          src.stop(now + durationPlayed + 0.01);
          src.onended = () => {
            try { shaper.disconnect(); reverseToReturn.disconnect(); } catch { /* ok */ }
          };
        } catch (err) {
          console.warn('[DubBus] backwardReverb playback failed:', err);
        }
        resolve();
      };

      node.port.addEventListener('message', handler);
      node.port.start?.();
      node.port.postMessage({ cmd: 'snapshot', durationSec });
    });
  }

  /**
   * Tape Stop — the classic reel-to-reel slowdown on the bus tail. Not a
   * transport-level speed change (which would require per-engine coordination
   * across libopenmpt / UADE / Hively / Furnace); instead, this is a
   * bus-only effect that reads as "the dub tail melts into the floor":
   *   - LPF sweeps down to 80 Hz over downSec (all HF gone)
   *   - Echo rate ramps up ×2.5 over the same window (tail slows, pitch drops)
   *   - return gain ramps to 0 in the last 15% (muffled silence to cap the drop)
   * After holdSec, every param snaps back to the user's baseline. Fire-and-
   * forget; owns its own timeline, no disposer. No-op when bus disabled.
   */
  /**
   * Reverse Echo — grab last `durationSec` from the reverse-capture ring,
   * reverse it, play forward at `amount` gain directly into the echo
   * input path. Distinct from backwardReverb which goes through the FULL
   * bus wet chain. This version stays tight and "dry-reverse-echoed",
   * landing as a pre-downbeat flourish rather than a long swell.
   */
  async reverseEcho(durationSec = 0.4, amount = 1.0): Promise<void> {
    if (!this.enabled) { console.warn('[DubBus] reverseEcho ignored — bus disabled'); return; }
    const node = await this._ensureReverseCapture();
    if (!node) { console.warn('[DubBus] reverseEcho ignored — capture node missing'); return; }
    console.log(`[DubBus] reverseEcho ▶ captureDur=${durationSec}s amount=${amount}`);
    // First-fire robustness: if the capture worklet was created only moments
    // ago (bus just enabled), its ring buffer may still be empty. 2026-04-20
    // sweep caught this as Δpk=+0.006 on the first fire vs +0.103 on later
    // fires. Retry up to 2× with 180ms between attempts — at normal sample
    // rates ~8k frames accumulate per 180ms block, enough for any sensible
    // durationSec <= ~800ms.
    await this._snapshotReverseRing(node, durationSec, /* playbackAmount */ amount, /* maxAttempts */ 3);
  }

  /**
   * Internal — snapshot the reverse-capture ring and schedule the reversed
   * buffer for playback. Retries on empty ring (worklet just booted, audio
   * hasn't accumulated yet). Shared by reverseEcho (into echo chain only)
   * and could be extended to backwardReverb if it hits the same race.
   */
  private async _snapshotReverseRing(
    node: AudioWorkletNode,
    durationSec: number,
    amount: number,
    maxAttempts: number,
  ): Promise<void> {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const didPlay = await this._snapshotReverseRingOnce(node, durationSec, amount);
      if (didPlay) return;
      // Empty ring on this attempt — wait briefly for the capture worklet to
      // accumulate more frames, then try again.
      if (attempt < maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, 180));
      }
    }
    console.warn('[DubBus] reverseEcho abort — ring still empty after retries; bus input likely silent');
    toastCaptureSilence('Reverse Echo: open a CH send and let audio play for a moment first', this._reverseCaptureReadyAtMs);
  }

  private async _snapshotReverseRingOnce(
    node: AudioWorkletNode,
    durationSec: number,
    amount: number,
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => {
        console.warn('[DubBus] reverseEcho timeout — worklet did not reply within 1s');
        node.port.removeEventListener('message', handler);
        resolve(false);
      }, 1000);
      const handler = (ev: MessageEvent) => {
        const msg = ev.data;
        if (!msg || msg.cmd !== 'snapshot') return;
        clearTimeout(timeout);
        node.port.removeEventListener('message', handler);
        try {
          const srcLeft = msg.left as Float32Array;
          const srcRight = msg.right as Float32Array;
          const frames = Number(msg.frames) || srcLeft.length;
          const capPeak = capturedPeak(srcLeft, srcRight, frames);
          console.log(`[DubBus] reverseEcho snapshot received — frames=${frames} peak=${capPeak.toFixed(5)}`);
          if (capPeak < CAPTURE_SILENCE_PEAK) {
            // Frames without signal. The ring is the right length and full of
            // zeros, which the `!frames` check below cannot see.
            console.warn(`[DubBus] reverseEcho abort — captured SILENCE (frames=${frames}, peak=${capPeak.toExponential(2)}); nothing is reaching bus.input`);
            toastCaptureSilence(
              'Reverse Echo: the bus captured silence — raise a CH send and let the song play',
              this._reverseCaptureReadyAtMs,
            );
            // false: this attempt produced no playback, so the caller's retry
            // loop sees it as an empty ring rather than a successful play.
            resolve(false);
            return;
          }
          if (!frames) {
            // Signal empty — caller decides whether to retry.
            resolve(false);
            return;
          }
          const left = new Float32Array(new ArrayBuffer(frames * 4));
          const right = new Float32Array(new ArrayBuffer(frames * 4));
          left.set(srcLeft);
          right.set(srcRight);
          const buf = this.context.createBuffer(2, frames, this.context.sampleRate);
          buf.copyToChannel(left, 0);
          buf.copyToChannel(right, 1);
          const src = this.context.createBufferSource();
          src.buffer = buf;
          const envG = this.context.createGain();
          envG.gain.value = 0;
          src.connect(envG);
          // Route directly into echo input rather than bus input so the
          // signal gets the 3-head tape-echo treatment without the HPF +
          // bassShelf + tapeSat pre-chain coloring the reverse further.
          const echoIn = this.echo.input as unknown as Tone.InputNode;
          Tone.connect(envG, echoIn);
          // Parallel direct-to-return, the same way backwardReverb has one.
          //
          // Routing ONLY into the echo means the reverse is heard solely as
          // echo repeats — the reversed source itself never reaches the output,
          // so the gesture reads as a vague smear instead of an event. Reported
          // 2026-09-21: Backward "is obvious that it works now", Reverse still
          // "not obvious", and that direct path was the only difference between
          // them.
          // Kept below the echo feed: this move is meant to be echo-flavoured,
          // so the dry reverse supports the repeats rather than replacing them.
          const reverseDirect = this.context.createGain();
          reverseDirect.gain.value = 0;
          src.connect(reverseDirect);
          reverseDirect.connect(this.return_);
          const now = this.context.currentTime;
          const dur = frames / this.context.sampleRate;
          // Same referencing as backwardReverb: `amount` stays the caller's
          // musical intent, scaled by what the capture actually contained.
          const peak = Math.max(0, Math.min(1.5, amount))
            * captureNormalisation('reverseEcho', capPeak);
          envG.gain.setValueAtTime(0, now);
          envG.gain.linearRampToValueAtTime(peak, now + 0.003);
          envG.gain.setValueAtTime(peak, now + Math.max(0.005, dur - 0.005));
          envG.gain.linearRampToValueAtTime(0, now + dur);
          const directPeak = peak * 0.55;
          reverseDirect.gain.setValueAtTime(0, now);
          reverseDirect.gain.linearRampToValueAtTime(directPeak, now + 0.003);
          reverseDirect.gain.setValueAtTime(directPeak, now + Math.max(0.005, dur - 0.005));
          reverseDirect.gain.linearRampToValueAtTime(0, now + dur);
          src.start(now);
          src.stop(now + dur + 0.01);
          src.onended = () => {
            try { envG.disconnect(); reverseDirect.disconnect(); } catch { /* ok */ }
          };
          resolve(true);
          return;
        } catch (err) {
          console.warn('[DubBus] reverseEcho playback failed:', err);
        }
        resolve(false);
      };
      node.port.addEventListener('message', handler);
      node.port.start?.();
      node.port.postMessage({ cmd: 'snapshot', durationSec });
    });
  }

  /**
   * Set the echo delay rate. Used by delayPreset* moves.
   *
   * Deliberately persistent: updates both the live echo engine AND
   * this.settings.echoRateMs so that the DubDeckStrip BPM-sync effect
   * (which re-sends settings every 100ms) reinforces rather than reverts
   * the preset rate. Also syncs to the DrumPad store for the same reason.
   *
   * No `enabled` guard — presets should change the rate even while the
   * bus return is silent so the rate is ready when a send is opened.
   */
  /**
   * Claim the echo rate for the duration of a gesture. Returns a release fn.
   *
   * A move that sets its own delay time — the skank throws, the delayPreset
   * family — is fighting the BPM-sync effect, which re-derives `echoRateMs`
   * from `echoSyncDivision` roughly 100 ms after any settings change and
   * discards whatever the move wrote. On the Perry preset (echoSyncDivision
   * '1/4T') a skank throw's dotted eighth survived about a tenth of a second
   * before being yanked to a quarter triplet — and re-pitching a tape delay
   * mid-tail reads as a sweep rather than as repeats, which is why the gesture
   * sounded like a filter rather than an echo.
   *
   * The strip UI already had this idea as `activeRatePresetRef`, but that is
   * React-local: a move fired from the keyboard, MIDI, MCP or AutoDub got no
   * protection. The rate lives here, so the claim does too.
   *
   * Ref-counted because throws overlap — the last release restores sync, not
   * the first.
   */
  beginRateOverride(): () => void {
    this._rateOverrideDepth += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this._rateOverrideDepth = Math.max(0, this._rateOverrideDepth - 1);
    };
  }

  /** True while any move is driving the echo rate — BPM-sync must stand off. */
  isRateOverridden(): boolean {
    return this._rateOverrideDepth > 0;
  }

  setEchoRate(ms: number): void {
    const clamped = Math.max(10, Math.min(1500, ms));
    try { this.echo.setRate(clamped); } catch { /* ok */ }
    this.settings = { ...this.settings, echoRateMs: clamped };
    // Sync to Zustand store so BPM-sync effect sees new value and
    // doesn't overwrite it with the old echoRateMs 100ms later.
    // Preserve characterPreset — omitting it would trigger the store's
    // CHARACTER_FIELDS auto-reset which flips the style dropdown to Custom.
    void import('@stores/useDrumPadStore').then(({ useDrumPadStore }) => {
      const s = useDrumPadStore.getState();
      s.setDubBus({ echoRateMs: clamped, characterPreset: s.dubBus.characterPreset });
    }).catch(() => {});
  }

  /** Current echo delay time in ms (as last set via setEchoRate or setSettings). */
  getEchoRateMs(): number { return this.settings.echoRateMs; }

  /**
   * Drain echo/feedback content when all channel sends go to 0.
   * Instantly zeroes the echo feedback and external feedback loop so the
   * delay lines drain within one cycle (~300ms) instead of sustaining
   * indefinitely. Restores settings after 1.5s so the next send-open
   * has full echo available immediately.
   */
  drainEchoContent(): void {
    if (!this.enabled || this._disposed) return;
    const savedIntensity = this.settings.echoIntensity;
    const savedExtFb = this.settings.extFeedbackGain;
    const now = this.context.currentTime;
    try {
      this.echo.setIntensityInstant(0);
      this.extFeedbackGain.gain.cancelScheduledValues(now);
      this.extFeedbackGain.gain.setTargetAtTime(0, now, 0.02);
    } catch { /* ok */ }
    setTimeout(() => {
      if (this._disposed) return;
      try {
        this.echo.setIntensity(savedIntensity);
        const t = this.context.currentTime;
        this.extFeedbackGain.gain.setTargetAtTime(savedExtFb, t, 0.1);
      } catch { /* ok */ }
    }, 1500);
  }

  /**
   * Connect an external audio source (e.g. mic) into the bus input with its
   * own gain node. Returns a controller so the caller can adjust gain or
   * disconnect without knowing the bus internals.
   *
   * Safe to call when bus is disabled — the gain node is wired regardless so
   * the mic is ready when the bus is enabled.
   */
  connectMicInput(sourceNode: AudioNode, initialGain = 0.8): { setGain(g: number): void; disconnect(): void } {
    const gainNode = this.context.createGain();
    gainNode.gain.value = Math.max(0, Math.min(2, initialGain));
    try { sourceNode.connect(gainNode); } catch { /* ok */ }
    try { gainNode.connect(this.inputNode); } catch { /* ok */ }
    let torn = false;
    return {
      setGain(g: number) {
        gainNode.gain.setTargetAtTime(Math.max(0, Math.min(2, g)), gainNode.context.currentTime, 0.02);
      },
      disconnect() {
        if (torn) return;
        torn = true;
        try { sourceNode.disconnect(gainNode); } catch { /* ok */ }
        try { gainNode.disconnect(); } catch { /* ok */ }
      },
    };
  }

  /**
   * Sonar Ping — single sine pulse fed into the echo input so it repeats
   * across 3 tape heads. Clean tone, short envelope, ride the default
   * echo rate. Classic Tubby / Perry transition accent.
   */
  firePing(freq = 1000, durationMs = 200, level = 0.8): void {
    if (!this.enabled) return;
    const chip = this._chipSynths();
    if (chip) {
      chip.firePing(undefined, durationMs);
      return;
    }
    try {
      const ctx = this.context;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = Math.max(100, Math.min(8000, freq));
      const env = ctx.createGain();
      env.gain.value = 0;
      osc.connect(env);
      // X11: referenced to the music, not to full scale. A flat 0.8 peak sat
      // 15-20 dB over a tracker mix that plays at 0.05-0.15 RMS.
      const peak = generatedPeak('sonarPing', level);
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.005);
      env.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.01), now + durationMs / 1000);
      // Route into the bus input so the ping passes through the full chain:
      // HPF → tapeSat → echo → spring → sidechain → return. This gives
      // the ping the bus character (tape color, spring reverb, echo repeats)
      // instead of sounding like a flat beep.
      env.connect(this.input);
      osc.start(now);
      osc.stop(now + durationMs / 1000 + 0.02);
      osc.onended = () => {
        try { env.disconnect(); } catch { /* ok */ }
      };
    } catch (err) {
      console.warn('[DubBus] firePing failed:', err);
    }
  }

  /**
   * Radio Riser — band-limited pink-noise swept from `startHz` → `endHz`
   * over `sweepSec`, routed into the bus. Rising build-up that can stand
   * in for a Dub Siren or precede a drop.
   */
  fireRadioRiser(startHz = 200, endHz = 5000, sweepSec = 1.2, level = 0.7): void {
    if (!this.enabled) return;
    const chip = this._chipSynths();
    if (chip) {
      chip.fireRadioRiser(sweepSec * 1000);
      return;
    }
    try {
      const ctx = this.context;
      const sr = ctx.sampleRate;
      const dur = Math.max(0.2, sweepSec);
      const frames = Math.ceil(sr * (dur + 0.1));
      const buf = ctx.createBuffer(1, frames, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      // Bandpass sweep from startHz → endHz with moderate Q for the
      // "radio between stations" character
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.max(80, startHz);
      bp.Q.value = 3;
      const now = ctx.currentTime;
      bp.frequency.setValueAtTime(Math.max(80, startHz), now);
      bp.frequency.exponentialRampToValueAtTime(Math.max(80, endHz), now + dur);
      // Rising envelope
      const env = ctx.createGain();
      env.gain.value = 0;
      const peak = generatedPeak('radioRiser', level);
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(peak, now + dur);
      env.gain.linearRampToValueAtTime(0, now + dur + 0.05);
      src.connect(bp);
      bp.connect(env);
      const toInput = ctx.createGain();
      toInput.gain.value = 0.9;
      env.connect(toInput);
      toInput.connect(this.input);
      const toReturn = ctx.createGain();
      toReturn.gain.value = 0.5;
      env.connect(toReturn);
      toReturn.connect(this.return_);
      src.start(now);
      src.stop(now + dur + 0.1);
      src.onended = () => {
        try { bp.disconnect(); env.disconnect(); toInput.disconnect(); toReturn.disconnect(); } catch { /* ok */ }
      };
    } catch (err) {
      console.warn('[DubBus] fireRadioRiser failed:', err);
    }
  }

  /**
   * Sub Swell — clean low-frequency sine pulse routed direct to return
   * to add weight without going through the echo/spring chain. Short
   * envelope so it reads as a "UUUUM" pulse rather than a drone.
   */
  fireSubSwell(freq = 55, durationMs = 400, level = 0.8): void {
    if (!this.enabled) return;
    const chip = this._chipSynths();
    if (chip) {
      chip.fireSubSwell(undefined, durationMs);
      return;
    }
    try {
      const ctx = this.context;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = Math.max(30, Math.min(200, freq));
      const env = ctx.createGain();
      env.gain.value = 0;
      osc.connect(env);
      const peak = generatedPeak('subSwell', level);
      const dur = durationMs / 1000;
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.02);
      env.gain.setValueAtTime(peak, now + Math.max(0.03, dur * 0.7));
      env.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.001), now + dur);
      env.connect(this.return_);
      osc.start(now);
      osc.stop(now + dur + 0.02);
      osc.onended = () => { try { env.disconnect(); } catch { /* ok */ } };
    } catch (err) {
      console.warn('[DubBus] fireSubSwell failed:', err);
    }
  }

  /**
   * Sub Harmonic — a triggered sub layer that follows the bass.
   *
   * The pulse is fired by an envelope follower on a LOWPASSED copy of the bus
   * input, and its pitch is read out of that same low band, so the sub lands
   * on the note the song is actually playing.
   *
   * Three faults this replaced, all of which made the move sound wrong rather
   * than merely quiet (audible at last on 2026-10-01, then judged bad):
   *
   *  1. The follower read the FULL-BAND input, so it had no idea what was
   *     triggering it. Snares, hats and vocals crossed the threshold and each
   *     got a sine bolted underneath them — a snare has no sub energy, and the
   *     result is the "doo" that made the move sound cheap. Band-limiting the
   *     detector to the bass means only kick and bass can fire it.
   *  2. It fired a FIXED 55 Hz. A bassline on F1 had A1 punched under it and
   *     the two beat against each other instead of reinforcing. The pitch now
   *     comes from `detectLowFundamental`, with `freq` only as a fallback for
   *     when the band is too quiet to read.
   *  3. It injected into `return_`, which is the node carrying `returnGain`.
   *     Raising the return to make wet moves audible therefore multiplied
   *     THIS move by 4x as well — the one generator whose level was not
   *     calibrated against the return trim. It now lands on `returnTrim`,
   *     after the trim and before the safety clipper, so the return knob
   *     cannot push it into the clipper.
   *
   * Implemented via an AnalyserNode polling on rAF — not sample-accurate, but
   * punchy enough for a dub move.
   */
  startSubHarmonic(freq = 55, threshold = 0.06, level = 0.5): () => void {
    // Bare `return () => {}` said nothing. A move that silently declines is
    // indistinguishable from one that ran and was inaudible, which is the
    // confusion that cost 2026-09-23 — see `startStereoDoubler`, which has
    // warned about exactly this since it was written.
    if (!this.enabled) {
      console.warn('[DubBus] startSubHarmonic ignored — bus disabled');
      return () => {};
    }
    console.log(`[DubBus] subHarmonic ▶ fallbackFreq=${freq}Hz threshold=${threshold} level=${level}`);
    const ctx = this.context;
    // Band-limit BEFORE the detector. This is the fix for the move firing on
    // snares and hats: only energy that survives a 120 Hz lowpass counts as a
    // reason to put a sine underneath, which is what kick and bass energy is
    // and what a snare hit is not.
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 120;
    lowpass.Q.value = 0.7;
    // 8192 bins at 48 kHz is 5.9 Hz resolution, which `detectLowFundamental`
    // refines to well under a semitone. 512 (the old size) could not tell F1
    // from A1 at all.
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 8192;
    analyser.smoothingTimeConstant = 0.5;
    try {
      // Native connect, not Tone.connect: `Tone.connect` only recognises real
      // Tone nodes, and a plain BiquadFilterNode cast into a Tone type connects
      // nothing without erroring. That severed the phaser branch (the Liquid
      // bug), and it also meant Sub Harmonic's 120 Hz band-limit was never
      // applied at all — the "detector" was reading the full-band input, so the
      // move was still firing on snares and hats, which is one of the three
      // faults the rewrite claimed to fix.
      this.input.connect(lowpass);
      lowpass.connect(analyser);
    } catch { /* ok */ }
    const data = new Float32Array(analyser.fftSize);
    const spectrum = new Float32Array(analyser.frequencyBinCount);
    const pitch = new SubPitchTracker(0.6);
    let rafHandle = 0;
    let lastFireAt = 0;
    let running = true;
    // An oldskool song gets the sub from its own chip, so the booster has the
    // character of what is playing.
    const fireSub = (atHz: number) => {
      const chip = this._chipSynths();
      if (chip) {
        try {
          const clamped = Math.max(30, Math.min(120, atHz));
          const noteByte = Math.round(0x60 + 12 * Math.log2(clamped / 65.41));
          chip.fireSubBooster(noteByte, 120);
        } catch { /* ok */ }
        return;
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      // Land slightly sharp and fall to the note. A sine that appears at
      // pitch reads as a beep; one that drops into it reads as weight, which
      // is the difference between this sounding like a test tone and like a
      // bass drum with sub under it.
      osc.frequency.setValueAtTime(Math.max(30, Math.min(200, atHz * 1.5)), now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, Math.min(200, atHz)), now + 0.045);
      const env = ctx.createGain();
      env.gain.value = 0;
      osc.connect(env);
      // returnTrim, not return_: this is AFTER the return gain, so turning the
      // return knob does not also slam the sub into the clipper.
      env.connect(this.returnTrim);
      // Sine sums in phase with the song at low frequencies — level 0.85 over
      // a song at baseline 0.86 pushed peak to 1.066 in the 2026-04-20 sweep.
      // Clamp at 0.55 leaves enough headroom that even in-phase summation
      // with a loud song stays below full scale.
      const peak = generatedPeak('subHarmonic', level);
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.008);
      // 0.2s was too short to read as weight under a kick; 0.28s still lands
      // inside the gap before the next note at dub tempos.
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.start(now);
      osc.stop(now + 0.3);
      osc.onended = () => { try { env.disconnect(); } catch { /* ok */ } };
    };
    const poll = () => {
      if (!running) return;
      analyser.getFloatTimeDomainData(data);
      analyser.getFloatFrequencyData(spectrum);
      const nowSec = ctx.currentTime;
      pitch.offer(detectLowFundamental(spectrum, ctx.sampleRate, analyser.fftSize));
      let peak = 0;
      for (let i = 0; i < data.length; i++) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      const nowMs = performance.now();
      // Fire if above threshold AND we haven't fired in 100 ms (debounce)
      if (peak > threshold && nowMs - lastFireAt > 100) {
        lastFireAt = nowMs;
        // The note the bass is playing, or the caller's fallback when the low
        // band is too quiet to read a pitch from.
        fireSub(pitch.read(nowSec) ?? freq);
      }
      rafHandle = requestAnimationFrame(poll);
    };
    rafHandle = requestAnimationFrame(poll);
    return () => {
      running = false;
      cancelAnimationFrame(rafHandle);
      // The input's edge too: disconnecting the lowpass only drops its
      // outputs, and the input would keep every released detector alive.
      try { this.input.disconnect(lowpass); } catch { /* ok */ }
      try { lowpass.disconnect(); } catch { /* ok */ }
      try { analyser.disconnect(); } catch { /* ok */ }
    };
  }

    /**
   * Sub Bass Bed — the continuous half of Sub Harmonic.
   *
   * A lowpassed copy of the dry programme, added back under the mix while held.
   * No envelope follower, no pitch detection, no transient: because the
   * source is the bassline itself, it cannot drift out of key the way a fixed
   * sine does, and it needs no trigger to stay under the music.
   *
   * What it is for: the dry mix's own low end is often thin on small systems
   * and gets lost against everything sitting above it. This is the standard
   * dub answer — reinforce the fundamental that is already there so the bass
   * has weight underneath it.
   *
   * What it is NOT: it adds no harmonics, because there are none to add. This
   * is weight, not brightness. For a bassline to gain audible DEPTH on small
   * speakers it has to carry content they reproduce, so this keeps the upper
   * part of the low band rather than only the fundamental.
   *
   * 4-pole (two cascaded biquads) rather than one, because a single 2-pole
   * lowpass leaves audible upper-harmonic residue that reads as a smeared
   * copy of the bass rather than as weight beneath it. The highpass takes DC
   * and infrasonic rumble out so a sub-bass bed cannot pump the master.
   */
  startSubBassBed(level = 0.35): () => void {
    if (!this.enabled) {
      console.warn('[DubBus] startSubBassBed ignored — bus disabled');
      return () => {};
    }
    console.log(`[DubBus] subBassBed ▶ level=${level}`);
    const ctx = this.context;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 28;
    hp.Q.value = 0.7;
    const lp1 = ctx.createBiquadFilter();
    lp1.type = 'lowpass';
    lp1.frequency.value = SUB_BED_CEILING_HZ;
    lp1.Q.value = 0.7;
    const lp2 = ctx.createBiquadFilter();
    lp2.type = 'lowpass';
    lp2.frequency.value = SUB_BED_CEILING_HZ;
    lp2.Q.value = 0.7;
    const bed = ctx.createGain();
    bed.gain.value = 0;
    let bedSource: AudioNode | null = null;
    let bedTap: AnalyserNode | null = null;

    try {
      // The PROGRAMME, not the bus input.
      //
      // `this.input` is the dub send bus: four channel taps, each capped at
      // 0.7 and currently sitting near 0.21, so it arrives around -25 dB. A
      // sub layer built on that reinforces four channels' worth of partial bass
      // rather than the bassline, which is the thing the move claims to sit
      // under. `masterInsertSource` is `masterEffectsInput` — the full dry
      // programme, upstream of the insert — so it holds the real low end. It is
      // also safe to feed back into, because returnTrim joins DOWNSTREAM of it,
      // so no cycle is formed.
      const source: AudioNode = this.masterInsertSource ?? this.input;
      bedSource = source;
      // Native connect, NOT Tone.connect. `Tone.connect` only recognises real
      // Tone nodes; handing it a plain BiquadFilterNode cast into a Tone type
      // connects NOTHING and says so with no error. That is not theoretical —
      // it severed the phaser branch (the subject of the whole Liquid bug) and
      // then silently zeroed the Sub Bass Bed twice more, each time reading as
      // "too quiet to hear" because every probe downstream of the break still
      // saw plausible levels. A cast is not a connection.
      source.connect(hp);
      hp.connect(lp1);
      lp1.connect(lp2);
      lp2.connect(bed);
      // returnTrim, not return_: same reason as the pulse — the return knob
      // is a trim on the wet chain and must not double-apply to a sub layer.
      bed.connect(this.returnTrim);
      const tap = this.context.createAnalyser();
      tap.fftSize = 2048;
      bed.connect(tap);
      bedTap = tap;
      this._subBedTap = tap;
      this._wireProbeTaps();
    } catch (err) {
      console.warn('[DubBus] startSubBassBed failed to wire:', err);
      return () => {};
    }
    console.log(`[DubBus] subBassBed source=${this.masterInsertSource ? 'programme' : 'busInput (no insert point)'} ceiling=${SUB_BED_CEILING_HZ}Hz`);

    const now = ctx.currentTime;
    // A MIX RATIO, not an oscillator peak.
    //
    // This was `generatedPeak('subHarmonic', level)`, which is the amplitude a
    // sine's envelope ramps to. The bed is not a sine — it is a continuous
    // signal already carrying the programme's own level, roughly -25 dB on a
    // four-tap bus feed. Multiplying that by an envelope peak of ~0.2 put the
    // contribution at -36 dB against a -14 dB master, so Bed was inaudible and
    // read as identical to Pulse (reported 2026-10-01). A signal path needs
    // unity-ish to be heard at all; the ratio is what sets how much.
    //
    // `level` is the move's SHARED intent parameter (default 1), so it maps
    // into the bed's own range here rather than being read as a mix directly.
    // Passing it straight through is what made the bed run at full unity and
    // sound like a bass boost: the band is wide now, so unity is a heavy low
    // boost, not a full-scale sine.
    const intent = Number.isFinite(level) ? level : 1;
    const mix = Math.max(0, Math.min(SUB_BED_MAX_MIX, intent * SUB_BED_MIX_AT_FULL_INTENT));
    bed.gain.setValueAtTime(0, now);
    bed.gain.linearRampToValueAtTime(mix, now + 0.12);
    // NO `setTargetAtTime(0, …)` here. That line belongs to the release, and
    // having it at setup decayed the bed back to silence 0.12 s after it fired:
    // the bed was silent for every measurement taken after the first moment,
    // which read as "inaudible" three times over. The release ramp lives in the
    // disposer below.

    return () => {
      const t = ctx.currentTime;
      try {
        bed.gain.cancelScheduledValues(t);
        bed.gain.setValueAtTime(bed.gain.value, t);
        bed.gain.linearRampToValueAtTime(0, t + 0.25);
      } catch { /* ok */ }
      window.setTimeout(() => {
        try { hp.disconnect(); } catch { /* ok */ }
        try { lp1.disconnect(); } catch { /* ok */ }
        try { lp2.disconnect(); } catch { /* ok */ }
        try { bed.disconnect(); } catch { /* ok */ }
        try { bedSource?.disconnect(hp); } catch { /* ok */ }
        try { bedTap?.disconnect(); } catch { /* ok */ }
        // Only this bed's tap: a re-fire inside the release window has
        // already registered its own, which must keep reporting.
        if (this._subBedTap === bedTap) {
          this._subBedTap = null;
          this._wireProbeTaps();
        }
      }, 600);
    };
  }

  /**
   * Crush Bass — sawtooth → WaveShaper quantized to N bits → LPF → return.
   * The bit-depth reduction creates stepped quantization distortion (hard
   * odd-harmonic edge), LPF removes aliased hiss. 3-bit = 8 quantize
   * levels; 2-bit = 4; 1-bit = hard square. Lower bits = more aggressive.
   */
  startCrushBass(freq = 55, bits = 3, level = 0.55): () => void {
    if (!this.enabled) return () => {};
    const chip = this._chipSynths();
    if (chip) {
      return chip.startCrushBass();
    }
    const ctx = this.context;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = Math.max(20, Math.min(400, freq));
    // WaveShaper quantize curve — map -1..1 to the nearest N-bit level
    const levels = Math.pow(2, Math.max(1, Math.min(8, bits)));
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;  // -1..1
      curve[i] = Math.round((x + 1) * 0.5 * (levels - 1)) / (levels - 1) * 2 - 1;
    }
    shaper.curve = curve;
    shaper.oversample = '2x';
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 1800;  // kills aliased hiss above bass content
    lpf.Q.value = 0.707;
    const env = ctx.createGain();
    env.gain.value = 0;
    osc.connect(shaper);
    shaper.connect(lpf);
    lpf.connect(env);
    env.connect(this.return_);
    // Bit-crushed saw adds hard odd harmonics on top of the song's own low
    // end — measured peak 1.004 in the 2026-04-20 sweep at level 0.75 over
    // baseline 0.75. Clamp at 0.55 keeps it under unity while still sounding
    // aggressive against the mix.
    const peak = generatedPeak('crushBass', level);
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.05);
    osc.start(now);
    return () => {
      const release = ctx.currentTime;
      try {
        env.gain.cancelScheduledValues(release);
        env.gain.setValueAtTime(env.gain.value, release);
        env.gain.linearRampToValueAtTime(0, release + 0.2);
      } catch { /* ok */ }
      setTimeout(() => {
        try { osc.stop(); osc.disconnect(); shaper.disconnect(); lpf.disconnect(); env.disconnect(); } catch { /* ok */ }
      }, 300);
    };
  }

  /**
   * Osc Bass — self-oscillating LPF as a bass source. A sawtooth through
   * a high-Q lowpass at the target frequency, creating a resonant drone
   * bass. Hold move; release fades over 200 ms.
   *
   * Chain: osc → filt (Q=18 LPF) → env → softClip → return_
   *
   * The Q=18 lowpass rings on the saw's fundamental, producing a resonant
   * bass note. Level-clamping env.gain alone wasn't enough — the filter's
   * ringing transients are not strictly proportional to env.gain (2026-04-20
   * sweep: 0.35→0.30 reduction only moved peak 1.003→1.002). A tanh-curve
   * waveshaper after env hard-limits individual samples to ±0.7 regardless
   * of how loud the filter rings, so oscBass can never push the bus past
   * unity even when summed with a loud song underneath.
   */
  startOscBass(freq = 55, level = 0.45): () => void {
    if (!this.enabled) return () => {};
    const chip = this._chipSynths();
    if (chip) {
      return chip.startOscBass();
    }
    const ctx = this.context;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = Math.max(30, Math.min(200, freq));
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = Math.max(30, Math.min(200, freq));
    filt.Q.value = 18;  // self-oscillation territory
    const env = ctx.createGain();
    env.gain.value = 0;
    // Hard soft-clip stage — tanh curve that caps the branch output near
    // ±0.4 regardless of how loud the Q=18 filter's resonance rings.
    // Provides headroom for summation with the song without cutting off
    // the resonant character. Localized to this branch so it only
    // affects oscBass's contribution; the song's own dynamics pass
    // through the rest of the bus untouched.
    const softClip = ctx.createWaveShaper();
    const clipCurve = new Float32Array(2049);
    for (let i = 0; i < clipCurve.length; i++) {
      const x = (i / (clipCurve.length - 1)) * 2 - 1;  // -1..1
      clipCurve[i] = 0.4 * Math.tanh(x * 2.5);
    }
    softClip.curve = clipCurve;
    softClip.oversample = '2x';
    osc.connect(filt);
    filt.connect(env);
    env.connect(softClip);
    softClip.connect(this.return_);
    // X11 references the level to the programme; the 0.6 ceiling stays on top
    // of it. That clamp is not about loudness, it is headroom: this branch
    // feeds a Q=18 self-oscillating lowpass whose ringing does not scale
    // linearly with post-filter gain, so the ceiling and the soft-clip below
    // are both load-bearing (2026-04-20 untested-FX sweep).
    const peak = Math.min(0.6, generatedPeak('oscBass', level));
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.08);
    osc.start(now);
    return () => {
      const release = ctx.currentTime;
      try {
        env.gain.cancelScheduledValues(release);
        env.gain.setValueAtTime(env.gain.value, release);
        env.gain.linearRampToValueAtTime(0, release + 0.2);
      } catch { /* ok */ }
      setTimeout(() => {
        try { osc.stop(); osc.disconnect(); filt.disconnect(); env.disconnect(); softClip.disconnect(); } catch { /* ok */ }
      }, 300);
    };
  }

  /**
   * Cross-fed Stereo Doubler — inject a ~20ms delayed copy of the bus input
   * panned opposite with cross-feedback between the channels. Mono content
   * reads as wide stereo via Haas + comb-filter character. Classic dub
   * widening trick quoted by Dan D.N.A. in the Dub Scrolls.
   */
  startStereoDoubler(delayMs = 20, feedback = 0.3, wet = 0.6): () => void {
    if (!this.enabled) {
      console.warn('[DubBus] startStereoDoubler ignored — bus disabled');
      return () => {};
    }
    console.log(`[DubBus] stereoDoubler ▶ delay=${delayMs}ms fb=${feedback.toFixed(2)} wet=${wet.toFixed(2)}`);
    const ctx = this.context;
    const now = ctx.currentTime;
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);
    const delayL = ctx.createDelay(0.1);
    const delayR = ctx.createDelay(0.1);
    delayL.delayTime.value = delayMs / 1000;
    delayR.delayTime.value = delayMs / 1000;
    const fbL = ctx.createGain(); fbL.gain.value = Math.max(0, Math.min(0.7, feedback));
    const fbR = ctx.createGain(); fbR.gain.value = Math.max(0, Math.min(0.7, feedback));
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0;
    // Topology:
    //   input → splitter →
    //     L → delayL → merger(R)   + fb to delayR
    //     R → delayR → merger(L)   + fb to delayL
    //   merger → wetGain → return_ (parallel, so dry stays intact)
    try {
      Tone.connect(this.input, splitter as unknown as Tone.InputNode);
    } catch { /* ok */ }
    splitter.connect(delayL, 0);
    splitter.connect(delayR, 1);
    delayL.connect(merger, 0, 1);
    delayR.connect(merger, 0, 0);
    delayL.connect(fbL); fbL.connect(delayR);
    delayR.connect(fbR); fbR.connect(delayL);
    merger.connect(wetGain);
    wetGain.connect(this.wetLift); // a copy of the send-fed input: lifted with the chain
    wetGain.gain.setValueAtTime(0, now);
    wetGain.gain.linearRampToValueAtTime(Math.max(0, Math.min(1, wet)), now + 0.1);
    return () => {
      const release = ctx.currentTime;
      try {
        wetGain.gain.cancelScheduledValues(release);
        wetGain.gain.setValueAtTime(wetGain.gain.value, release);
        wetGain.gain.linearRampToValueAtTime(0, release + 0.2);
      } catch { /* ok */ }
      setTimeout(() => {
        try { splitter.disconnect(); delayL.disconnect(); delayR.disconnect(); fbL.disconnect(); fbR.disconnect(); merger.disconnect(); wetGain.disconnect(); } catch { /* ok */ }
      }, 300);
    };
  }

  /**
   * Tubby Scream — route the spring return back into the spring input
   * through a sweepable bandpass, so the reverb drives itself into
   * self-oscillation at the band center. Sweeping the center from low to
   * high produces the signature "crying metal" scream that rises in pitch
   * while ramping up in amplitude. Release kills the feedback loop.
   */
  startTubbyScream(
    centerHz = 900,
    topHz = 2600,
    sweepSec = 3,
    feedbackAmount = 2.2,
  ): () => void {
    console.log(`[DubBusCtrl] startTubbyScream(center=${centerHz}Hz, top=${topHz}Hz, sweep=${sweepSec}s, fb=${feedbackAmount})`);
    if (!this.enabled) return () => {};
    const ctx = this.context;
    const now = ctx.currentTime;
    // Tap spring output → bandpass → gain → back into spring input.
    // Self-oscillation requires LOOP GAIN > 1.0 at resonance; with spring
    // dry/wet ~0.55 and unity bandpass, the tap MUST exceed 1.0 to build.
    // Cap at 1.8 — above that the loop saturates too hard and sounds
    // like harsh noise instead of the metallic cry.
    const tap = ctx.createGain();
    tap.gain.value = 0;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.max(100, centerHz);
    // Q=2.2 gives the metallic scream character without driving the filter
    // into numerical instability during connect+ramp. Q>=3 on a bandpass
    // inside a loop-gain>1 feedback path triggers Chromium's
    // "BiquadFilterNode: state is bad" coefficient-blowup detection on
    // every fire (poles sit too close to the unit circle).
    bp.Q.value = 1.6;  // lower Q = wider, warmer resonance; 2.2 was too sharp/icy
    // Cap at 1.8 — above this the loop saturates into harsh metallic noise
    // (Chromium filter instability + hard clipping). Default 1.3 gives a warm
    // resonant squeal; 1.8 is the hard ceiling for "still musical."
    const fbAmt = Math.max(0, Math.min(1.8, feedbackAmount));
    // Hold the feedback at 0 for 30 ms after connect so the bandpass has
    // at least a few render quanta of clean signal to reach steady state
    // before the loop closes at gain > 1. Without this hold, the filter
    // state blows up in the first ~3 ms of the fire and Chromium resets
    // it to zero (audible click + warning).
    tap.gain.setValueAtTime(0, now);
    tap.gain.setValueAtTime(0, now + 0.03);
    tap.gain.linearRampToValueAtTime(fbAmt, now + 0.23);
    // Boost spring wet just enough to sustain feedback — keep it below 0.65
    // so the scream is warm, not dominating the whole mix.
    // If the cache is in the post-release flush state (~0), fall back to the
    // user's current setting so a rapid double-fire doesn't capture 0 and
    // restore the spring to silence on the second release.
    const cached = this._springWetCache;
    const priorWet = cached < 0.1 ? this.settings.springWet : cached;
    this._setSpringWet(Math.min(0.65, Math.max(priorWet, 0.45)));
    // Sweep center frequency over sweepSec — rising whine
    bp.frequency.cancelScheduledValues(now);
    bp.frequency.setValueAtTime(Math.max(100, centerHz), now);
    bp.frequency.exponentialRampToValueAtTime(Math.max(100, topHz), now + sweepSec);
    // Tape saturation INSIDE the loop. With loop gain > 1 and nothing to
    // bound it, the oscillation grew without limit: measured 2026-09-27, the
    // spring output reached 3.6e12 within 3 s of the fire, then NaN — and the
    // spring's state kept the NaN after release, so the bus return and the
    // master read 0 until a page reload ("tubbyScream can kill the master").
    // A real Tubby loop runs through tape and console, which saturate: the
    // squeal settles at the saturation level instead of growing. The curve
    // caps what re-enters the spring at +-1 however hard the loop drives.
    const loopSat = ctx.createWaveShaper();
    loopSat.curve = makeTapeSatCurve(0.6);
    try {
      // Get spring output via Tone ref; connect to bandpass then back to spring input
      const springOut = (this.spring as unknown as { output: Tone.ToneAudioNode }).output;
      Tone.connect(springOut, bp as unknown as Tone.InputNode);
      bp.connect(tap);
      tap.connect(loopSat);
      Tone.connect(loopSat, this.spring.input as unknown as Tone.InputNode);
      console.log('[DubBus] tubbyScream ▶ wired spring→bp→tap→sat→spring, fb=' + fbAmt.toFixed(2) + ' Q=' + bp.Q.value.toFixed(1));
    } catch (err) {
      console.warn('[DubBus] tubbyScream wire failed:', err);
      return () => {};
    }
    // Seed the feedback loop with a brief noise burst — without any signal
    // in the spring the loop has nothing to amplify even with gain > 1.0
    // (digital silence stays zero). 20ms filtered-noise kick gets the
    // self-oscillation going.
    try {
      const seedBuf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.008), ctx.sampleRate);
      const seedData = seedBuf.getChannelData(0);
      // Decaying noise burst — quieter over time so the initial "tick"
      // is softer; loop will amplify it once running.
      for (let i = 0; i < seedData.length; i++) {
        const env = Math.exp(-i / (seedData.length * 0.4));
        seedData[i] = (Math.random() * 2 - 1) * env * 0.2;
      }
      const seedSrc = ctx.createBufferSource();
      seedSrc.buffer = seedBuf;
      const seedGain = ctx.createGain();
      // Referenced to the programme, like every other generated source.
      //
      // `GENERATED_PRESENCE.tubbyScream` existed but nothing ever read it — the
      // seed was a flat 0.15 whatever the music was doing. Trimming that table
      // entry on 2026-09-21 to answer "scream is too loud" therefore changed
      // NOTHING, which is worth stating plainly: the entry was dead, and an
      // audit found it rather than the ear.
      // Scaled against the flat value it replaces, so the presence number keeps
      // meaning what it does for the other moves.
      seedGain.gain.value = 0.15 * (generatedPeak('tubbyScream') / SILENT_PROGRAMME_PEAK);
      seedSrc.connect(seedGain);
      Tone.connect(seedGain, this.spring.input as unknown as Tone.InputNode);
      seedSrc.start(now);
      seedSrc.stop(now + 0.04);
      seedSrc.onended = () => { try { seedGain.disconnect(); } catch { /* ok */ } };
    } catch { /* ok */ }
    return () => {
      const release = ctx.currentTime;
      // Kill feedback gain IMMEDIATELY — a long ramp lets the loop keep
      // building energy in the spring and risks drowning the mix on release.
      try {
        tap.gain.cancelScheduledValues(release);
        tap.gain.setValueAtTime(0, release);
      } catch { /* ok */ }
      // Disconnect loop nodes right away (no setTimeout).
      try { bp.disconnect(); tap.disconnect(); loopSat.disconnect(); } catch { /* ok */ }
      // Flush the spring's accumulated ring-out energy by momentarily
      // zeroing spring wet, then restoring. Without this the self-oscillation
      // tail rings for several seconds and saturates the sidechain compressor.
      try { this._setSpringWet(0); } catch { /* ok */ }
      setTimeout(() => {
        try { this._setSpringWet(priorWet); } catch { /* ok */ }
      }, 120);
    };
  }

  /**
   * Reverb→Delay order swap. When `reverseOrder` is true, the chain runs
   * spring → echo instead of the default echo → spring. Research: "reverb
   * then delay = whole room repeated" — delay AFTER reverb captures the
   * reverberant space and echoes THAT, producing a distinct geometry from
   * the conventional delay-into-reverb which just adds reverb to echoed
   * taps.
   *
   * Live-switchable: mute → disconnect → reconnect → unmute. Web Audio
   * topology changes settle at the next processing quantum (~3 ms at
   * 44.1 kHz), so a straight disconnect → connect left BOTH routings
   * (echo→spring AND spring→echo) momentarily live. With high echo
   * feedback + high spring Q that's enough to spark audible
   * self-oscillation before the new topology takes over. Muting
   * return_.gain across the splice eliminates the feedback path —
   * total dip is ~50 ms of wet bus, well within dub tolerance.
   */
  setChainOrder(order: 'echoSpring' | 'springEcho' | 'parallel'): void {
    console.log(`[DubBusCtrl] setChainOrder(${order})`);
    if (order === this._chainOrder) return;
    this._snap(`pre-setChainOrder(${order})`);

    // Crossfade the routing, never quiesce it. The old version ramped return
    // and input to 0, spliced, and ramped back: a ~45 ms hole in the wet mix
    // (and in what the echo recorded) on every Perry persona switch. Graph
    // edits are not atomic in Chrome, so a disconnect/connect splice can also
    // land a render quantum half-wired. Every order-dependent edge goes through
    // its own gate: the new order's gates open on a sin curve while the old
    // ones close on a cos curve, so the wet path holds level throughout.
    // Return and input stay untouched.
    //
    // Both echo<->spring edges are half open mid-fade, so feedback is held at
    // 0 for the crossfade to keep that loop from building up. A reorder inside
    // the fade window hands on the feedback held when the first one began.
    const ctx = this.context;
    const held = this._chainOrderHeldGains;
    const priorFeedbackGain = held?.feedback ?? this.feedback.gain.value;
    this._chainOrderHeldGains = { feedback: priorFeedbackGain };
    const version = ++this._routingVersion;
    const now = ctx.currentTime;
    try {
      const fb = this.feedback.gain;
      fb.cancelScheduledValues(now);
      fb.setValueAtTime(fb.value, now);
      fb.linearRampToValueAtTime(0, now + 0.02);
      fb.setValueAtTime(0, now + CHAIN_XFADE_SEC);
      fb.linearRampToValueAtTime(priorFeedbackGain, now + CHAIN_XFADE_SEC + 0.02);
    } catch { /* ok */ }

    const leaving = [...this._coreGates];
    for (const e of leaving) {
      const g = e.g.gain;
      const from = g.value;
      g.cancelScheduledValues(now);
      try {
        g.setValueCurveAtTime(CHAIN_FADE_OUT.map((v) => v * from), now, CHAIN_XFADE_SEC);
      } catch {
        g.setValueAtTime(from, now);
        g.linearRampToValueAtTime(0, now + CHAIN_XFADE_SEC);
      }
    }
    try {
      this._applyCoreRouting(order, CHAIN_FADE_IN);
    } catch (err) {
      console.warn('[DubBus] setChainOrder swap failed:', err);
    }

    setTimeout(() => {
      if (this._disposed) return;
      for (const e of leaving) if (this._coreGates.has(e)) this._dropGate(e);
      if (this._routingVersion === version) this._chainOrderHeldGains = null;
    }, CHAIN_XFADE_SEC * 1000 + 50);
  }

  /**
   * JA Press vinyl degradation level. `level10` is 0-10; 0 = clean, 10 =
   * gutter-scraped Jamaican 7". Drives every stage of the vinyl chain:
   *   - Wow LFO depth (pitch drift from warped groove)
   *   - Rumble boost (sub-bass tonearm vibration)
   *   - HF roll-off (worn stylus + compressed 7" mastering)
   *   - Surface noise (constant pink hiss)
   *   - Random click/pop generator (stochastic impulses)
   *   - L/R balance drift (off-center groove)
   *
   * All params scale non-linearly (cubed) so levels 1-3 are SUBTLE wear
   * and 7-10 is SEVERE shit pressing. Live-updatable; 20 ms smoothing.
   */
  setVinylLevel(level10: number): void {
    this._desiredVinylLevel = Math.max(0, Math.min(10, level10));
    this._applyVinylLevel();
  }

  /**
   * Apply the vinyl chain at the level the bus state actually allows.
   *
   * The vinyl chain is wired POST-MASTER (`this.master -> vinylEffect ->
   * vinylOutputNode`), so it is not silenced by the input gate, the echo /
   * spring zeroing, or `return_.gain` that the disable path uses. Left to
   * itself it keeps colouring and generating after the bus is switched off —
   * and the JA slider is disabled while the bus is off, so the user has no way
   * to turn it down. Disabling the bus must silence everything the bus makes.
   */
  private _applyVinylLevel(): void {
    this._writeVinylLevel(resolveVinylLevel(this.enabled, this._desiredVinylLevel, this._vinylSpinning));
  }

  private _writeVinylLevel(level10: number): void {
    const l = Math.max(0, Math.min(10, level10));
    this.vinylLevel = l / 10;
    const lin = this.vinylLevel;
    const sq = lin * lin;
    const cubed = lin * lin * lin;
    // ToneArm physics — turntable motion + cartridge physics.
    const ta = this.toneArmEffect;
    if (ta) {
      try {
        ta.setWow(0.7 * sq);       // slow pitch wobble (one per rotation)
        ta.setCoil(0.35 * lin);    // cartridge Faraday induction distortion
        ta.setFlutter(0.55 * sq);  // fast AM wobble
        ta.setRiaa(0.3 * lin);     // RIAA curve blend
        ta.setStylus(0.6 * sq);    // HF rolloff from worn needle
        ta.setHiss(0.25 * lin);    // baseline surface hiss
        ta.setPops(0.9 * cubed);   // CLICK/POP density — main "dirty record" character
        ta.wet = l === 0 ? 0 : 1;
      } catch { /* ok */ }
    }
    // VinylNoise — additional surface defects layered on top.
    const vn = this.vinylEffect;
    if (vn) {
      try {
        vn.setDust(0.95 * sq);           // big clicks + crackles
        vn.setAge(0.8 * cubed);          // cumulative groove damage
        vn.setWornStylus(0.4 * sq);      // HF smear (avoid doubling w/ToneArm stylus)
        vn.setPinch(0.3 * lin);          // even-harmonic distortion
        vn.setInnerGroove(0.5 * sq);     // asymmetric waveshaping
        vn.setGhostEcho(0);              // 0 — keeps vinyl surface noise truly "outside
                                         // the record": no reverb/echo colouring on the
                                         // noise itself. The dub bus provides the space.
        vn.setDropout(0.6 * cubed);      // random amplitude dips
        vn.setWarp(0.4 * sq);            // multi-LFO pitch wobble
        vn.setEccentricity(0.5 * sq);    // rotation-rate drift
        vn.setStylusResonance(0.25 * lin);
        vn.setHiss(0);                    // ToneArm handles hiss, avoid doubling
        vn.setRiaa(0);                    // ditto
        vn.wet = l === 0 ? 0 : 1;
        vn.setPlaying(l > 0);
      } catch { /* ok */ }
    }
  }

  /** Enable/disable the chorus-on-master finisher. Ramps over 200 ms. */
  setMasterChorus(on: boolean): void {
    if (!this.masterChorusWet) return;
    const now = this.context.currentTime;
    try {
      this.masterChorusWet.gain.cancelScheduledValues(now);
      this.masterChorusWet.gain.setValueAtTime(this.masterChorusWet.gain.value, now);
      this.masterChorusWet.gain.linearRampToValueAtTime(on ? 0.45 : 0, now + 0.2);
    } catch { /* ok */ }
    for (const link of this.chorusLinks) link.set(on, 400);
  }

  /** Enable/disable the Club Simulator convolver on the WHOLE mix (the deck's
   *  CLUB button; a venue check). Uses the full generateIR soundSystem preset
   *  (2.5 s, 20 early reflections, 25 ms pre-delay), added at 0.82 on top of
   *  the dry mix. Not the same thing as `settings.clubSimEnabled`, which is a
   *  room on the echo RETURN only (return_ -> clubDry/clubWet). Measured
   *  2026-09-30: CLUB + master chorus on lifted 2-8 kHz by ~20 dB against the
   *  dry mix - "very reverby", and the bass reads as lost under it. */
  setClubSim(on: boolean): void {
    if (!this.masterConvolverWet) return;
    const ctx = this.context;
    const now = ctx.currentTime;
    clearTimeout(this._masterConvolverOff);
    if (on && !this._masterConvolverWired) {
      try {
        this.masterConvolver ??= createConvolution(ctx, generateIR(ctx, CLUB_IR_PRESETS.soundSystem));
        this.masterConvolverDry.connect(this.masterConvolver.input);
        this.masterConvolver.output.connect(this.masterConvolverWet);
        this._masterConvolverWired = true;
      } catch (err) {
        console.warn('[DubBus] club-sim convolver init failed:', err);
        return;
      }
    }
    try {
      this.masterConvolverWet.gain.cancelScheduledValues(now);
      this.masterConvolverWet.gain.setValueAtTime(this.masterConvolverWet.gain.value, now);
      this.masterConvolverWet.gain.linearRampToValueAtTime(on ? 0.82 : 0, now + 0.3);
    } catch { /* ok */ }
    if (on || !this._masterConvolverWired) return;
    // Faded out: take the whole mix off its input, or it convolves unheard until the page closes.
    const convolver = this.masterConvolver!;
    this._masterConvolverOff = setTimeout(() => {
      if (this._disposed) return;
      this._masterConvolverWired = false;
      try { this.masterConvolverDry.disconnect(convolver.input); } catch { /* ok */ }
      try { convolver.output.disconnect(this.masterConvolverWet); } catch { /* ok */ }
    }, 320);
  }

  /** Puts the club room between the echo return and its wet gain. */
  private _wireClubConvolver(presetName: string): void {
    if (!this.clubConvolver) {
      const preset = CLUB_IR_PRESETS[presetName] ?? CLUB_IR_PRESETS.soundSystem;
      this.clubConvolver = createConvolution(this.context, generateIR(this.context, preset));
      this._clubSimPreset = presetName;
    }
    this.return_.connect(this.clubConvolver.input);
    this.clubConvolver.output.connect(this.clubWet);
    this._clubConvolverWired = true;
  }

  /**
   * Sweep the master-insert LPF down to `targetHz` over `downSec`, hold for
   * `holdSec`, then open back to 18 kHz (bypass). Used by transportTapeStop
   * to mask LibOpenMPT's resampler aliasing at extreme slowdown — high
   * frequencies that would read as "bit-crush" get rolled off the master
   * output during the wind-down.
   */
  sweepMasterLpf(targetHz = 400, downSec = 0.8, holdSec = 0.2): void {
    if (!this.masterLpf) return;
    const now = this.context.currentTime;
    const f = this.masterLpf.frequency;
    try {
      f.cancelScheduledValues(now);
      f.setValueAtTime(f.value, now);
      f.exponentialRampToValueAtTime(Math.max(100, targetHz), now + downSec);
    } catch { /* ok */ }
    const restore = setTimeout(() => {
      this.throwTimers.delete(restore);
      try {
        const t = this.context.currentTime;
        f.cancelScheduledValues(t);
        f.setValueAtTime(f.value, t);
        f.exponentialRampToValueAtTime(18000, t + 0.35);
      } catch { /* ok */ }
    }, (downSec + holdSec) * 1000);
    this.throwTimers.add(restore);
  }

  /**
   * Hold-to-stop variant: sweeps LPF + return gain down immediately, stays
   * collapsed until the returned disposer is called (on pointer-up), then
   * restores. Used by the HOLD "Tape Stop" button.
   */
  startTapeHold(downSec = 0.4): () => void {
    if (!this.enabled) return () => {};
    const now = this.context.currentTime;
    const baselineReturn = this.settings.returnGain;
    const baselineRate = this.settings.echoRateMs;
    let disposed = false;
    try {
      const f = this.lpf.frequency;
      f.cancelScheduledValues(now);
      f.setValueAtTime(f.value, now);
      f.exponentialRampToValueAtTime(100, now + downSec);
      const rg = this.return_.gain;
      rg.cancelScheduledValues(now);
      rg.setValueAtTime(rg.value, now);
      rg.linearRampToValueAtTime(0, now + downSec);
      this.announceHeld('dub.returnGain', 0);
    } catch { /* ok */ }

    return () => {
      if (disposed) return;
      disposed = true;
      if (this._disposed) return;
      const t2 = this.context.currentTime;
      try {
        const f = this.lpf.frequency;
        f.cancelScheduledValues(t2);
        f.setValueAtTime(f.value, t2);
        f.exponentialRampToValueAtTime(20000, t2 + 0.2);
        this.echo.setRate(baselineRate);
        const rg = this.return_.gain;
        rg.cancelScheduledValues(t2);
        rg.setValueAtTime(rg.value, t2);
        rg.linearRampToValueAtTime(this.enabled ? baselineReturn : 0, t2 + 0.12);
        this.releaseHeldAnnouncement('dub.returnGain', this.enabled ? baselineReturn : 0);
      } catch { /* ok */ }
    };
  }

  tapeStop(downSec = 0.6, holdSec = 0.15): void {
    if (!this.enabled) return;
    const now = this.context.currentTime;
    const baselineReturn = this.settings.returnGain;
    const baselineRate = this.settings.echoRateMs;
    try {
      // LPF sweep down
      const f = this.lpf.frequency;
      f.cancelScheduledValues(now);
      f.setValueAtTime(f.value, now);
      f.exponentialRampToValueAtTime(100, now + downSec);
      // Echo rate ramp up — stepped calls so setRate's internal ramps stack
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        const v = baselineRate + (baselineRate * 1.5) * (i / steps);
        const t = setTimeout(() => {
          this.throwTimers.delete(t);
          try { this.echo.setRate(Math.min(1500, v)); } catch { /* ok */ }
        }, (downSec * 1000) * (i / steps));
        this.throwTimers.add(t);
      }
      // Return gain to 0 in the final 15% — the muffled drop-off
      const rg = this.return_.gain;
      rg.cancelScheduledValues(now);
      rg.setValueAtTime(rg.value, now);
      rg.linearRampToValueAtTime(rg.value, now + downSec * 0.85);
      rg.linearRampToValueAtTime(0, now + downSec);
      this.announceHeld('dub.returnGain', 0);
    } catch { /* ok */ }

    // Restore after hold window
    const restoreAt = setTimeout(() => {
      this.throwTimers.delete(restoreAt);
      if (this._disposed) return;
      const t2 = this.context.currentTime;
      try {
        const f = this.lpf.frequency;
        f.cancelScheduledValues(t2);
        f.setValueAtTime(f.value, t2);
        f.exponentialRampToValueAtTime(20000, t2 + 0.15);
        this.echo.setRate(baselineRate);
        const rg = this.return_.gain;
        rg.cancelScheduledValues(t2);
        rg.setValueAtTime(rg.value, t2);
        rg.linearRampToValueAtTime(this.enabled ? baselineReturn : 0, t2 + 0.08);
        this.releaseHeldAnnouncement('dub.returnGain', this.enabled ? baselineReturn : 0);
      } catch { /* ok */ }
    }, (downSec + holdSec) * 1000);
    this.throwTimers.add(restoreAt);
  }

  /**
   * Fire a short white-noise burst straight into the bus input. Shaped by a
   * fast attack-decay envelope so it reads as a "crack" not a "shhh". The
   * burst inherits whatever processing the bus currently has — spring
   * reverb catches the tail and adds the classic metal-tank ping that
   * makes snare/hihat accents come alive in dub.
   *
   * @param durationMs  Total duration of the noise burst (default 40ms)
   * @param level       Peak gain 0..1 (default 0.6)
   */
  fireNoiseBurst(durationMs = 80, level = 1.0): void {
    if (!this.enabled) return;
    const chip = this._chipSynths();
    if (chip) {
      chip.fireSnare(durationMs);
      return;
    }
    try {
      const ctx = this.context;
      const sr = ctx.sampleRate;
      const frames = Math.ceil((durationMs + 30) * sr / 1000);
      const buf = ctx.createBuffer(1, frames, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      // Bandpass filter @ 3.5 kHz with low Q so it covers 2-6 kHz — that's
      // where snare snap + stick-attack energy lives. Makes the burst read
      // as a real snare crack rather than broadband hiss.
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 3500;
      bp.Q.value = 0.7;
      // Highpass on top to kill any low-end rumble leaking through
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1500;
      hp.Q.value = 0.5;
      src.connect(bp);
      bp.connect(hp);
      // Envelope — 1ms attack, fast exp decay
      const env = ctx.createGain();
      env.gain.value = 0;
      hp.connect(env);
      const peak = generatedPeak('noiseBurst', level);
      const now = ctx.currentTime;
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.001);
      env.gain.setTargetAtTime(0, now + 0.001, durationMs / 3000);
      // Path 1: bus input — echo/spring tail the crack
      const toInput = ctx.createGain();
      toInput.gain.value = 0.8;
      env.connect(toInput);
      toInput.connect(this.input);
      // Path 2: direct to return — guaranteed loud snap even if bus is damped
      const toReturn = ctx.createGain();
      toReturn.gain.value = 1.0;
      env.connect(toReturn);
      toReturn.connect(this.return_);
      src.start(now);
      src.stop(now + durationMs / 1000 + 0.03);
      src.onended = () => {
        try { bp.disconnect(); hp.disconnect(); env.disconnect(); toInput.disconnect(); toReturn.disconnect(); } catch { /* ok */ }
      };
    } catch { /* best-effort */ }
  }

  startTapeWobble(depthMs = 30, rateHz = 2.5): () => void {
    const baseline = this.settings.echoRateMs;
    console.log(`[DubBus] tapeWobble ▶ depth=${depthMs}ms rate=${rateHz}Hz baseline=${baseline}ms`);
    const period = 1000 / Math.max(0.05, rateHz);
    const stepMs = Math.max(16, period / 16);  // 16 steps per cycle, ≥16ms
    let phase = 0;
    const handle = setInterval(() => {
      phase += stepMs / period;
      const rate = baseline + Math.sin(phase * Math.PI * 2) * depthMs;
      try { this.echo.setRate(Math.max(20, rate)); } catch { /* ok */ }
    }, stepMs);
    this.wobbleHandles.add(handle);
    return () => {
      clearInterval(handle);
      this.wobbleHandles.delete(handle);
      try { this.echo.setRate(baseline); } catch { /* ok */ }
    };
  }

  /** The analysis store's file hash the auto EQ was last applied for. */
  private _autoEqAppliedFor: string | null = null;

  /**
   * Apply the finished analysis, if it is one this bus has not applied yet.
   * Called on the store's transition to `ready` AND when the bus is enabled:
   * the subscription alone fired only on the transition, so an analysis that
   * finished while the bus was off was never applied, and the EQ tab kept
   * saying "no analysis" for a song whose analysis was ready (ledger L25).
   */
  private _applyReadyAnalysis(): void {
    if (!this.settings.enabled) return;
    const st = useTrackerAnalysisStore.getState();
    if (st.analysisState !== 'ready' || !st.currentAnalysis) return;
    if (st.currentFileHash && st.currentFileHash === this._autoEqAppliedFor) return;
    this._autoEqAppliedFor = st.currentFileHash;
    void this._applyAutoEQ(st.currentAnalysis);
  }

  private async _applyAutoEQ(
    analysis: import('@/stores/useTrackerAnalysisStore').FullAnalysisResult
  ): Promise<void> {
    try {
      const hints = buildInstrumentHints();
      const { params, genre } = computeAutoEQ(analysis, hints, this.settings.autoEqStrength);

      // Apply EQ curve to the Fil4 return EQ
      if (params.hp) this.returnEQ.setHP(params.hp.enabled, params.hp.freq, params.hp.q);
      if (params.ls) this.returnEQ.setLowShelf(params.ls.enabled, params.ls.freq, params.ls.gain, params.ls.q ?? 0.8);
      if (params.hs) this.returnEQ.setHighShelf(params.hs.enabled, params.hs.freq, params.hs.gain, params.hs.q ?? 0.8);
      if (params.p) {
        params.p.forEach((band, i) => {
          this.returnEQ.setBand(i as 0|1|2|3, band.enabled, band.freq, band.bw ?? 1.0, band.gain);
        });
      }

      // Lo-fi detection and offline sample enhancement
      const instruments = useInstrumentStore.getState().instruments;
      const editorMode  = useFormatStore.getState().editorMode;
      const isLoFi = detectLoFiSources(editorMode, instruments);

      if (isLoFi && this._enhancer) {
        await this._enhancer.processLoFiSamples(instruments);
      } else if (!isLoFi) {
        this._enhancer?.clearProcessedCache();
      }

      // Mirror genre to settings for UI display
      this.settings = { ...this.settings, autoEqLastGenre: genre };

      // Notify user
      const strengthPct = Math.round(this.settings.autoEqStrength * 100);
      useNotificationStore.getState().addNotification({
        type: 'info',
        message: `Auto EQ — ${genre} · ${strengthPct}%${isLoFi ? ' · Enhanced' : ''}`,
      });
    } catch (err) {
      console.warn('[DubBus] Auto EQ failed:', err);
    }
  }

  /** Dispose and release all bus resources. */
  /** Unsubscribe every tap and the return's idle unplug (signalPresence). */
  private _releaseIdleTaps(): void {
    this._unsubReturnAttach?.();
    this._unsubReturnAttach = null;
    if (this._drainTimer) clearTimeout(this._drainTimer);
    this._drainTimer = null;
    this._unsubRecordSpinning?.();
    this._unsubRecordSpinning = null;
    if (this._vinylStopTimer) clearTimeout(this._vinylStopTimer);
    this._vinylStopTimer = null;
    this._probeUntaps.forEach((u) => u());
    this._stageUntaps.forEach((u) => u());
    this._preInsertUntap?.();
    this._probeUntaps = [];
    this._stageUntaps = [];
    this._preInsertUntap = null;
  }

  dispose(): void {
    this._sidechainRouter.dispose();
    this._releaseIdleTaps();
    this._stopTrimWatch();
    this._releasePreInsertProbe();
    for (const timer of this._heldAnnouncements.values()) clearInterval(timer);
    this._heldAnnouncements.clear();
    // The deferred master-insert rewire reconnects `source -> dest`. Left
    // running past teardown it restores an audio path through a disposed bus.
    //
    // Cancelling it is not enough on its own: the graph is still spliced
    // through this bus at that moment, so dropping the timer used to leave the
    // master with NO route to the destination — silence that survived stop,
    // play and disabling the bus. Do the rewire here instead of letting the
    // timer do it later.
    if (this.masterInsertPending !== null) {
      clearTimeout(this.masterInsertPending);
      this.masterInsertPending = null;
    }
    this._restoreMasterInsertPassthrough();
    // Forget where the insert went, so a late settings write cannot re-splice
    // a disposed bus back into the master path.
    this.masterInsertPoints = null;
    if (this._postEchoSatCurvePending !== null) {
      clearTimeout(this._postEchoSatCurvePending);
      this._postEchoSatCurvePending = null;
    }
    try { this._unsubIsolation?.(); } catch { /* ok */ }
    this._unsubIsolation = null;
    this._disposed = true;
    this._autoEQUnsub?.();
    this._autoEQUnsub = null;
    this._enhancer?.dispose();
    this._enhancer = null;
    if (_activeDubBus === this) _activeDubBus = null;
    // Detach from any mixer the bus was pulling deck taps from.
    this.detachDJMixer();
    for (const tap of this.deckTaps.values()) {
      try { tap.disconnect(); } catch { /* already disconnected */ }
    }
    this.deckTaps.clear();
    // Channel taps are owned by ChannelEffectsManager — just clear our registry.
    // The actual Tone.Gain nodes are disposed by ChannelEffectsManager.disposeAll().
    this.channelTaps.clear();
    this.channelTapBaselines.clear();
    for (const entry of this.wholeMixTaps.values()) {
      try { entry.disposeSource(); } catch { /* ok */ }
      try { entry.busGain.disconnect(); } catch { /* ok */ }
    }
    this.wholeMixTaps.clear();
    this._wholeMixFx?.dispose();
    this._wholeMixFx = null;
    this.wholeMixShape.dispose();
    // Deck-channel taps are OWNED by the bus (we created the busGain).
    // Tear down every entry: disconnect the source side, disconnect the
    // bus gain, clear the map.
    for (const entry of this.deckChannelTaps.values()) {
      try { entry.disposeSource(); } catch { /* ok */ }
      try { entry.busGain.disconnect(); } catch { /* ok */ }
    }
    this.deckChannelTaps.clear();
    // Cancel any in-flight dub action releasers + pending throw timers before
    // tearing nodes down — otherwise late-firing timers try to cancelScheduledValues
    // on disposed AudioParams and spam the console with errors.
    for (const h of this.wobbleHandles) clearInterval(h);
    this.wobbleHandles.clear();
    // Tear down the reverse-capture tap + its silencer if they were allocated
    endWorklet(this.reverseCapture);
    try { this.reverseCaptureSilencer?.disconnect(); } catch { /* ok */ }
    this.reverseCapture = null;
    this.reverseCaptureSilencer = null;
    for (const t of this.throwTimers) clearTimeout(t);
    this.throwTimers.clear();
    this.feedbackBoosts.clear();
    this.tapeThrows = 0;
    clearAllPendingThrows();
    this.actionReleasers.clear();
    // Stop the pink noise source first so it doesn't keep the graph alive.
    try { this.noise.stop(); } catch { /* may already be stopped */ }
    try { this.noise.disconnect(); } catch { /* ok */ }
    try { this.noiseGain.disconnect(); } catch { /* ok */ }
    try { this.input.disconnect(); } catch { /* already disconnected */ }
    try { this.hpf.disconnect(); } catch { /* ok */ }
    try { this.tapeSat.disconnect(); } catch { /* ok */ }
    try { this.feedback.disconnect(); } catch { /* ok */ }
    try { this.sidechain.disconnect(); } catch { /* ok */ }
    try { this.glue.disconnect(); } catch { /* ok */ }
    try { this.sweepDry.disconnect(); } catch { /* ok */ }
    try { this.sidechainTrim.disconnect(); } catch { /* ok */ }
    try { this.glueTrim.disconnect(); } catch { /* ok */ }
    try { this.lpf.disconnect(); } catch { /* ok */ }
    try { this.return_.disconnect(); } catch { /* ok */ }
    try { this.extFeedbackDelay.disconnect(); } catch { /* ok */ }
    try { this.extFeedbackShelfComp.disconnect(); } catch { /* ok */ }
    try { this.inputClip.disconnect(); } catch { /* ok */ }
    try { this.clubConvolver?.dispose(); } catch { /* ok */ }
    try { this.masterConvolver?.dispose(); } catch { /* ok */ }
    try { this.spring.dispose(); } catch { /* ok */ }
    try { this.echo.dispose(); } catch { /* ok */ }
    this._teardownPlateStage();
    this.stopEQSweep();
    try { this.returnEQ.dispose(); } catch { /* ok */ }
    try { this.phaser.dispose(); } catch { /* ok */ }
    try { this.ringMod.dispose(); } catch { /* ok */ }
    try { this.lofi.dispose(); } catch { /* ok */ }
    // SID dub synths
    if (this._sidSynths) {
      this._sidSynths.dispose();
      this._sidSynths = null;
      this._sidSynthsLoaded = false;
    }
    this._chipSynthsDisposed = true;
    this._furnaceSynths?.dispose();
    this._furnaceSynths = null;
  }
}
