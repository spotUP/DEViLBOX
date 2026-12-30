/**
 * LemusDrumSynth.ts - a drum machine of the lemus project: LemusSynth with the user's ROMs, the song's clock for the machine's
 * own sequencer, and, for the machines whose circuits are too slow for the audio thread, hits rendered ahead of time (hits/).
 */
import { loadROM } from '@engine/mame/MAMEROMStore';
import { hitKitOf, type HitKit, type KitMember } from './hits/HitKit';
import type { HitPlan } from './hits/plan';
import type { EngineFiles } from './hits/renderPool';
import { LemusSynth } from './LemusSynth';
import type { LemusConfig, LemusMachine } from './machine';

/** Every voice in use: a ROM the user loads goes to all of its machine */
const live = new Set<LemusDrumSynth>();

export interface DrumOptions {
  instrumentId: number;
  /** The hits to render ahead. Absent: the machine runs live. */
  plan?: HitPlan;
  /** For a machine without a plan: the velocities of a song's plain and accented notes */
  song?: readonly [number, number];
}

export class LemusDrumSynth extends LemusSynth implements KitMember {
  readonly ownAccent = true;
  private image: Uint8Array | null = null;
  private kit: HitKit | null = null;
  private ready: Promise<void> = Promise.resolve();
  private unsubscribe?: () => void;
  /** The song's clock; absent until its store is there */
  private song?: { bpm: number; isPlaying: boolean };
  private readonly options: DrumOptions;

  constructor(machine: LemusMachine, config: Partial<LemusConfig> | undefined, options: DrumOptions) {
    super(machine, config); // loads behind an await: the fields below are set before its hooks run
    this.options = options;
    live.add(this);
    if (machine.roms) {
      // Nobody waits for it: a song plays what works without the ROM
      void loadROM(machine.roms.store).then((image) => { if (image) this.takeImage(image); }).catch(() => { /* no store, no ROM */ });
      void this.followSong();
    }
  }

  /** The store is loaded on use: the packages are read at start, and it would bring the whole audio library with them */
  private async followSong(): Promise<void> {
    const { useTransportStore } = await import('@stores/useTransportStore');
    if (!live.has(this)) return;
    const take = ({ bpm, isPlaying }: { bpm: number; isPlaying: boolean }) => {
      if (bpm === this.song?.bpm && isPlaying === this.song.isPlaying) return;
      this.song = { bpm, isPlaying };
      this.sendTransport();
    };
    this.unsubscribe = useTransportStore.subscribe(take);
    take(useTransportStore.getState());
  }

  private get kitId(): string {
    return `${this.machine.id}:${this.options.instrumentId}`;
  }

  post(message: object, transfer: Transferable[]): void {
    this._worklet?.port.postMessage(message, transfer);
  }

  /** With rendered hits it is ready when every drum has its first one, so a song never starts with drums missing */
  override async ensureInitialized(): Promise<void> {
    await super.ensureInitialized();
    await this.ready;
  }

  protected override initWith(): object {
    const { plan } = this.options;
    return plan ? { kit: { id: this.kitId, plan } } : {};
  }

  protected override engineLoaded(files: EngineFiles, rate: number): void {
    const { plan } = this.options;
    if (!plan) return;
    this.kit = hitKitOf(this.kitId, this.machine, plan, rate);
    // The worklet's copy of the wasm may still be read: the kit gets its own
    this.ready = this.kit.join(this, { js: files.js, wasm: files.wasm.slice(0) }, this.params);
  }

  protected override started(): void {
    if (this.image) this.takeImage(this.image);
    if (this.machine.roms) this.sendTransport();
  }

  private takeImage(image: Uint8Array): void {
    this.image = image;
    if (!this.isInitialized) return;
    let at = 0;
    const roms: Array<readonly [number, Uint8Array]> = [];
    this.machine.roms?.files.forEach(({ size }, index) => {
      const data = image.slice(at, at += size);
      // A file the user does not have is left empty in the image
      if (data.length !== size || !data.some((byte) => byte !== 0)) return;
      this._worklet?.port.postMessage({ type: 'rom', index, data });
      roms.push([index, data]);
    });
    this.kit?.setRoms(roms);
  }

  /** The ROMs from the upload dialog: every voice of this machine takes them */
  loadROM(_bank: number, image: Uint8Array): void {
    for (const synth of live) if (synth.machine.id === this.machine.id) synth.takeImage(image);
  }

  private sendTransport(): void {
    if (this.isInitialized && this.song) this._worklet?.port.postMessage({ type: 'transport', bpm: this.song.bpm, playing: this.song.isPlaying });
  }

  /** `accent`: the song's accent flag. Absent, as from a key or a pad: the velocity decides. */
  override triggerAttack(frequency: number | string, time?: number, velocity?: number, accent?: boolean): this {
    const [plain, accented] = this.options.plan?.song ?? this.options.song ?? [90, 127];
    return super.triggerAttack(frequency, time, accent === undefined ? velocity : (accent ? accented : plain) / 127);
  }

  override applyConfig(config: Partial<LemusConfig>): void {
    super.applyConfig(config);
    if (config.params) this.kit?.update([...this.params]);
  }

  override dispose(): void {
    live.delete(this);
    this.unsubscribe?.();
    this.kit?.leave(this);
    this.kit = null;
    super.dispose();
  }
}
