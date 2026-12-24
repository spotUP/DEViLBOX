/**
 * AmigaHybridKeyEngine.ts - the keyboard voice of Amiga Hybrid songs (.hyb).
 *
 * A second worklet node holds the open song still and plays the key's instrument on its first track, so the playing song
 * on AmigaHybridEngine is not touched.
 */
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull, getInstrumentStoreRefOrNull } from '@/stores/storeAccess';
import type { InstrumentConfig } from '@/types/instrument';
import { getAmigaHybridWasm, withHybridPatches, type AmigaHybridWasmModule } from '@/lib/import/formats/amigaHybridWasm';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';
import { AmigaHybridEngine } from './AmigaHybridEngine';

export class AmigaHybridKeyEngine extends AmigaHybridEngine implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  private static keyInstance: AmigaHybridKeyEngine | null = null;
  /** Bumped by every key: only the last one starts. */
  private key = 0;
  /** The key still waiting for the wasm: its release follows it. */
  private attack: Promise<void> | null = null;
  /** The file the node holds. */
  private file: ArrayBuffer | null = null;
  /** The patches the node holds, as text to compare. */
  private patches = '';

  static override getInstance(): AmigaHybridKeyEngine {
    const held = AmigaHybridKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (AmigaHybridKeyEngine.keyInstance = new AmigaHybridKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!AmigaHybridKeyEngine.keyInstance && !AmigaHybridKeyEngine.keyInstance._disposed;
  }

  private sounding = false;
  private updating = false;
  private unfollow: Array<() => void> = [];

  /** The open song with the edited patches, sent when the node holds another one. */
  private sendSong(m: AmigaHybridWasmModule, type: 'loadModule' | 'swapModule'): void {
    const file = (getFormatStoreRefOrNull()?.getState() as { amigaHybridFileData?: ArrayBuffer | null } | undefined)?.amigaHybridFileData;
    if (!file) return;
    const instruments = (getInstrumentStoreRefOrNull()?.getState() as { instruments?: InstrumentConfig[] } | undefined)?.instruments ?? [];
    const patches = instruments.map((i) => i.amigaHybrid?.params.join() ?? '').join('|');
    if (file === this.file && patches === this.patches) return;
    const { bytes } = withHybridPatches(m, new Uint8Array(file), instruments);
    this.workletNode?.port.postMessage({ type, moduleData: bytes.slice().buffer, previewOnly: true });
    this.file = file;
    this.patches = patches;
  }

  /** A held key follows the panel. Several store writes in one go send one song. */
  private readonly update = (): void => {
    if (!this.sounding || this.updating) return;
    this.updating = true;
    void getAmigaHybridWasm()
      .then((m) => {
        this.updating = false;
        if (this.sounding && !this._disposed) this.sendSong(m, 'swapModule');
      })
      .catch((err) => {
        this.updating = false;
        console.error('[AmigaHybridKeyEngine] the held key did not get the edit:', err);
      });
  };

  /** 0-based instrument, XM note, velocity 0-64. */
  noteOn(instrument: number, xmNote: number, velocity: number): void {
    const key = ++this.key;
    if (!(getFormatStoreRefOrNull()?.getState() as { amigaHybridFileData?: ArrayBuffer | null } | undefined)?.amigaHybridFileData) return;
    this.attack = Promise.all([getAmigaHybridWasm(), this.ready()])
      .then(([m]) => {
        if (key !== this.key || this._disposed) return;
        this.attack = null;
        this.sendSong(m, 'loadModule');
        this.workletNode?.port.postMessage({ type: 'noteOn', instrument: instrument + 1, note: xmNote, velocity });
        this.sounding = true;
        if (!this.unfollow.length) {
          this.unfollow = [getFormatStoreRefOrNull(), getInstrumentStoreRefOrNull()].flatMap((s) => (s ? [s.subscribe(this.update) as () => void] : []));
        }
      })
      .catch((err) => console.error('[AmigaHybridKeyEngine] the key has no sound:', err));
  }

  noteOff(): void {
    const key = this.key;
    releaseAfterAttack(this.attack, () => {
      if (key !== this.key) return;
      this.sounding = false;
      this.workletNode?.port.postMessage({ type: 'noteOff' });
    });
  }

  override dispose(): void {
    this.sounding = false;
    for (const stop of this.unfollow.splice(0)) stop();
    super.dispose();
    if (AmigaHybridKeyEngine.keyInstance === this) AmigaHybridKeyEngine.keyInstance = null;
  }
}
