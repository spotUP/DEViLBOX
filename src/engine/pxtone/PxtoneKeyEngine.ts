/**
 * PxtoneKeyEngine.ts - the keyboard voice of PxTone songs (.ptcop, .pttune).
 *
 * A second worklet node with its own wasm holds the song's instruments and plays one note at a time through the
 * pxtone library's own voice code (pxtone_note_on), so the playing song on PxtoneEngine is not touched.
 */
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { PxtoneEngine } from './PxtoneEngine';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

export class PxtoneKeyEngine extends PxtoneEngine implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  private static keyInstance: PxtoneKeyEngine | null = null;
  /** Bumped by every key and release: a key let go before the wasm is ready must not start. */
  private key = 0;
  /** The key still waiting for the engine: its release follows it. */
  private attack: Promise<void> | null = null;
  /** The song file whose instruments the worklet holds. */
  private held: ArrayBuffer | null = null;

  static override getInstance(): PxtoneKeyEngine {
    const held = PxtoneKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (PxtoneKeyEngine.keyInstance = new PxtoneKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!PxtoneKeyEngine.keyInstance && !PxtoneKeyEngine.keyInstance._disposed;
  }

  /** 0-based instrument, XM note, velocity 0-64 (the format counts to 128). */
  noteOn(instrument: number, xmNote: number, velocity: number): void {
    const key = ++this.key;
    const file = (getFormatStoreRefOrNull()?.getState() as { pxtoneFileData?: ArrayBuffer | null } | undefined)?.pxtoneFileData;
    if (!file) { this.workletNode?.port.postMessage({ type: 'noteOff' }); return; }
    this.attack = this.ready()
      .then(() => {
        if (key !== this.key || this._disposed || !this.workletNode) return;
        this.attack = null;
        if (this.held !== file) this.workletNode.port.postMessage({ type: 'loadKeys', moduleData: file });
        this.held = file;
        this.workletNode.port.postMessage({ type: 'noteOn', instrument, note: xmNote, velocity: velocity * 2 });
      })
      .catch((err) => console.error('[PxtoneKeyEngine] the key has no sound:', err));
  }

  noteOff(): void {
    const key = this.key;
    releaseAfterAttack(this.attack, () => { if (key === this.key) this.workletNode?.port.postMessage({ type: 'noteOff' }); });
  }

  override dispose(): void {
    super.dispose();
    if (PxtoneKeyEngine.keyInstance === this) PxtoneKeyEngine.keyInstance = null;
  }
}
