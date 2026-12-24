/**
 * DubEchoEngine — common interface for swappable DubBus echo engines.
 *
 * The DubBus talks to whatever echo is installed via this interface:
 *   setRate(ms)           — delay time
 *   setIntensity(0-1)     — feedback (with smoothing)
 *   setIntensityInstant() — feedback kill (panic, no ramp)
 *   wet                   — dry/wet mix
 *   connect / dispose     — Tone.js audio graph lifecycle
 *
 * Adapters below translate these calls into each effect's native API.
 */

import * as Tone from 'tone';
import { SpaceEchoEffect } from '../effects/SpaceEchoEffect';
import { RE201Effect } from '../effects/RE201Effect';
import { AnotherDelayEffect } from '../effects/AnotherDelayEffect';
import { RETapeEchoEffect } from '../effects/RETapeEchoEffect';
import { TapeEcho2Effect } from '../effects/TapeEcho2Effect';
import { TapeDelayEffect, TAPE_ECHO_PARAMS, type TapeEchoParam } from '../effects/TapeDelayEffect';
import { watchBuiltInEffect } from '../factories/effectLoadNotice';
import { TAPE_ECHO_PRESETS, type TapeEchoPreset } from '../../constants/tapeEchoPresets';
import type { DubBusSettings } from '../../types/dub';
import { DEFAULT_DUB_BUS, RE201_DELAY_MODES } from '../../types/dub';

export interface DubEchoEngine {
  readonly input: Tone.Gain;
  readonly output: Tone.Gain;
  setRate(ms: number): void;
  setIntensity(amount: number): void;
  setIntensityInstant(amount: number): void;
  /** In-feedback HPF — strips sub rumble per echo pass (RE-201 tape-head gap). */
  setFeedbackHpf(hz: number): void;
  /** In-feedback LPF — progressively darkens each repeat (tape-head wear). */
  setFeedbackLpf(hz: number): void;
  /** RE-201 mode selector (1-12). Only meaningful for SpaceEcho engine. */
  setMode(mode: number): void;
  get wet(): number;
  set wet(value: number);
  connect(dest: Tone.InputNode): this;
  dispose(): this;
  /** What the engine is actually running with, for diagnostics. */
  describe?(): Record<string, unknown>;
}

/**
 * Echo level per engine on the bus: each engine's echo at unity with its
 * input (intensity 0.3, echoWet 1, measured live 2026-09-30 with
 * measure_dub_bus_stages: Space Echo -9.4 dB, RE-201 +0.8, AnotherDelay
 * +5.2, RE-Tape Echo -2.9). Put on the engine's wet path.
 *
 * These first matched the engines DOWN to the Space Echo; the RE-201 lost
 * 10.2 dB and every move a RE-201 persona (Tubby) threw into the echo with
 * it - "i can hardly hear any of the moves etc the persona performs now".
 * Unity is the rule the bus's other stages follow.
 */
export const ECHO_ENGINE_TRIM_DB = {
  spaceEcho: 9.4,
  re201: -0.8,
  anotherDelay: -5.2,
  reTapeEcho: 2.9,
  tapeEcho2: 0, // shortcut: unmeasured, unity assumed; measure with measure_dub_bus_stages like the others
  tapeDelay: 1.9, // measured offline on the real worklet (pink noise, Dub Echo wear, intensity 0.3): -1.9 dB; dubTapeDelayEngine.test.ts
} as const;
const trimGain = (engine: keyof typeof ECHO_ENGINE_TRIM_DB) => 10 ** (ECHO_ENGINE_TRIM_DB[engine] / 20);

// ─── SpaceEcho adapter ──────────────────────────────────────────────────

/**
 * The first playing head (1-3) of a Space Echo head mode; the heads sit at 1x,
 * 2x and 3x head 1's time (SpaceEchoEffect.setMode / setRate).
 *
 * The bus's echo rate is the first repeat you hear. Handing it to the engine as
 * head 1's time put the first repeat of the default mode (4, heads 2 + 3) at
 * twice the Rate knob and twice the synced note value; echoRateIsFirstRepeat.test.ts.
 */
