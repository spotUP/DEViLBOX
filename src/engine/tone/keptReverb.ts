/**
 * The impulse response of a Tone.Reverb, kept across builds of a sleeping graph (sleepingGraph.ts). Tone.Reverb renders
 * its response again in every constructor and passes no wet sound until that is done, so a graph that is built on the
 * first note cannot hold one. `createNode` returns the same signal path as Tone.Reverb with the kept response.
 */
import * as Tone from 'tone';
import { createConvolution, loadKernel, type Convolution } from '@engine/audio/convolution';

/** Tone.Reverb's default. */
const PRE_DELAY = 0.01;

/** Renders the response as Tone.Reverb.generate does: a stereo noise burst that decays over `decay` seconds. */
export function renderResponse(decay: number, sampleRate: number, preDelay = PRE_DELAY): Promise<Tone.ToneAudioBuffer> {
  const context = new Tone.OfflineContext(2, decay + preDelay, sampleRate);
  const merge = new Tone.Merge({ context });
  const gain = new Tone.Gain({ context }).toDestination();
  merge.connect(gain);
  [0, 1].forEach((channel) => {
    const noise = new Tone.Noise({ context });
    noise.connect(merge, 0, channel);
    noise.start(0);
  });
  gain.gain.setValueAtTime(0, 0);
  gain.gain.setValueAtTime(1, preDelay);
  gain.gain.exponentialApproachValueAtTime(0, preDelay, decay);
  return context.render();
}

const rawContext = (): BaseAudioContext => Tone.getContext().rawContext as unknown as BaseAudioContext;

export class KeptReverb {
  /** Resolves when the response of the newest decay is in place. */
  ready: Promise<void> = Promise.resolve();
  private _decay = 0;
  private response: Tone.ToneAudioBuffer | null = null;
  private convolution: Convolution | null = null;
  private readonly sampleRate = Tone.getContext().sampleRate;

  constructor(decay: number) {
    void loadKernel(rawContext()); // in place before the first note builds the graph
    this.decay = decay;
  }

  get decay(): number { return this._decay; }

  set decay(seconds: number) {
    if (seconds === this._decay) return;
    this._decay = seconds;
    this.ready = renderResponse(seconds, this.sampleRate).then((response) => {
      if (this._decay !== seconds) return; // a newer decay is on its way
      this.response = response;
      this.convolution?.setResponse(response.get() as AudioBuffer);
    });
  }

  /** Seconds the reverb rings after its input stops. */
  get tail(): number { return this._decay + PRE_DELAY; }

  createNode(wet: number) {
    const input = new Tone.Gain();
    const output = new Tone.CrossFade(wet);
    // Until the response has been rendered there is no wet sound, as in Tone.Reverb.
    const response = this.response?.get() as AudioBuffer | undefined;
    const convolution = createConvolution(rawContext(), response ?? rawContext().createBuffer(2, 1, this.sampleRate));
    input.connect(output.a);
    Tone.connect(input, convolution.input);
    Tone.connect(convolution.output, output.b);
    this.convolution = convolution;
    return {
      input,
      output,
      wet: output.fade,
      dispose: () => {
        if (this.convolution === convolution) this.convolution = null;
        input.dispose();
        convolution.dispose();
        output.dispose();
      },
    };
  }
}
