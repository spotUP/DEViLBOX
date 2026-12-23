/**
 * Sample rate reduction: the input is read `rate` times a second and held in between, as a slow converter does. Tone's
 * BitCrusher only rounds levels. Built through Tone's context, so it runs on the live and on an offline one.
 */
import * as Tone from 'tone';
import { endWorklet } from '../audio/endWorklet';

const PROCESSOR = 'devilbox-sample-hold';

/** The top of the knob: from here on every sample passes, whatever rate the context runs at. */
const FULL_RATE = 44100;

const SOURCE = `(function () {
  registerProcessor('${PROCESSOR}', class extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [{ name: 'rate', defaultValue: ${FULL_RATE}, minValue: 1, maxValue: ${FULL_RATE}, automationRate: 'k-rate' }];
    }
    constructor() { super(); this.phase = 1; this.held = []; }
    process(inputs, outputs, parameters) {
      const rate = parameters.rate[0];
      const step = rate >= ${FULL_RATE} ? 1 : Math.min(1, rate / sampleRate);
      const input = inputs[0], output = outputs[0];
      const start = this.phase;
      for (let c = 0; c < output.length; c++) {
        const from = input[c], to = output[c];
        let phase = start, held = this.held[c] || 0;
        for (let i = 0; i < to.length; i++) {
          if (phase >= 1) { phase -= Math.floor(phase); held = from ? from[i] : 0; }
          to[i] = held;
          phase += step;
        }
        this.held[c] = held;
        this.phase = phase;
      }
      return true;
    }
  });
})();`;

let moduleUrl: string | null = null;

/** Loads the processor into `context`, once per context. */
export async function loadSampleHold(context: Tone.BaseContext): Promise<void> {
  moduleUrl ??= URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' }));
  await context.addAudioWorkletModule(moduleUrl, PROCESSOR);
}

export interface SampleHoldNode extends Tone.ToneAudioNode { rate: number }

/** Built at the first use: many tests load the factories with a `tone` mock that has no node classes. */
const sampleHoldClass = () => {
  class SampleHold extends Tone.ToneAudioNode {
    readonly name = 'SampleHold';
    readonly input = new Tone.Gain({ context: this.context });
    readonly output = new Tone.Gain({ context: this.context });
    private node: AudioWorkletNode | null = null;
    private hz: number;

    constructor(rate: number) {
      super();
      this.hz = rate;
      // The sound passes unreduced until the processor is there, and for good where worklets are refused.
      this.input.connect(this.output);
      loadSampleHold(this.context).then(() => {
        if (this.disposed) return;
        this.node = this.context.createAudioWorkletNode(PROCESSOR, { parameterData: { rate: this.hz } });
        this.input.disconnect(this.output);
        Tone.connectSeries(this.input, this.node, this.output);
      }).catch((error: unknown) => console.warn('[SampleHold] no sample rate reduction:', error));
    }

    get rate(): number { return this.hz; }
    set rate(hz: number) {
      this.hz = hz;
      const param = this.node?.parameters.get('rate');
      if (param) param.value = hz;
    }

    override dispose(): this {
      endWorklet(this.node);
      this.node = null;
      super.dispose();
      return this;
    }
  }

  return SampleHold;
};
let built: ReturnType<typeof sampleHoldClass> | null = null;

export const createSampleHold = (rate: number): SampleHoldNode => new (built ??= sampleHoldClass())(rate);