export function spaceEchoLeadingHead(mode: number): number {
  if ([1, 5, 8, 10, 11].includes(mode)) return 1;
  if ([2, 4, 6, 9].includes(mode)) return 2;
  if ([3, 7].includes(mode)) return 3;
  return 1; // 12, reverb only
}

export class SpaceEchoAdapter implements DubEchoEngine {
  private fx: SpaceEchoEffect;
  private rateMs: number;
  private mode: number;
  get input() { return this.fx.input; }
  get output() { return this.fx.output; }

  constructor(settings: DubBusSettings) {
    this.rateMs = settings.echoRateMs;
    this.mode = settings.echoMode ?? 4;
    this.fx = new SpaceEchoEffect({
      mode: this.mode,
      rate: this.rateMs / spaceEchoLeadingHead(this.mode),
      intensity: settings.echoIntensity,
      echoVolume: 0.7,
      reverbVolume: 0.3,
      bass: 2,
      treble: -2,
      wow: 0.35,
      wet: settings.echoWet,
      feedbackHpfHz: settings.echoFeedbackHpfHz,
      feedbackLpfHz: settings.echoFeedbackLpfHz,
    });
    this.fx.setWetPathGain(trimGain('spaceEcho'));
  }

  setRate(ms: number): void { this.rateMs = ms; this.fx.setRate(ms / spaceEchoLeadingHead(this.mode)); }
  describe(): Record<string, unknown> { return { engine: 'spaceEcho', ...this.fx.describe(), rateMs: this.rateMs }; }
  setIntensity(amount: number): void { this.fx.setIntensity(amount); }
  setIntensityInstant(amount: number): void { this.fx.setIntensityInstant(amount); }
  setFeedbackHpf(hz: number): void { this.fx.setFeedbackHpf(hz); }
  setFeedbackLpf(hz: number): void { this.fx.setFeedbackLpf(hz); }
  setMode(mode: number): void {
    this.mode = Math.max(1, Math.min(12, mode));
    this.fx.setMode(this.mode);
    this.fx.setRate(this.rateMs / spaceEchoLeadingHead(this.mode)); // keep the first repeat at the bus rate
  }
  get wet() { return this.fx.wet; }
  set wet(v: number) { this.fx.wet = v; }
  connect(dest: Tone.InputNode): this { this.fx.connect(dest); return this; }
  dispose(): this { this.fx.dispose(); return this; }
}

// ─── RE-201 adapter ─────────────────────────────────────────────────────

/**
 * The RE-201 engine intensity for the bus's intensity in a delay mode.
 *
 * The RE-201 sums every active head into its feedback at intensity x 0.85
 * each, so the loop gain grows with the head count: three heads at the bus's
 * 0.62 is ~1.6, and the echo built up until the tape saturation held it -
 * "re-201 it self oscillates? it gets stronger and stronger" (2026-09-30,
 * Tubby's mode 9). The bus's intensity is a loop gain; it is shared out over
 * the heads. The C++ keeps the machine's behaviour for the master effect.
 */
export function re201Intensity(busIntensity: number, delayMode: number): number {
  const heads = RE201_DELAY_MODES.find((m) => m.value === delayMode)?.heads ?? 1;
  return Math.max(0, Math.min(1, busIntensity)) / Math.max(1, heads);
}

/**
 * Head 1's time for a bus echo rate in an RE-201 delay mode. The heads read the
 * tape at 1x, 2x and 3x head 1 (RE201WASM.cpp), and the bus rate is the first
 * repeat you hear: modes 2 and 6 lead with head 2, mode 3 with head 3.
 */
