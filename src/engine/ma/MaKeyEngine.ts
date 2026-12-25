/**
 * MaKeyEngine.ts - the keyboard voice of Music Assembler songs (.ma).
 *
 * The player's note-on starts the bare wave, without the instrument's envelope, vibrato and arpeggio. So a key loads the
 * song with only that note in it (maKeyModule), and the release stops it. It is a second worklet node, so the playing
 * song on MaEngine is not touched.
 */
import { maKeyModule } from '@/lib/export/MusicAssemblerExporter';
import { keyOnWholeSongPlayer, silentKeyNotice } from '../wholeSongKeyboard';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { MaEngine } from './MaEngine';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

const openSong = () => (getFormatStoreRefOrNull()?.getState() as { maFileData?: ArrayBuffer | null } | undefined)?.maFileData ?? null;

export class MaKeyEngine extends MaEngine implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  protected override readonly feedsMeters = false;
  private static keyInstance: MaKeyEngine | null = null;
  /** Bumped by every key and release: a key let go before the wasm is ready must not start. */
  private key = 0;
  /** The key still waiting for the engine: its release follows it. */
  private attack: Promise<void> | null = null;
  /** The instrument editor's changes to `editedSong`: every key loads the file anew, so every key gets them again. */
  private edits = new Map<string, { type: 'setInstrumentParam'; instrument: number; param: string; value: number }>();
  private editedSong: ArrayBuffer | null = null;

  static override getInstance(): MaKeyEngine {
    const held = MaKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (MaKeyEngine.keyInstance = new MaKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!MaKeyEngine.keyInstance && !MaKeyEngine.keyInstance._disposed;
  }

  /** 0-based instrument, XM note, velocity 0-64 (the level of the output). */
  override noteOn(instrument: number, xmNote: number, velocity: number): void {
    const key = ++this.key;
    const song = openSong();
    const copy = song ? maKeyModule(song, instrument, xmNote) : null;
    if (!copy) { // no such note: the key before it ends all the same
      this.stop();
      if (song) silentKeyNotice('Music Assembler range', 'Music Assembler has only the notes C-0 to B-3, so this key has no sound. Play in a lower or higher octave.');
      else keyOnWholeSongPlayer('Music Assembler');
      return;
    }
    this.attack = this.ready()
      .then(() => {
        if (key !== this.key || this._disposed) return;
        this.attack = null;
        this.output.gain.value = velocity / 64;
        const port = this.workletNode?.port;
        port?.postMessage({ type: 'loadModule', moduleData: copy, subsong: 0 });
        if (song === this.editedSong) for (const edit of this.edits.values()) port?.postMessage(edit);
      })
      .catch((err) => console.error('[MaKeyEngine] the key has no sound:', err));
  }

  /** An edit in the instrument editor: heard on the next key. */
  setInstrumentParam(instrument: number, param: string, value: number): void {
    const song = openSong();
    if (song !== this.editedSong) this.edits.clear();
    this.editedSong = song;
    this.edits.set(`${instrument} ${param}`, { type: 'setInstrumentParam', instrument, param, value });
  }

  /** The base stop also clears the song's channel meters. */
  override stop(): void {
    this.workletNode?.port.postMessage({ type: 'stop' });
  }

  override noteOff(): void {
    const key = this.key;
    releaseAfterAttack(this.attack, () => { if (key === this.key) this.stop(); });
  }

  override dispose(): void {
    super.dispose();
    if (MaKeyEngine.keyInstance === this) MaKeyEngine.keyInstance = null;
  }
}
