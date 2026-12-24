/**
 * StoneTrackerKeyEngine.ts - the keyboard voice of StoneTracker songs (.spm + .sps).
 *
 * The player has no note-on: a key loads a copy of the song that holds only that note (stoneTrackerKeyCopy), and the release
 * stops it. A second worklet node has its own wasm, so the playing song on StoneTrackerEngine is not touched.
 */
import { stoneTrackerKeyCopy } from '@/lib/import/formats/StoneTrackerParser';
import { silentKeyNotice } from '../wholeSongKeyboard';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { StoneTrackerEngine } from './StoneTrackerEngine';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

export class StoneTrackerKeyEngine extends StoneTrackerEngine implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  private static keyInstance: StoneTrackerKeyEngine | null = null;
  /** Bumped by every key and release: a key let go before the wasm is ready must not start. */
  private key = 0;
  /** The key still waiting for the engine: its release follows it. */
  private attack: Promise<void> | null = null;

  static override getInstance(): StoneTrackerKeyEngine {
    const held = StoneTrackerKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (StoneTrackerKeyEngine.keyInstance = new StoneTrackerKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!StoneTrackerKeyEngine.keyInstance && !StoneTrackerKeyEngine.keyInstance._disposed;
  }

  /** 0-based sample, XM note, velocity 0-64 (the level of the output). */
  noteOn(instrument: number, xmNote: number, velocity: number): void {
    const key = ++this.key;
    const state = getFormatStoreRefOrNull()?.getState() as { stoneTrackerFileData?: ArrayBuffer | null; stoneTrackerSampleData?: ArrayBuffer | null } | undefined;
    const song = state?.stoneTrackerFileData, sampleData = state?.stoneTrackerSampleData;
    const copy = song && sampleData ? stoneTrackerKeyCopy(new Uint8Array(song), instrument + 1, xmNote) : null;
    if (!copy) { // no such note: the key before it ends all the same
      this.stop();
      if (song && sampleData) silentKeyNotice('StoneTracker range', 'StoneTracker has only the notes C-1 to B-3, so this key has no sound. Play in a lower or higher octave.');
      return;
    }
    this.attack = this.ready()
      .then(() => {
        if (key !== this.key || this._disposed) return;
        this.attack = null;
        this.output.gain.value = velocity / 64;
        this.workletNode?.port.postMessage({ type: 'loadModule', moduleData: copy.buffer, sampleData });
      })
      .catch((err) => console.error('[StoneTrackerKeyEngine] the key has no sound:', err));
  }

  noteOff(): void {
    const key = this.key;
    releaseAfterAttack(this.attack, () => { if (key === this.key) this.stop(); });
  }

  override dispose(): void {
    super.dispose();
    if (StoneTrackerKeyEngine.keyInstance === this) StoneTrackerKeyEngine.keyInstance = null;
  }
}