export function re201HeadOneMs(busRateMs: number, delayMode: number): number {
  const leadingHead = delayMode === 3 ? 3 : delayMode === 2 || delayMode === 6 ? 2 : 1;
  return busRateMs / leadingHead;
}

export class RE201Adapter implements DubEchoEngine {
  private fx: RE201Effect;
  private rateMs: number;
  private busIntensity: number;
  private delayMode: number;
  get input() { return this.fx.input; }
  get output() { return this.fx.output; }

  constructor(settings: DubBusSettings) {
    this.busIntensity = settings.echoIntensity;
    this.delayMode = settings.re201DelayMode ?? DEFAULT_DUB_BUS.re201DelayMode;
    this.rateMs = settings.echoRateMs;
    this.fx = watchBuiltInEffect(new RE201Effect({
      delayMode: this.delayMode, // RE201_DELAY_MODES
      repeatRate: this.msToRepeatRate(settings.echoRateMs),
      intensity: re201Intensity(this.busIntensity, this.delayMode),
      echoVolume: 0.90,
      reverbVolume: 0.20,    // light internal spring — adds body without clashing with DubBus spring
      bass: 0.7,
      treble: 0.3,
      inputLevel: 1.0,       // unity gain — DubBus handles levels
      wet: settings.echoWet,
    }), 'RE201', 'Dub Bus Echo (RE-201)');
    this.fx.setWetPathGain(trimGain('re201'));
  }

  /** RE-201 repeatRate 0→700ms, 1→50ms. Inverse: ms→rate */
  private msToRepeatRate(ms: number): number {
    return Math.max(0, Math.min(1, (700 - re201HeadOneMs(ms, this.delayMode)) / 650));
  }

  setRate(ms: number): void {
    this.rateMs = ms;
    this.fx.setRepeatRate(this.msToRepeatRate(ms));
  }

  setIntensity(amount: number): void {
    this.busIntensity = amount;
    this.fx.setIntensity(re201Intensity(amount, this.delayMode));
  }

  describe(): Record<string, unknown> { return { engine: 're201', ...this.fx.describe() }; }

  setIntensityInstant(amount: number): void {
    // RE-201 has no instant variant — use normal setIntensity
    this.setIntensity(amount);
  }

  // RE-201 WASM doesn't expose per-Hz feedback filter controls — its
  // bass/treble knobs are 0-1 panel positions, not frequency values.
  // The fallback JS path has a fixed 8 kHz LPF. These are intentional
  // no-ops: the RE-201's inherent tape-head character provides equivalent
  // darkening without a configurable filter.
  setFeedbackHpf(_hz: number): void { /* RE-201 handles internally */ }
  setFeedbackLpf(_hz: number): void { /* RE-201 handles internally */ }
  // RE-201 uses 0-10 mode range. Clamp and pass through to the effect.
  setMode(mode: number): void {
    this.delayMode = Math.max(0, Math.min(10, Math.round(mode)));
    this.fx.setDelayMode(this.delayMode);
    this.fx.setIntensity(re201Intensity(this.busIntensity, this.delayMode)); // the head count changed
    this.fx.setRepeatRate(this.msToRepeatRate(this.rateMs)); // keep the first repeat at the bus rate
  }

  get wet() { return this.fx.wet; }
  set wet(v: number) { this.fx.wet = v; }
  connect(dest: Tone.InputNode): this { this.fx.connect(dest); return this; }
  dispose(): this { this.fx.dispose(); return this; }
}

// ─── AnotherDelay adapter ───────────────────────────────────────────────

export class AnotherDelayAdapter implements DubEchoEngine {
  private fx: AnotherDelayEffect;
  get input() { return this.fx.input; }
  get output() { return this.fx.output; }

