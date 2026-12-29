/** Pitch and Formant (pitchFormant.ts) on the Signalsmith stretcher. The signal passes unchanged until it is ready. */
import * as Tone from 'tone';
import { getNativeAudioNode } from '@utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { DeckKeyLock, endStretchNode, TONALITY_HZ, type StretchNode } from '@engine/dj/DeckKeyLock';
import { PITCH_FORMANT } from './pitchFormant';

type Key = (typeof PITCH_FORMANT.params)[number]['key'];
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

/**
 * 75 ms behind its input; the plugin it replaced was 59 ms behind. A 47 ms block would match that, but it misses a formant
 * move by up to 2.1 semitones on a 100 Hz voice shifted down 7 (this one: 1.2, the 80 ms block of Key Lock: 0.6).
 */
export const PITCH_FORMANT_CONFIG = { blockMs: 60, intervalMs: 15, splitComputation: true } as const;

export class PitchFormantEffect extends Tone.ToneAudioNode {
  readonly name = 'PitchFormant';
  readonly input = new Tone.Gain(1);
  readonly output = new Tone.Gain(1);

  private readonly dryGain: Tone.Gain;
  private readonly wetGain: Tone.Gain;
  private readonly passthroughGain = new Tone.Gain(1);
  private readonly values: Record<Key, number>;
  private node: StretchNode | null = null;
  /** Holds the input open: with nothing connected or sounding, the stretcher would drop the tail still inside it. */
  private hold: ConstantSourceNode | null = null;
  private ended = false;
  private _wet: number;
  private _wetPathGain = 1;

  constructor(options: Readonly<Record<string, number>> = {}) {
    super();
    this.values = Object.fromEntries(PITCH_FORMANT.params.map((p) => [p.key, clamp(options[p.key] ?? p.def, p.min, p.max)])) as Record<Key, number>;
    this._wet = clamp(options.wet ?? 1, 0, 1);
    this.dryGain = new Tone.Gain(1 - this._wet);
    this.wetGain = new Tone.Gain(this._wet);
    this.input.chain(this.dryGain, this.output);
    this.input.chain(this.passthroughGain, this.wetGain, this.output);
    void this.start();
  }

  getParam(key: string): number | undefined { return this.values[key as Key]; }

  /** Set one parameter by key; unknown keys are ignored ('wet' sets the dry/wet mix). */
  setParam(key: string, value: number): void {
    if (!Number.isFinite(value)) return;
    if (key === 'wet') { this.wet = value; return; }
    const param = PITCH_FORMANT.params.find((p) => p.key === key);
    if (!param) return;
    this.values[param.key] = clamp(value, param.min, param.max);
    this.send();
  }

  get wet(): number { return this._wet; }
  set wet(value: number) {
    this._wet = clamp(value, 0, 1);
    this.wetGain.gain.value = this._wet * this._wetPathGain;
    this.dryGain.gain.value = 1 - this._wet;
  }

  /** Level calibration of the wet signal (effect factory). */
  setWetPathGain(gain: number): void {
    this._wetPathGain = gain;
    this.wet = this._wet;
  }

  /** The effect factory joins this load, to tell the user when it fails (effectLoadNotice.ts). */
  static async ensureInitialized(context: BaseAudioContext): Promise<void> { await DeckKeyLock.loadModule(context); }

  private send(): void {
    const { pitch, formant, formantBase, keepFormants } = this.values;
    void this.node?.schedule({
      active: true, semitones: pitch, tonalityHz: TONALITY_HZ,
      formantSemitones: formant, formantCompensation: keepFormants >= 0.5, formantBaseHz: formantBase,
    });
  }

  private async start(): Promise<void> {
    try {
      const context = Tone.getContext().rawContext as AudioContext;
      const create = await DeckKeyLock.loadModule(context);
      if (this.ended) return;
      const node = await create(context, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      if (this.ended) { endStretchNode(node); return; }
      this.node = node;
      void node.configure(PITCH_FORMANT_CONFIG);
      this.send();
      getNativeAudioNode(this.input)!.connect(node);
      this.hold = context.createConstantSource();
      this.hold.offset.value = 0;
      this.hold.connect(node);
      this.hold.start();
      node.connect(getNativeAudioNode(this.wetGain)!);
      this.passthroughGain.gain.value = 0;
      connectKeepalive(node, context);
    } catch (err) {
      console.error('[PitchFormant] the stretcher did not start:', err);
    }
  }

  dispose(): this {
    this.ended = true;
    if (this.hold) {
      this.hold.stop();
      this.hold.disconnect();
      this.hold = null;
    }
    if (this.node) {
      endStretchNode(this.node);
      this.node = null;
    }
    this.passthroughGain.dispose();
    this.dryGain.dispose();
    this.wetGain.dispose();
    this.input.dispose();
    this.output.dispose();
    super.dispose();
    return this;
  }
}
