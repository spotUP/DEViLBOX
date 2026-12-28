/**
 * The parts of the modular synth that react to the shape of a signal, which no built-in audio node can do: clock and
 * gate edges. One processor holds them all, so a patch loads one worklet.
 */
import { addWorkletModule } from '@engine/audio/loadOnce';

const PROCESSOR = 'devilbox-modular';

/** The unit to run. Every input is one channel; an input without a signal reads 0. */
type Kind =
  | 'env' // key velocity, gate, retrigger -> attack, decay, sustain and release in straight lines
  | 'lfo' // sync, rate in Hz -> wave of -1 to 1
  | 'clock' // clock -> silence; posts the context time of every tick
  | 'hold'; // signal, clock, key press -> the last sample taken

type State = Record<string, number>;

const SOURCE = `function () {
  class ModularProcessor extends AudioWorkletProcessor {
    constructor({ processorOptions: { kind, state } }) {
      super();
      this.state = state;
      this.next = this[kind];
      this.level = 0;
      this.target = 0;
      this.step = 0;
      this.left = 0;
      this.phase = 0;
      this.highs = [];
      this.port.onmessage = ({ data }) => { Object.assign(this.state, data); };
    }
    high(input, value) {
      return this.highs[input] = value > (this.highs[input] ? 0.05 : 0.1);
    }
    rises(input, value) {
      const before = this.highs[input];
      return this.high(input, value) && !before;
    }
    go(target, seconds) {
      this.target = target;
      this.left = Math.max(1, Math.round(seconds * sampleRate));
      this.step = (target - this.level) / this.left;
    }
    move() {
      if (this.left > 0) this.level = --this.left ? this.level + this.step : this.target;
      return this.level;
    }
    env(key, gate, retrigger) {
      const { attack, decay, sustain, release, gateCabled } = this.state;
      const gateHigh = this.high(1, gate);
      const again = this.rises(2, retrigger);
      const open = key > 0 && (!gateCabled || gateHigh);
      if (open && (again || !this.open)) {
        this.peak = key;
        this.attacking = true;
        this.go(key, attack);
      } else if (!open && this.open) {
        this.attacking = false;
        this.go(0, release);
      } else if (this.attacking && !this.left) {
        this.attacking = false;
        this.go(sustain * this.peak, decay);
      }
      this.open = open;
      return this.move();
    }
    lfo(sync, rate) {
      if (this.rises(0, sync)) this.phase = 0;
      const p = this.phase;
      this.phase = (p + rate / sampleRate) % 1;
      if (this.phase < 0) this.phase += 1;
      switch (this.state.waveform) {
        case 1: return p < 0.5 ? 2 * p : 2 * p - 2;
        case 2: return p < 0.5 ? 1 : -1;
        case 3: return p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4;
        default: return Math.sin(2 * Math.PI * p);
      }
    }
    clock(clock) {
      if (this.rises(0, clock)) this.port.postMessage(currentTime);
      return 0;
    }
    hold(signal, clock, key) {
      const tick = this.rises(1, clock);
      const pressed = this.rises(2, key);
      if (this.state.clockCabled ? tick : pressed) this.go(signal, this.state.slew);
      return this.move();
    }
    process([a, b, c], [[out]]) {
      if (this.state.disposed) return false;
      const [x, y, z] = [a, b, c].map((input) => input && input[0]);
      for (let i = 0; i < out.length; i++) out[i] = this.next(x ? x[i] : 0, y ? y[i] : 0, z ? z[i] : 0);
      return true;
    }
  }
  registerProcessor('${PROCESSOR}', ModularProcessor);
}`;

const loads = new WeakMap<BaseAudioContext, Promise<void>>();
const loaded = new WeakSet<BaseAudioContext>();

function load(ctx: BaseAudioContext): Promise<void> {
  const existing = loads.get(ctx);
  if (existing) return existing;
  const url = URL.createObjectURL(new Blob([`(${SOURCE})();`], { type: 'text/javascript' }));
  const loading = addWorkletModule(ctx, url).finally(() => URL.revokeObjectURL(url));
  loading.then(() => loaded.add(ctx), () => loads.delete(ctx)); // after a failure a later module may try again
  loads.set(ctx, loading);
  return loading;
}

/** Load the processor ahead of the first note, which then starts on it instead of on the built-in nodes. */
export function preloadModularWorklet(ctx: BaseAudioContext): void {
  if (ctx.audioWorklet) load(ctx).catch(() => {}); // the module that needs it reports the failure
}

export interface ModularWorklet {
  set(state: State): void;
  dispose(): void;
}

/**
 * Start a unit behind `inputs`. `onReady` gets its output node: at once when the processor is loaded, else after it
 * has loaded in the background, and until then the module stays on its built-in nodes.
 */
export function startModularWorklet(
  ctx: BaseAudioContext, kind: Kind, inputs: AudioNode[], state: State, onReady: (node: AudioWorkletNode) => void,
): ModularWorklet {
  const current = { ...state };
  let node: AudioWorkletNode | null = null;
  let disposed = false;

  const start = () => {
    if (disposed) return;
    const started = new AudioWorkletNode(ctx, PROCESSOR, {
      numberOfInputs: inputs.length,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
      processorOptions: { kind, state: current },
    });
    inputs.forEach((input, i) => input.connect(started, 0, i));
    node = started;
    onReady(started);
  };
  if (loaded.has(ctx)) start();
  else load(ctx).then(start).catch((error: unknown) => console.warn(`[Modular] ${kind} worklet did not start:`, error));

  return {
    set: (changes) => {
      Object.assign(current, changes);
      node?.port.postMessage(changes);
    },
    dispose: () => {
      disposed = true;
      node?.port.postMessage({ disposed: 1 });
      node?.disconnect();
    },
  };
}