  constructor(settings: DubBusSettings) {
    this.fx = watchBuiltInEffect(new AnotherDelayEffect({
      delayTime: settings.echoRateMs,
      feedback: settings.echoIntensity * 0.55,  // conservative — DubBus spring extends tail naturally
      gain: 1.0,
      lowpass: settings.echoFeedbackLpfHz ?? 3000,
      highpass: settings.echoFeedbackHpfHz ?? 150,
      flutterFreq: 3.5,
      flutterDepth: 0.002,   // barely perceptible — just enough for analog character
      wowFreq: 0.3,
      wowDepth: 0.001,       // near-zero — prevents pitch wobble / "drunk" sound
      reverbEnabled: false,  // disabled — DubBus has its own spring reverb (Aelapse)
      roomSize: 0.55,
      damping: 0.35,
      width: 1,
      wet: settings.echoWet,
    }), 'AnotherDelay', 'Dub Bus Echo (Another Delay)');
    this.fx.setWetPathGain(trimGain('anotherDelay'));
  }

  setRate(ms: number): void { this.fx.setDelayTime(ms); }

  setIntensity(amount: number): void {
    this.fx.setFeedback(amount * 0.55);  // conservative — DubBus spring adds energy
  }

  setIntensityInstant(amount: number): void {
    this.fx.setFeedback(amount * 0.55);
  }

  // AnotherDelayEffect has native setHighpass/setLowpass — route directly.
  setFeedbackHpf(hz: number): void { this.fx.setHighpass(hz); }
  setFeedbackLpf(hz: number): void { this.fx.setLowpass(hz); }
  setMode(_mode: number): void { /* AnotherDelay has no head mode */ }

  get wet() { return this.fx.wet; }
  set wet(v: number) { this.fx.wet = v; }
  connect(dest: Tone.InputNode): this { this.fx.connect(dest); return this; }
  dispose(): this { this.fx.dispose(); return this; }
}

// ─── RETapeEcho adapter ─────────────────────────────────────────────────

/**
 * Peak gain of the RE-Tape Echo's playhead EQ, which sits INSIDE its feedback
 * loop: +8.7 dB near 1.5 kHz at the slowest tape speed (every dub-length echo
 * clamps there), +6.5 dB at the fastest. Measured from the C++ biquads
 * (`PlayheadEQ`, re-tape-echo-wasm), 2026-09-30.
 */
export const RE_TAPE_LOOP_EQ_PEAK_DB = 8.73;
/** The loop gain the bus's intensity reaches at 1 - below unity, as the other engines stop (Space Echo 0.95, RE-201 0.85). */
export const RE_TAPE_MAX_LOOP_GAIN = 0.9;

/**
 * The engine intensity that gives the bus intensity's loop gain.
 *
 * The bus's intensity is a loop gain, the way the other engines read it. The
 * RE-Tape Echo reads its own as a dB scale (fbGain = 10^((30 i - 30) / 20),
 * from the Pure Data patch) and its playhead EQ adds up to 8.7 dB inside the
 * loop, so the bus's intensity passed straight in crossed unity at ~0.71 and
 * self-oscillated: +25.5 dB over the input at 0.85, measured live 2026-09-30.
 * The C++ stays as the machine is - the master-effect RE-Tape Echo keeps its
 * authentic runaway at the top of its knob; the bus asks for a loop gain.
 */
export function reTapeEchoIntensity(busIntensity: number): number {
  const loop = Math.max(0, Math.min(1, busIntensity)) * RE_TAPE_MAX_LOOP_GAIN;
  if (loop <= 0) return 0;
  const fbGainDb = 20 * Math.log10(loop) - RE_TAPE_LOOP_EQ_PEAK_DB;
  return Math.max(0, Math.min(1, 1 + fbGainDb / 30));
}

export class RETapeEchoAdapter implements DubEchoEngine {
  private fx: RETapeEchoEffect;
  get input() { return this.fx.input; }
  get output() { return this.fx.output; }

