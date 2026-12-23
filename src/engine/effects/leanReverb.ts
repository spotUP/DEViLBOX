import * as Tone from 'tone';

/** The response ends here, below its start: 100 dB down nobody hears it under any music, 16 bits hold 96. */
const INAUDIBLE_DB = 100;

/** ConvolverNode's own normalisation, from the Web Audio specification. */
function normalizationScale(response: AudioBuffer): number {
  let sum = 0;
  for (let c = 0; c < response.numberOfChannels; c++) for (const v of response.getChannelData(c)) sum += v * v;
  const power = Math.max(Math.sqrt(sum / (response.numberOfChannels * response.length)), 0.000125);
  return (0.00125 / power) * (44100 / response.sampleRate);
}

/** Seconds of the response that can be heard. Tone.Reverb decays with this time constant (Param.exponentialApproachValueAtTime). */
export function audibleReverbSeconds(decay: number, preDelay: number): number {
  const timeConstant = Math.log(decay + 1) / Math.log(200);
  return preDelay + Math.min(decay, timeConstant * Math.log(10 ** (INAUDIBLE_DB / 20)));
}

/** The part of a whole response that can be heard, at the level ConvolverNode would play the whole one; null when all of it can. */
export function audibleResponse(whole: AudioBuffer, seconds: number, create: (channels: number, length: number, rate: number) => AudioBuffer): AudioBuffer | null {
  const length = Math.ceil(seconds * whole.sampleRate);
  if (length >= whole.length) return null;
  const scale = normalizationScale(whole);
  const cut = create(whole.numberOfChannels, length, whole.sampleRate);
  for (let c = 0; c < whole.numberOfChannels; c++) {
    cut.getChannelData(c).set(whole.getChannelData(c).subarray(0, length).map((v) => v * scale));
  }
  return cut;
}

type ReverbOptions = Extract<ConstructorParameters<typeof Tone.Reverb>[0], object>;

let LeanReverb: typeof Tone.Reverb | null = null;

/**
 * A Tone.Reverb without the part of its response that nobody can hear. A 7 s
 * reverb is 155 dB down at its end: over a third of the convolution, its
 * memory and its background threads rendered silence. A ConvolverNode scales
 * a response by its length, so the cut one carries the scale of the whole one
 * and sounds at the same level.
 */
export function createReverb(options: ReverbOptions): Tone.Reverb {
  LeanReverb ??= class extends Tone.Reverb {
    override async generate(): Promise<this> {
      await super.generate();
      const convolver = (this as unknown as { _convolver: ConvolverNode })._convolver;
      const cut = convolver.buffer && audibleResponse(
        convolver.buffer, audibleReverbSeconds(this.decay as number, this.preDelay as number),
        (channels, length, rate) => this.context.createBuffer(channels, length, rate),
      );
      if (!cut) return this;
      // Read only when a buffer is set, so the next whole response is normalised again.
      convolver.normalize = false;
      convolver.buffer = cut;
      convolver.normalize = true;
      return this;
    }
  };
  return new LeanReverb(options);
}
