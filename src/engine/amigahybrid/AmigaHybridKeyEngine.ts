/**
 * AmigaHybridKeyEngine.ts - the keyboard voice of Amiga Hybrid songs (.hyb).
 *
 * A second worklet node holds the open song still and plays the key's instrument on its first track, so the playing song
 * on AmigaHybridEngine is not touched.
 */
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull, getInstrumentStoreRefOrNull } from '@/stores/storeAccess';
import type { InstrumentConfig } from '@/types/instrument';
import { getAmigaHybridWasm, withHybridPatches } from '@/lib/import/formats/amigaHybridWasm';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { AmigaHybridEngine } from './AmigaHybridEngine';

export class AmigaHybridKeyEngine extends AmigaHybridEngine implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  private static keyInstance: AmigaHybridKeyEngine | null = null;
  /** Bumped by every key and release: a key let go before the wasm is ready must not start. */
  private key = 0;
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

  /** 0-based instrument, XM note, velocity 0-64. */
  noteOn(instrument: number, xmNote: number, velocity: number): void {
    const key = ++this.key;
    const file = (getFormatStoreRefOrNull()?.getState() as { amigaHybridFileData?: ArrayBuffer | null } | undefined)?.amigaHybridFileData;
    if (!file) return;
    const instruments = (getInstrumentStoreRefOrNull()?.getState() as { instruments?: InstrumentConfig[] } | undefined)?.instruments ?? [];
    void Promise.all([getAmigaHybridWasm(), this.ready()])
      .then(([m]) => {
        if (key !== this.key || this._disposed) return;
        const port = this.workletNode?.port;
        // The key sounds the edited patches: the panel's bytes go into a copy of the file.
        const patches = instruments.map((i) => i.amigaHybrid?.params.join() ?? '').join('|');
        if (file !== this.file || patches !== this.patches) {
          const { bytes } = withHybridPatches(m, new Uint8Array(file), instruments);
          port?.postMessage({ type: 'loadModule', moduleData: bytes.slice().buffer, previewOnly: true });
        }
        this.file = file;
        this.patches = patches;
        port?.postMessage({ type: 'noteOn', instrument: instrument + 1, note: xmNote, velocity });
      })
      .catch((err) => console.error('[AmigaHybridKeyEngine] the key has no sound:', err));
  }

  noteOff(): void {
    this.key++;
    this.workletNode?.port.postMessage({ type: 'noteOff' });
  }

  override dispose(): void {
    super.dispose();
    if (AmigaHybridKeyEngine.keyInstance === this) AmigaHybridKeyEngine.keyInstance = null;
  }
}