  constructor(settings: DubBusSettings) {
    this.fx = watchBuiltInEffect(new RETapeEchoEffect({
      mode: 3,
      repeatRate: this.msToRepeatRate(settings.echoRateMs),
      intensity: reTapeEchoIntensity(settings.echoIntensity),
      echoVolume: 0.85,
      wow: 0.3,
      flutter: 0.25,
      dirt: 0.15,
      playheadFilter: 1,  // enable 4kHz lowpass — tames BBD treble ringing
      wet: settings.echoWet,
    }), 'RETapeEcho', 'Dub Bus Echo (RE Tape Echo)');
    this.fx.setWetPathGain(trimGain('reTapeEcho'));
  }

  /**
   * RETapeEcho formula: delay_ms = (1 - rate*2.3 + 1) * 47 = (2 - rate*2.3) * 47
   * Inverse: rate = (2 - ms/47) / 2.3
   */
  private msToRepeatRate(ms: number): number {
    const rate = (2 - ms / 47) / 2.3;
    return Math.max(0, Math.min(1, rate));
  }

  setRate(ms: number): void {
    this.fx.setRepeatRate(this.msToRepeatRate(ms));
  }

  setIntensity(amount: number): void { this.fx.setIntensity(reTapeEchoIntensity(amount)); }

  setIntensityInstant(amount: number): void {
    // No instant variant — use normal setIntensity
    this.fx.setIntensity(reTapeEchoIntensity(amount));
  }

  // RETapeEcho's playheadFilter is binary (4 kHz on/off); no per-Hz HPF.
  // Map LPF: enable/disable the playhead filter based on whether LPF is below
  // 8 kHz (typical tape range) or above (wants brightness). HPF is no-op.
  setFeedbackHpf(_hz: number): void { /* BBD has no in-feedback HPF control */ }
  setFeedbackLpf(hz: number): void { this.fx.setPlayheadFilter(hz < 8000); }
  setMode(_mode: number): void { /* RETapeEcho has no head mode */ }

  get wet() { return this.fx.wet; }
  set wet(v: number) { this.fx.wet = v; }
  connect(dest: Tone.InputNode): this { this.fx.connect(dest); return this; }
  dispose(): this { this.fx.dispose(); return this; }
}

// ─── Tape Echo 2 adapter (Dusk Audio DSP, WASM) ─────────────────────────

/**
 * Upstream Tape Echo 2 self-oscillates above intensity ~0.75. The bus asks
 * for a loop gain, not a runaway, so its 0..1 intensity is scaled below that.
 */
const TAPE_ECHO_2_MAX_INTENSITY = 0.7;
const tapeEcho2Intensity = (bus: number) => Math.max(0, Math.min(1, bus)) * TAPE_ECHO_2_MAX_INTENSITY;

/** Slowest-motor delay of single-head modes 1, 2, 3 (head 1 at 177 ms, heads 2 and 3 at 1.91x and 2.76x; TapeEcho2Effect.setDelayMs). */
const TAPE_ECHO_2_HEAD_MAX_MS = [177, 338, 488];

/**
 * The mode that plays a single-head layout at `ms`. Head 1 stops at 177 ms, so
 * mode 1 at a 333 ms bus rate (1/4T, a dotted-eighth skank throw) repeated at
 * 182 ms: twice as fast as asked, each repeat landing in the last one's decay,
 * heard as "washed out reverb" (2026-12-05). Another single head still plays
 * plain repeats, at the rate asked. Multi-head modes keep their layout.
 */
export function tapeEcho2PlayingMode(mode: number, ms: number): number {
  const m = Math.max(1, Math.min(12, Math.round(mode)));
  if (m > 3 || ms <= TAPE_ECHO_2_HEAD_MAX_MS[m - 1]) return m;
  const fit = TAPE_ECHO_2_HEAD_MAX_MS.findIndex((max) => ms <= max);
  return fit < 0 ? 3 : fit + 1;
}

export class TapeEcho2Adapter implements DubEchoEngine {
  private fx: TapeEcho2Effect;
  private rateMs: number;
  private mode: number;
  get input() { return this.fx.input; }
  get output() { return this.fx.output; }

