/**
 * MusicMakerKeyEngine.ts - the keyboard voice of MusicMaker V8 songs (.mm4, .mm8, .sdata).
 *
 * The player has no note-on: a key loads the song with only that note in it (musicMakerKeyModule), and the release stops it.
 * It is a second worklet node, so the playing song on MusicMakerEngine is not touched.
 */
import { musicMakerKeyModule } from '@/lib/import/formats/MusicMakerParser';
import { silentKeyNotice } from '../wholeSongKeyboard';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { MusicMakerEngine } from './MusicMakerEngine';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

export class MusicMakerKeyEngine extends MusicMakerEngine implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  private static keyInstance: MusicMakerKeyEngine | null = null;
  /** Bumped by every key and release: a key let go before the wasm is ready must not start. */
  private key = 0;
  /** The key still waiting for the engine: its release follows it. */
  private attack: Promise<void> | null = null;

  static override getInstance(): MusicMakerKeyEngine {
    const held = MusicMakerKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (MusicMakerKeyEngine.keyInstance = new MusicMakerKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!MusicMakerKeyEngine.keyInstance && !MusicMakerKeyEngine.keyInstance._disposed;
  }

  /** 0-based instrument, XM note, velocity 0-64 (the level of the output). */
  noteOn(instrument: number, xmNote: number, velocity: number): void {
    const key = ++this.key;
    const song = (getFormatStoreRefOrNull()?.getState() as { musicMakerFileData?: ArrayBuffer | null } | undefined)?.musicMakerFileData;
    const copy = song ? musicMakerKeyModule(song, instrument, xmNote) : null;
    if (!copy) { // no such note: the key before it ends all the same
      this.stop();
      if (song) silentKeyNotice('MusicMaker range', 'MusicMaker has only the notes C-1 to B-3, so this key has no sound. Play in a lower or higher octave.');
      return;
    }
    this.attack = this.ready()
      .then(() => {
        if (key !== this.key || this._disposed) return;
        this.attack = null;
        this.output.gain.value = velocity / 64;
        this.workletNode?.port.postMessage({ type: 'loadModule', module: copy });
      })
      .catch((err) => console.error('[MusicMakerKeyEngine] the key has no sound:', err));
  }

  noteOff(): void {
    const key = this.key;
    releaseAfterAttack(this.attack, () => { if (key === this.key) this.stop(); });
  }

  override dispose(): void {
    super.dispose();
    if (MusicMakerKeyEngine.keyInstance === this) MusicMakerKeyEngine.keyInstance = null;
  }
}
