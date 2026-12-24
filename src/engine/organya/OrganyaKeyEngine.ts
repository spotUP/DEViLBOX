/**
 * OrganyaKeyEngine.ts - the keyboard voice of Organya songs (.org).
 *
 * organya.h has no note-on: a key loads a copy of the song that holds only that note (organyaKeyCopy), and the release
 * stops it. A second worklet node has its own wasm, so the playing song on OrganyaEngine is not touched.
 */
import { organyaKeyCopy, ORGANYA_MELODY_TRACKS } from '@/lib/import/formats/organyaGrid';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { OrganyaEngine } from './OrganyaEngine';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

export class OrganyaKeyEngine extends OrganyaEngine implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  private static keyInstance: OrganyaKeyEngine | null = null;
  /** Bumped by every key and melody release: a key let go before the wasm is ready must not start. */
  private key = 0;
  /** The key still waiting for the engine: its release follows it. */
  private attack: Promise<void> | null = null;
  /** The key is a drum: it rings out after the release, as in the song (organya.h ignores a drum's length). */
  private rings = false;

  protected override get logsLoads(): boolean { return false; }

  static override getInstance(): OrganyaKeyEngine {
    const held = OrganyaKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (OrganyaKeyEngine.keyInstance = new OrganyaKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!OrganyaKeyEngine.keyInstance && !OrganyaKeyEngine.keyInstance._disposed;
  }

  /** 0-based instrument (= track), XM note, velocity 0-64. */
  noteOn(instrument: number, xmNote: number, velocity: number): void {
    const key = ++this.key;
    this.rings = instrument >= ORGANYA_MELODY_TRACKS;
    const file = (getFormatStoreRefOrNull()?.getState() as { organyaFileData?: ArrayBuffer | null } | undefined)?.organyaFileData;
    const copy = file ? organyaKeyCopy(new Uint8Array(file), instrument, xmNote, velocity) : null;
    if (!copy) { this.stop(); return; } // no such note: the key before it ends all the same
    this.attack = this.ready()
      .then(() => {
        if (key !== this.key || this._disposed) return;
        this.attack = null;
        this.workletNode?.port.postMessage({ type: 'loadModule', moduleData: copy.buffer });
      })
      .catch((err) => console.error('[OrganyaKeyEngine] the key has no sound:', err));
  }

  noteOff(): void {
    if (this.rings) return;
    const key = this.key;
    releaseAfterAttack(this.attack, () => { if (key === this.key) this.stop(); });
  }

  override dispose(): void {
    super.dispose();
    if (OrganyaKeyEngine.keyInstance === this) OrganyaKeyEngine.keyInstance = null;
  }
}
