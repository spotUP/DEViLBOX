/**
 * PiyoPiyoKeyEngine.ts - the keyboard voice of PiyoPiyo songs (.pmd).
 *
 * The replayer has no note-on: a key loads a copy of the song that holds only that note (piyoPiyoKeyCopy). A second
 * worklet node plays it, so the playing song on PiyoPiyoEngine is not touched.
 */
import { piyoPiyoKeyCopy } from '@/lib/import/formats/piyoPiyoGrid';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { PiyoPiyoEngine } from './PiyoPiyoEngine';

export class PiyoPiyoKeyEngine extends PiyoPiyoEngine implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  private static keyInstance: PiyoPiyoKeyEngine | null = null;
  /** Bumped by every key: only the last one struck before the worklet is ready starts. */
  private key = 0;

  protected override get logsLoads(): boolean { return false; }

  static override getInstance(): PiyoPiyoKeyEngine {
    const held = PiyoPiyoKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (PiyoPiyoKeyEngine.keyInstance = new PiyoPiyoKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!PiyoPiyoKeyEngine.keyInstance && !PiyoPiyoKeyEngine.keyInstance._disposed;
  }

  /** 0-based instrument (= track), XM note. The format has no note velocity. */
  noteOn(instrument: number, xmNote: number): void {
    const key = ++this.key;
    const file = (getFormatStoreRefOrNull()?.getState() as { piyoPiyoFileData?: ArrayBuffer | null } | undefined)?.piyoPiyoFileData;
    const copy = file ? piyoPiyoKeyCopy(new Uint8Array(file), instrument, xmNote) : null;
    if (!copy) { this.stop(); return; } // no such note: the key before it ends all the same
    void this.ready()
      .then(() => { if (key === this.key && !this._disposed) this.workletNode?.port.postMessage({ type: 'loadModule', moduleData: copy.buffer }); })
      .catch((err) => console.error('[PiyoPiyoKeyEngine] the key has no sound:', err));
  }

  /** The format has no note end: a struck key rings for its track's length, as in the song. */
  noteOff(): void {}

  override dispose(): void {
    super.dispose();
    if (PiyoPiyoKeyEngine.keyInstance === this) PiyoPiyoKeyEngine.keyInstance = null;
  }
}
