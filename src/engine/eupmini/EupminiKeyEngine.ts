/**
 * EupminiKeyEngine.ts - the keyboard voice of Euphony songs (.eup, FM Towns).
 *
 * The player has no note-on: a key loads a copy of the song that holds only that note (eupKeyCopy), and the release stops it.
 * The song has one instrument in DEViLBOX, so every key uses the voice of the song's first note. A second worklet node has
 * its own wasm, so the playing song on EupminiEngine is not touched.
 */
import { eupKeyCopy } from '@/lib/import/formats/EupminiParser';
import { silentKeyNotice } from '../wholeSongKeyboard';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { EupminiEngine } from './EupminiEngine';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

export class EupminiKeyEngine extends EupminiEngine implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  private static keyInstance: EupminiKeyEngine | null = null;
  /** Bumped by every key and release: a key let go before the wasm is ready must not start. */
  private key = 0;
  /** The key still waiting for the engine: its release follows it. */
  private attack: Promise<void> | null = null;

  static override getInstance(): EupminiKeyEngine {
    const held = EupminiKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (EupminiKeyEngine.keyInstance = new EupminiKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!EupminiKeyEngine.keyInstance && !EupminiKeyEngine.keyInstance._disposed;
  }

  /** XM note, velocity 0-64 (the level of the output). The song has one instrument. */
  noteOn(_instrument: number, xmNote: number, velocity: number): void {
    const key = ++this.key;
    const state = getFormatStoreRefOrNull()?.getState() as { eupFileData?: ArrayBuffer | null; eupFmBankData?: ArrayBuffer | null; eupPcmBankData?: ArrayBuffer | null } | undefined;
    const song = state?.eupFileData;
    const copy = song ? eupKeyCopy(song, xmNote) : null;
    if (!copy) { // no such note: the key before it ends all the same
      this.stop();
      if (song) silentKeyNotice('Euphony range', 'Euphony has only the notes C-0 to B-7, so this key has no sound. Play in a lower or higher octave.');
      return;
    }
    this.attack = this.ready()
      .then(() => {
        if (key !== this.key || this._disposed) return;
        this.attack = null;
        this.output.gain.value = velocity / 64;
        this.workletNode?.port.postMessage({ type: 'loadModule', moduleData: copy.buffer, fmBank: state?.eupFmBankData ?? undefined, pcmBank: state?.eupPcmBankData ?? undefined });
      })
      .catch((err) => console.error('[EupminiKeyEngine] the key has no sound:', err));
  }

  noteOff(): void {
    const key = this.key;
    releaseAfterAttack(this.attack, () => { if (key === this.key) this.stop(); });
  }

  override dispose(): void {
    super.dispose();
    if (EupminiKeyEngine.keyInstance === this) EupminiKeyEngine.keyInstance = null;
  }
}
