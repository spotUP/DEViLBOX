/**
 * SidechainCompressor's gain computer as an AudioWorklet.
 *
 * Input: the (filtered, scaled) key signal. Output: the linear duck gain, per
 * sample, which drives the main path's gain AudioParam. Running it on the audio
 * thread is the point: the old main-thread setInterval(4 ms) detector stalled
 * for up to 228 ms while the app rendered and then jumped the gain in one step
 * (measured 4.9 dB steps on aces_high.ahx + Chip Metal), heard as hard on/off.
 *
 * Detector: peak envelope on the key (attack/release in seconds), then a static
 * curve with a soft knee centred on the threshold (continuous at both knee edges).
 * The processor source is a string so it loads from a Blob URL (dev, production).
 */
import { addWorkletModule } from '@engine/audio/loadOnce';

export const SIDECHAIN_COMPRESSOR_PROCESSOR = 'devilbox-sidechain-compressor';

export const SIDECHAIN_COMPRESSOR_SOURCE = `
function registerSidechainCompressor() {
  class SidechainCompressorProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this.p = { threshold: -24, ratio: 4, attack: 0.003, release: 0.25, knee: 6 };
      this.env = 0; // linear peak envelope of the key
      this.minGain = 1;
      this.sinceReport = 0;
      this.port.onmessage = (e) => { Object.assign(this.p, e.data); };
    }

    process(inputs, outputs) {
      const key = inputs[0];
      const out = outputs[0][0];
      if (!out) return true;
      const n = out.length;
      const { threshold, ratio, knee } = this.p;
      const ka = 1 - Math.exp(-1 / (Math.max(this.p.attack, 1e-4) * sampleRate));
      const kr = 1 - Math.exp(-1 / (Math.max(this.p.release, 1e-3) * sampleRate));
      const slope = 1 - 1 / Math.max(ratio, 1);
      const nch = key.length;
      let env = this.env;
      for (let i = 0; i < n; i++) {
        let x = 0;
        for (let c = 0; c < nch; c++) { const a = Math.abs(key[c][i]); if (a > x) x = a; }
        env += (x - env) * (x > env ? ka : kr);
        const over = 20 * Math.log10(env + 1e-20) - threshold;
        const red = knee > 0 && Math.abs(over) <= knee / 2
          ? (over + knee / 2) ** 2 / (2 * knee)
          : over > 0 ? over : 0;
        const g = 10 ** (-slope * red / 20);
        out[i] = g;
        if (g < this.minGain) this.minGain = g;
      }
      this.env = env;
      this.sinceReport += n;
      if (this.sinceReport >= 1024) {
        this.sinceReport = 0;
        this.port.postMessage(this.minGain);
        this.minGain = 1;
      }
      return true;
    }
  }

  registerProcessor('devilbox-sidechain-compressor', SidechainCompressorProcessor);
}
`;

const loaded = new WeakSet<BaseAudioContext>();
const pending = new WeakMap<BaseAudioContext, Promise<void>>();

/** Registers the processor once per context. */
export function loadSidechainCompressor(ctx: BaseAudioContext): Promise<void> {
  if (loaded.has(ctx)) return Promise.resolve();
  const existing = pending.get(ctx);
  if (existing) return existing;
  const url = URL.createObjectURL(new Blob([`(${SIDECHAIN_COMPRESSOR_SOURCE})();`], { type: 'text/javascript' }));
  const p = addWorkletModule(ctx, url).then(() => { loaded.add(ctx); }).finally(() => { URL.revokeObjectURL(url); pending.delete(ctx); });
  pending.set(ctx, p);
  return p;
}
