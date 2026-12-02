/**
 * TapeDelayEffect: the tape echo. The DSP is the AudioWorklet in
 * public/tapedelay/TapeDelay.worklet.js: a feedback delay whose wear (high
 * loss, saturation, softening, hiss, wow and flutter) sits inside the loop, so
 * every repeat is a copy of a copy.
 * Plan: thoughts/shared/plans/2026-12-02_tape-echo-degradation.md
 */

import * as Tone from 'tone';
import { getNativeAudioNode } from '@utils/audio-context';

/** Every control of the tape echo: [minimum, maximum, default]. */
export const TAPE_ECHO_PARAMS = {
  delayTime:   [0.01, 2, 0.3],  // seconds
  feedback:    [0, 0.95, 0.45], // level each repeat keeps
  mix:         [0, 1, 0.5],     // dry/wet
  darkness:    [0, 1, 0.3],     // high-frequency loss per repeat
  saturation:  [0, 1, 0.25],    // tape drive per repeat
  softness:    [0, 1, 0.2],     // transient smearing per repeat
  hiss:        [0, 1, 0.1],     // noise recorded with each repeat
  age:         [0, 1, 0.5],     // macro: scales all wear; 0.5 = as set
  wow:         [0, 1, 0.15],    // slow pitch drift depth
  flutter:     [0, 1, 0.1],     // fast pitch wobble depth
  wowRate:     [0.1, 1.5, 0.5], // Hz
  flutterRate: [3, 12, 6],      // Hz
  curve:       [0, 4, 2],       // 0 Clean, 1 Soft, 2 Warm, 3 Hard, 4 Overloaded
} as const;
export type TapeEchoParam = keyof typeof TAPE_ECHO_PARAMS;
/** `dry` 0 leaves the wet path only (a send bus owns its dry path); default 1. */
export type TapeDelayOptions = Partial<Record<TapeEchoParam, number>> & { wet?: number; dry?: number };

export const TAPE_ECHO_DEFAULTS = Object.fromEntries(
  Object.entries(TAPE_ECHO_PARAMS).map(([k, r]) => [k, r[2]]),
) as Record<TapeEchoParam, number>;

/**
 * One stored parameter -> the control it sets today. Songs and presets saved
 * before the wear chain use toneFreq / drive / wowDepth / flutterDepth.
 */
export function tapeEchoParam(key: string, value: number): [TapeEchoParam, number] | null {
  switch (key) {
    case 'toneFreq':     return ['darkness', Math.log2(16000 / Math.max(200, value)) / 4.5];
    case 'drive':        return ['saturation', value];
    case 'wowDepth':     return ['wow', value];
    case 'flutterDepth': return ['flutter', value];
  }
  return key in TAPE_ECHO_PARAMS ? [key as TapeEchoParam, value] : null;
}

/**
 * A stored parameter record -> options. A record from before the wear chain
 * (old keys) gets no hiss and no softening unless it stores them: it had neither.
 */
export function tapeEchoOptions(stored: Record<string, unknown>): TapeDelayOptions {
  const legacy = 'toneFreq' in stored || 'drive' in stored;
  const out: TapeDelayOptions = legacy ? { hiss: 0, softness: 0 } : {};
  const entries = Object.entries(stored);
  // Old keys first, so a new key in the same record wins.
  for (const pass of [false, true]) {
    for (const [key, raw] of entries) {
      const value = Number(raw);
      if ((key in TAPE_ECHO_PARAMS) !== pass || !Number.isFinite(value)) continue;
      const mapped = tapeEchoParam(key, value);
      if (mapped) out[mapped[0]] = mapped[1];
    }
  }
  return out;
}

export class TapeDelayEffect extends Tone.ToneAudioNode {
  readonly name = 'TapeDelay';
  readonly input:  Tone.Gain;
  readonly output: Tone.Gain;

  private dryGain: Tone.Gain;
  private wetGain: Tone.Gain;
  private _wetPathGain = 1;
  private workletNode: AudioWorkletNode | null = null;

  private _values: Record<TapeEchoParam, number> = { ...TAPE_ECHO_DEFAULTS };
  private _wet: number;

  private static loadedContexts = new Set<BaseAudioContext>();
  private static initPromises = new Map<BaseAudioContext, Promise<void>>();

  constructor(options: TapeDelayOptions = {}) {
    super();

    this._wet = options.wet ?? 1;

    this.input  = new Tone.Gain(1);
    this.output = new Tone.Gain(1);
    this.dryGain = new Tone.Gain(options.dry ?? 1);
    this.wetGain = new Tone.Gain(this._wet);

    this.input.connect(this.dryGain);
    this.dryGain.connect(this.output);
    this.wetGain.connect(this.output);

    for (const [key, value] of Object.entries(options)) {
      if (typeof value === 'number') this.setParam(key, value);
    }
    this._initWorklet();
  }

  private async _initWorklet() {
    try {
      const rawCtx = Tone.getContext().rawContext as AudioContext;
      await TapeDelayEffect._ensureRegistered(rawCtx);

      this.workletNode = new AudioWorkletNode(rawCtx, 'tape-delay-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });

      const rawInput = getNativeAudioNode(this.input)!;
      const rawWet   = getNativeAudioNode(this.wetGain)!;
      rawInput.connect(this.workletNode);
      this.workletNode.connect(rawWet);

      for (const [param, value] of Object.entries(this._values)) {
        this.workletNode.port.postMessage({ param, value });
      }

    } catch (err) {
      console.error('[TapeDelay] Worklet init FAILED:', err);
      this.input.connect(this.wetGain);
    }
  }

  private static async _ensureRegistered(ctx: AudioContext): Promise<void> {
    if (this.loadedContexts.has(ctx)) return;
    const existing = this.initPromises.get(ctx);
    if (existing) return existing;

    const p = (async () => {
      const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
      await ctx.audioWorklet.addModule(`${base}tapedelay/TapeDelay.worklet.js`);
      this.loadedContexts.add(ctx);
    })();

    this.initPromises.set(ctx, p);
    return p;
  }

  /** Level calibration of the wet signal, set by the effect factory (WET_PATH_GAIN_DB in effectGainCompensation.ts). */
  setWetPathGain(gain: number): void {
    this._wetPathGain = gain;
    this.wet = this.wet;
  }

  get wet(): number { return this._wet; }
  set wet(value: number) {
    this._wet = Math.max(0, Math.min(1, value));
    this.wetGain.gain.value = this._wet * this._wetPathGain;
  }

  /** Set one control by name; old stored names are accepted (see tapeEchoParam). */
  setParam(param: string, value: number): void {
    if (param === 'wet') { this.wet = value; return; }
    const mapped = Number.isFinite(value) ? tapeEchoParam(param, value) : null;
    if (!mapped) return;
    const [key, raw] = mapped;
    const [min, max] = TAPE_ECHO_PARAMS[key];
    const clamped = Math.max(min, Math.min(max, raw));
    this._values[key] = clamped;
    this.workletNode?.port.postMessage({ param: key, value: clamped });
  }

  getParam(param: TapeEchoParam): number { return this._values[param]; }

  dispose(): this {
    try { this.workletNode?.port.postMessage({ type: 'dispose' }); } catch { /* */ }
    try { this.workletNode?.disconnect(); } catch { /* */ }
    try { this.dryGain.dispose(); } catch { /* */ }
    try { this.wetGain.dispose(); } catch { /* */ }
    return super.dispose();
  }
}
