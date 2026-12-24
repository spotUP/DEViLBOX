/**
 * BeRoTrackerKeyEngine.ts - the keyboard voice of BeRoTracker songs (.brt).
 *
 * A second worklet node with its own wasm holds the song's instruments and plays them through the replayer's own
 * note-on, which stops the sequencer of its node: the playing song on BeRoTrackerEngine is not touched.
 */
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import { BeRoTrackerEngine } from './BeRoTrackerEngine';

export class BeRoTrackerKeyEngine extends BeRoTrackerEngine {
  private static keyInstance: BeRoTrackerKeyEngine | null = null;
  /** The song file whose instruments the worklet holds, and its load. */
  private held: ArrayBuffer | null = null;
  private loading: Promise<void> | null = null;

  static override getInstance(): BeRoTrackerKeyEngine {
    const held = BeRoTrackerKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (BeRoTrackerKeyEngine.keyInstance = new BeRoTrackerKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!BeRoTrackerKeyEngine.keyInstance && !BeRoTrackerKeyEngine.keyInstance._disposed;
  }

  /** The open song's instruments; the template's when no song is open. */
  override ensureModule(): Promise<void> {
    const file = (getFormatStoreRefOrNull()?.getState() as { beRoTrackerFileData?: ArrayBuffer | null } | undefined)?.beRoTrackerFileData;
    if (!file) return super.ensureModule();
    if (file !== this.held || !this.loading) {
      this.held = file;
      this.loading = this.loadTune(file).catch((err: unknown) => { this.loading = null; throw err; });
    }
    return this.loading;
  }

  /** An edit in the instrument editor: heard on the next key. */
  setInstrumentParam(instrument: number, param: string, value: number): void {
    this.ensureModule().then(
      () => this.workletNode?.port.postMessage({ type: 'setInstrumentParam', instrument, param, value }),
      (err) => console.error('[BeRoTrackerKeyEngine] the edit is not heard on keys:', err),
    );
  }

  override dispose(): void {
    super.dispose();
    if (BeRoTrackerKeyEngine.keyInstance === this) BeRoTrackerKeyEngine.keyInstance = null;
  }
}
