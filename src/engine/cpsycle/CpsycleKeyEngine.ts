/**
 * CpsycleKeyEngine.ts - the keyboard voice of Psycle songs (.psy).
 *
 * The player has no note-on: a key loads a copy of the song that holds only that note (cps_edit_key in cpsycle_grid.c), and
 * the release stops it. A second worklet node has its own wasm, so the playing song on CpsycleEngine is not touched.
 */
import { keyOnWholeSongPlayer, silentKeyNotice } from '../wholeSongKeyboard';
import { cpsycleKeyCopy } from './cpsycleEditWasm';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { CpsycleEngine } from './CpsycleEngine';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

export class CpsycleKeyEngine extends CpsycleEngine implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  private static keyInstance: CpsycleKeyEngine | null = null;
  /** Bumped by every key and release: a key let go before the wasm is ready must not start. */
  private key = 0;
  /** The key still waiting for the engine: its release follows it. */
  private attack: Promise<void> | null = null;

  static override getInstance(): CpsycleKeyEngine {
    const held = CpsycleKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (CpsycleKeyEngine.keyInstance = new CpsycleKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!CpsycleKeyEngine.keyInstance && !CpsycleKeyEngine.keyInstance._disposed;
  }

  /** 0-based machine, XM note, velocity 0-64: the level of the output, since Psycle has no volume that every machine reads. */
  noteOn(instrument: number, xmNote: number, velocity: number): void {
    const key = ++this.key;
    this.stop();
    const file = (getFormatStoreRefOrNull()?.getState() as { psycleFileData?: ArrayBuffer | null } | undefined)?.psycleFileData;
    if (!file) return;
    this.attack = Promise.all([cpsycleKeyCopy(new Uint8Array(file), instrument + 1, xmNote), this.ready()])
      .then(([copy]) => {
        if (key !== this.key || this._disposed) return;
        this.attack = null;
        if (typeof copy === 'number') {
          const name = `Psycle machine ${instrument + 1}`;
          silentKeyNotice(name, copy === -4
            ? `${name} is a Windows plugin that DEViLBOX does not have, so it makes no sound on the keyboard or in the song.`
            : `${name} has no note in this song, so a key has no sound to play.`);
          return;
        }
        this.output.gain.value = velocity / 64;
        this.workletNode?.port.postMessage({ type: 'loadModule', moduleData: copy.buffer });
      })
      .catch((err) => {
        console.error('[CpsycleKeyEngine] the key has no sound:', err);
        keyOnWholeSongPlayer('This Psycle song'); // PSY2 songs have no pattern reader
      });
  }

  noteOff(): void {
    const key = this.key;
    releaseAfterAttack(this.attack, () => { if (key === this.key) this.stop(); });
  }

  override dispose(): void {
    super.dispose();
    if (CpsycleKeyEngine.keyInstance === this) CpsycleKeyEngine.keyInstance = null;
  }
}
