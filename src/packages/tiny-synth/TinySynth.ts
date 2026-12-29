/** TinySynth.ts - the voice of the package: holds the settings and hands the notes to engine.ts, which is fetched on first use. */
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { singleLoad } from '@engine/audio/loadOnce';
import type { PackageConfig } from '@engine/registry/SynthDescriptor';
import type { TinySynthEngine, TinySynthSettings } from './engine';
import { TINY_SYNTH_PARAMS, tinySynthSettings } from './table';

const engineModule = singleLoad<typeof import('./engine')>();
const toMidi = (note: number | string): number => (typeof note === 'string' ? noteToMidi(note) : Math.round(12 * Math.log2(note / 440) + 69));

export class TinySynth implements DevilboxSynth {
  readonly name = 'TinySynth';
  readonly output: GainNode;

  private engine: TinySynthEngine | null = null;
  private params: (number | null | undefined)[];
  private waiting: Array<(engine: TinySynthEngine) => void> = [];
  private isDisposed = false;
  private readonly ready: Promise<void>;

  constructor(config: Partial<PackageConfig> = {}) {
    this.output = getDevilboxAudioContext().createGain();
    this.params = config.params ?? [];
    this.ready = this.start();
  }

  ensureInitialized(): Promise<void> { return this.ready; }

  private get settings(): TinySynthSettings { return tinySynthSettings(this.params); }

  private async start(): Promise<void> {
    const { TinySynthEngine } = await engineModule(() => import('./engine'));
    if (this.isDisposed) return;
    this.engine = new TinySynthEngine(getDevilboxAudioContext(), this.output, this.settings);
    for (const play of this.waiting) play(this.engine);
    this.waiting = [];
  }

  /** While the engine loads, notes wait in order and then sound at once: a quick tap is heard */
  private play(note: (engine: TinySynthEngine, late: boolean) => void): void {
    if (this.engine) note(this.engine, false);
    else if (!this.isDisposed) this.waiting.push((engine) => note(engine, true));
  }

  applyConfig(config: Partial<PackageConfig>): void {
    if (!config.params) return;
    this.params = config.params;
    this.engine?.update(this.settings);
  }

  triggerAttack(note: number | string, time?: number, velocity = 0.8): this {
    const key = toMidi(note);
    this.play((engine, late) => engine.noteOn(key, Math.round(velocity * 127), late ? undefined : time));
    return this;
  }

  triggerRelease(note?: number | string, time?: number): this {
    if (note === undefined) {
      this.waiting = [];
      this.engine?.allNotesOff(time);
      return this;
    }
    const key = toMidi(note);
    this.play((engine, late) => engine.noteOff(key, late ? undefined : time));
    return this;
  }

  setFrequency(hz: number, rampTime?: number, noteHz?: number): void {
    if (noteHz && hz > 0) this.engine?.setSlide(1200 * Math.log2(hz / noteHz), rampTime);
  }

  /** `param` is a key of the table, the value in its own units */
  set(param: string, value: number): void {
    const index = TINY_SYNTH_PARAMS.findIndex((p) => p.key === param);
    if (index < 0) return;
    const params = TINY_SYNTH_PARAMS.map((p, i) => this.params[i] ?? p.def);
    params[index] = value;
    this.applyConfig({ params });
  }

  get(param: string): number | undefined {
    const index = TINY_SYNTH_PARAMS.findIndex((p) => p.key === param);
    return index < 0 ? undefined : this.params[index] ?? TINY_SYNTH_PARAMS[index].def;
  }

  dispose(): void {
    this.isDisposed = true;
    this.waiting = [];
    this.engine?.dispose();
    this.engine = null;
    this.output.disconnect();
  }
}
