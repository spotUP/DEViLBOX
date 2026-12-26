/**
 * AmigaHybridKeyEngine.ts - the keyboard voice of Amiga Hybrid songs (.hyb).
 *
 * A second worklet node holds the open song still and plays each keyed instrument on a track of its own, so the playing song
 * on AmigaHybridEngine is not touched.
 */
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull, getInstrumentStoreRefOrNull } from '@/stores/storeAccess';
import type { InstrumentConfig } from '@/types/instrument';
import { getAmigaHybridWasm, withHybridPatches, type AmigaHybridWasmModule } from '@/lib/import/formats/amigaHybridWasm';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';
import { AmigaHybridEngine } from './AmigaHybridEngine';
import { HYBRID_RENDERING_REST_MS, hybridRenderingKey } from './amigaHybridParams';

export class AmigaHybridKeyEngine extends AmigaHybridEngine implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  private static keyInstance: AmigaHybridKeyEngine | null = null;
  /** Each instrument's last key: it starts when the wasm is there, its release follows it, a newer key replaces it. */
  private attacks = new Map<number, Promise<void>>();
  /** The file the node holds. */
  private file: ArrayBuffer | null = null;
  /** The patches the node holds, as text to compare. */
  private patches = '';
  /** What the node rendered of the frozen instruments. */
  private rendering = '';
  /** The rendering that waits for the edit to rest, and its timer. */
  private wanted = '';
  private rest: ReturnType<typeof setTimeout> | undefined;
  /** The load last sent: a key waits for it. */
  private loaded: Promise<void> | undefined;

  static override getInstance(): AmigaHybridKeyEngine {
    const held = AmigaHybridKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (AmigaHybridKeyEngine.keyInstance = new AmigaHybridKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!AmigaHybridKeyEngine.keyInstance && !AmigaHybridKeyEngine.keyInstance._disposed;
  }

  /** Every keyed instrument has its own voice in the replayer. */
  get keyVoicePerInstrument(): boolean { return true; }

  /** The instruments whose key is down. */
  private sounding = new Set<number>();
  private updating = false;
  private unfollow: Array<() => void> = [];

  private open(): { file?: ArrayBuffer | null; instruments: InstrumentConfig[] } {
    return {
      file: (getFormatStoreRefOrNull()?.getState() as { amigaHybridFileData?: ArrayBuffer | null } | undefined)?.amigaHybridFileData,
      instruments: (getInstrumentStoreRefOrNull()?.getState() as { instruments?: InstrumentConfig[] } | undefined)?.instruments ?? [],
    };
  }

  /** The open song with the edited patches, sent when the node holds another one. */
  private sendSong(m: AmigaHybridWasmModule, type: 'loadModule' | 'swapModule'): void {
    clearTimeout(this.rest);
    this.wanted = '';
    const { file, instruments } = this.open();
    if (!file) return;
    const patches = JSON.stringify(instruments.map(({ amigaHybrid: a }) => a && [a.kind, a.frozen, a.params]));
    if (file === this.file && patches === this.patches) return;
    const { bytes } = withHybridPatches(m, new Uint8Array(file), instruments);
    if (type === 'loadModule') this.loaded = this.sendLoad(bytes.slice().buffer, true);
    else this.swapModule(bytes.slice().buffer, true);
    this.file = file;
    this.patches = patches;
    this.rendering = hybridRenderingKey(instruments, file);
  }

  /** A held key follows the panel. Several store writes in one go send one song; what is rendered at load goes when it rests. */
  private readonly update = (): void => {
    if (!this.sounding.size || this.updating) return;
    const { file, instruments } = this.open();
    const rendering = hybridRenderingKey(instruments, file);
    if (rendering !== this.rendering && rendering === this.wanted) return; // a store write that turned no rendered knob
    clearTimeout(this.rest);
    this.wanted = rendering;
    if (rendering === this.rendering) this.sendUpdate();
    else this.rest = setTimeout(this.sendUpdate, HYBRID_RENDERING_REST_MS);
  };

  private readonly sendUpdate = (): void => {
    if (!this.sounding.size || this.updating) return;
    this.updating = true;
    void getAmigaHybridWasm()
      .then((m) => {
        this.updating = false;
        if (this.sounding.size && !this._disposed) this.sendSong(m, 'swapModule');
      })
      .catch((err) => {
        this.updating = false;
        console.error('[AmigaHybridKeyEngine] the held key did not get the edit:', err);
      });
  };

  /** 0-based instrument, XM note, velocity 0-64. */
  noteOn(instrument: number, xmNote: number, velocity: number): void {
    if (!(getFormatStoreRefOrNull()?.getState() as { amigaHybridFileData?: ArrayBuffer | null } | undefined)?.amigaHybridFileData) return;
    const attack: Promise<void> = Promise.all([getAmigaHybridWasm(), this.ready()])
      .then(async ([m]) => {
        if (this.attacks.get(instrument) !== attack || this._disposed) return;
        this.sendSong(m, this.sounding.size ? 'swapModule' : 'loadModule'); // a load would end the held keys
        await this.loaded;
        if (this.attacks.get(instrument) !== attack || this._disposed) return;
        this.workletNode?.port.postMessage({ type: 'noteOn', instrument: instrument + 1, note: xmNote, velocity });
        this.sounding.add(instrument);
        if (!this.unfollow.length) {
          this.unfollow = [getFormatStoreRefOrNull(), getInstrumentStoreRefOrNull()].flatMap((s) => (s ? [s.subscribe(this.update) as () => void] : []));
        }
      })
      .catch((err) => console.error('[AmigaHybridKeyEngine] the key has no sound:', err));
    this.attacks.set(instrument, attack);
  }

  /** Releases the key of `instrument`, every key without it. */
  noteOff(_atTime?: number, instrument?: number): void {
    if (instrument === undefined) {
      for (const played of this.attacks.keys()) this.noteOff(undefined, played);
      return;
    }
    const attack = this.attacks.get(instrument);
    if (!attack) return;
    releaseAfterAttack(attack, () => {
      if (this.attacks.get(instrument) !== attack) return;
      this.attacks.delete(instrument);
      this.sounding.delete(instrument);
      this.workletNode?.port.postMessage({ type: 'noteOff', instrument: instrument + 1 });
    });
  }

  override dispose(): void {
    clearTimeout(this.rest);
    this.sounding.clear();
    this.attacks.clear();
    for (const stop of this.unfollow.splice(0)) stop();
    super.dispose();
    if (AmigaHybridKeyEngine.keyInstance === this) AmigaHybridKeyEngine.keyInstance = null;
  }
}
