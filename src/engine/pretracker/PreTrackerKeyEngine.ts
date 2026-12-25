/**
 * PreTrackerKeyEngine.ts - the keyboard voice of PreTracker songs (.prt).
 *
 * The player has no note-on: a key loads the song with only that note in it (preTrackerKeyModule), and the release stops it.
 * It is a second worklet node, so the playing song on PreTrackerEngine is not touched.
 */
import { preTrackerKeyModule } from '@/lib/export/PreTrackerExporter';
import { keyOnWholeSongPlayer, silentKeyNotice } from '../wholeSongKeyboard';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { PreTrackerEngine } from './PreTrackerEngine';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

export class PreTrackerKeyEngine extends PreTrackerEngine implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  protected override readonly feedsMeters = false;
  private static keyInstance: PreTrackerKeyEngine | null = null;
  /** Bumped by every key and release: a key let go before the wasm is ready must not start. */
  private key = 0;
  /** The key still waiting for the engine: its release follows it. */
  private attack: Promise<void> | null = null;

  static override getInstance(): PreTrackerKeyEngine {
    const held = PreTrackerKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (PreTrackerKeyEngine.keyInstance = new PreTrackerKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!PreTrackerKeyEngine.keyInstance && !PreTrackerKeyEngine.keyInstance._disposed;
  }

  /** 0-based instrument, XM note, velocity 0-64 (the level of the output). */
  noteOn(instrument: number, xmNote: number, velocity: number): void {
    const key = ++this.key;
    const song = (getFormatStoreRefOrNull()?.getState() as { preTrackerFileData?: ArrayBuffer | null } | undefined)?.preTrackerFileData;
    const copy = song ? preTrackerKeyModule(song, instrument, xmNote) : null;
    if (!copy) { // no such note: the key before it ends all the same
      this.stop();
      if (song) silentKeyNotice('PreTracker range', 'PreTracker has only the notes C-1 to B-5, so this key has no sound. Play in a lower or higher octave.');
      else keyOnWholeSongPlayer('PreTracker');
      return;
    }
    this.attack = this.ready()
      .then(() => {
        if (key !== this.key || this._disposed) return;
        this.attack = null;
        this.output.gain.value = velocity / 64;
        const port = this.workletNode?.port;
        port?.postMessage({ type: 'loadModule', moduleData: copy });
        if (PreTrackerEngine.hasInstance()) for (const edit of PreTrackerEngine.getInstance().instrumentEdits.values()) port?.postMessage(edit);
        port?.postMessage({ type: 'play' });
      })
      .catch((err) => console.error('[PreTrackerKeyEngine] the key has no sound:', err));
  }

  /** The base stop also clears the song's channel meters. */
  override stop(): void {
    this.workletNode?.port.postMessage({ type: 'stop' });
  }

  noteOff(): void {
    const key = this.key;
    releaseAfterAttack(this.attack, () => { if (key === this.key) this.stop(); });
  }

  override dispose(): void {
    super.dispose();
    if (PreTrackerKeyEngine.keyInstance === this) PreTrackerKeyEngine.keyInstance = null;
  }
}