  constructor(settings: DubBusSettings) {
    this.rateMs = settings.echoRateMs;
    this.mode = Math.max(1, Math.min(12, Math.round(settings.echoMode ?? 4)));
    this.fx = watchBuiltInEffect(new TapeEcho2Effect({
      mode: tapeEcho2PlayingMode(this.mode, this.rateMs),
      intensity: tapeEcho2Intensity(settings.echoIntensity),
      mix: 1,       // wet only inside the DSP; the bus owns the dry path
      dryLevel: 0,
      wet: settings.echoWet,
    }), 'TapeEcho2', 'Dub Bus Echo (Tape Echo 2)');
    this.fx.setDelayMs(this.rateMs);
    this.fx.setWetPathGain(trimGain('tapeEcho2'));
  }

  /** Sets the leading head of the current mode to `ms` (upstream motor law in the WASM). */
  setRate(ms: number): void { this.rateMs = ms; this._applyHead(); }
  setIntensity(amount: number): void { this.fx.setParam('intensity', tapeEcho2Intensity(amount)); }
  setIntensityInstant(amount: number): void { this.setIntensity(amount); }
  setFeedbackHpf(_hz: number): void { /* Tape Echo 2 has a fixed head-gap loss, no HPF control */ }
  setFeedbackLpf(_hz: number): void { /* the Treble knob is a shelf, not an in-loop LPF; left to the editor */ }
  setMode(mode: number): void {
    this.mode = Math.max(1, Math.min(12, Math.round(mode)));
    this._applyHead();
  }

  /** Head layout for the mode at the current rate, then the leading head at the bus rate (setDelayMs is measured against the mode). */
  private _applyHead(): void {
    const playing = tapeEcho2PlayingMode(this.mode, this.rateMs);
    if (playing !== this.fx.getParam('mode')) this.fx.setParam('mode', playing);
    this.fx.setDelayMs(this.rateMs);
  }

  get wet() { return this.fx.wet; }
  set wet(v: number) { this.fx.wet = v; }
  connect(dest: Tone.InputNode): this { this.fx.connect(dest); return this; }
  dispose(): this { this.fx.dispose(); return this; }
}

// ─── Factory ────────────────────────────────────────────────────────────

// ─── Tape Echo adapter (loop-wear worklet, public/tapedelay) ──────────────
//
// The wear profile is the bus echoMode, 1-6, in the order of TAPE_ECHO_PRESETS:
// 1 Clean Digital, 2 Warm Tape, 3 Old Tape, 4 Damaged Tape, 5 Dub Echo,
// 6 Lo-Fi Cassette. echoMode defaults to 4, so a fresh bus on this engine gets Damaged Tape.
// Plan: thoughts/shared/plans/2026-12-02_dub-persona-delays.md

/**
 * Per-wear trim on top of ECHO_ENGINE_TRIM_DB.tapeDelay, index = echoMode - 1, so the first
 * repeat comes back at the Dub Echo level (reference, 0) on every wear. Measured offline on the
 * real worklet (30 ms pink burst at 0.25 RMS, 300 ms, intensity 0.6, first-repeat RMS):
 * Clean -15.5, Warm -18.8, Old -20.5, Damaged -26.8, Dub -20.6, Lo-Fi -21.6 dB; dubTapeDelayEngine.test.ts.
 */
export const TAPE_DELAY_WEAR_TRIM_DB = [-5.1, -1.8, 0.1, 6.2, 0, 1.0] as const;

/** Wet-path gain of the tapeDelay engine for a bus echoMode: engine trim plus that wear's trim. */
export function tapeDelayWetGain(mode: number): number {
  const i = Math.max(1, Math.min(TAPE_DELAY_WEAR_TRIM_DB.length, Math.round(mode))) - 1;
  return trimGain('tapeDelay') * 10 ** (TAPE_DELAY_WEAR_TRIM_DB[i] / 20);
}

/** Wear profile for a bus echoMode. */
export function tapeDelayWear(mode: number): TapeEchoPreset {
  const i = Math.max(1, Math.min(TAPE_ECHO_PRESETS.length, Math.round(mode))) - 1;
  return TAPE_ECHO_PRESETS[i];
}

/** Bus echo intensity -> worklet feedback (level each repeat keeps), under the worklet's own ceiling. */
export function tapeDelayFeedback(busIntensity: number): number {
  return Math.max(0, Math.min(TAPE_ECHO_PARAMS.feedback[1], busIntensity));
}

/**
 * Every worklet control for a bus setting: the wear profile's sound, with time,
 * feedback and mix owned by the bus (mix 1: the bus owns the dry path).
 */
export function tapeDelayParams(rateMs: number, intensity: number, mode: number): Record<TapeEchoParam, number> {
  return {
    ...tapeDelayWear(mode).params,
    delayTime: rateMs / 1000,
    feedback: tapeDelayFeedback(intensity),
    mix: 1,
  };
}

export class TapeDelayAdapter implements DubEchoEngine {
  private fx: TapeDelayEffect;
  private rateMs: number;
  private mode: number;
  get input() { return this.fx.input; }
  get output() { return this.fx.output; }

  constructor(settings: DubBusSettings) {
    this.rateMs = settings.echoRateMs;
    this.mode = settings.echoMode ?? DEFAULT_DUB_BUS.echoMode;
    this.fx = watchBuiltInEffect(new TapeDelayEffect({
      ...tapeDelayParams(this.rateMs, settings.echoIntensity, this.mode),
      dry: 0,
      wet: settings.echoWet,
    }), 'TapeDelay', 'Dub Bus Echo (Tape Echo)');
    this.fx.setWetPathGain(tapeDelayWetGain(this.mode));
  }

  /** The worklet glides to a new time, so a rate throw bends the pitch like a tape-speed change. */
  setRate(ms: number): void { this.rateMs = ms; this.fx.setParam('delayTime', ms / 1000); }
  setIntensity(amount: number): void { this.fx.setParam('feedback', tapeDelayFeedback(amount)); }
  setIntensityInstant(amount: number): void { this.setIntensity(amount); }
  setFeedbackHpf(_hz: number): void { /* the bus's own feedback HPF does this; the worklet has no HPF */ }
  setFeedbackLpf(_hz: number): void { /* the wear profile's darkness is the in-loop low-pass */ }
  setMode(mode: number): void {
    this.mode = mode;
    for (const [k, v] of Object.entries(tapeDelayWear(mode).params)) {
      if (k !== 'delayTime' && k !== 'feedback' && k !== 'mix') this.fx.setParam(k, v);
    }
    this.fx.setWetPathGain(tapeDelayWetGain(mode));
  }

  get wet() { return this.fx.wet; }
  set wet(v: number) { this.fx.wet = v; }
  connect(dest: Tone.InputNode): this { this.fx.connect(dest); return this; }
  dispose(): this { this.fx.dispose(); return this; }
  describe(): Record<string, unknown> {
    return { engine: 'tapeDelay', wear: tapeDelayWear(this.mode).name, rateMs: this.rateMs };
  }
}

export type EchoEngineType = DubBusSettings['echoEngine'];

export function createDubEchoEngine(type: EchoEngineType, settings: DubBusSettings): DubEchoEngine {
  switch (type) {
    case 'spaceEcho':    return new SpaceEchoAdapter(settings);
    case 're201':        return new RE201Adapter(settings);
    case 'anotherDelay': return new AnotherDelayAdapter(settings);
    case 'reTapeEcho':   return new RETapeEchoAdapter(settings);
    case 'tapeEcho2':    return new TapeEcho2Adapter(settings);
    case 'tapeDelay':    return new TapeDelayAdapter(settings);
  }
}
