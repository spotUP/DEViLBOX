/**
 * T0astKeyEngine.ts - the keyboard voice of T0AST songs (.t0ast).
 *
 * A second worklet node with its own wasm holds the song's instruments and plays them through the replayer's own
 * note-on, which stops the sequencer of its node: the playing song on T0astEngine is not touched.
 */
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import { T0astEngine } from './T0astEngine';

export class T0astKeyEngine extends T0astEngine {
  private static keyInstance: T0astKeyEngine | null = null;
  /** The song file whose instruments the worklet holds, and its load. */
  private held: ArrayBuffer | null = null;
  private loading: Promise<void> | null = null;

  static override getInstance(): T0astKeyEngine {
    const held = T0astKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (T0astKeyEngine.keyInstance = new T0astKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!T0astKeyEngine.keyInstance && !T0astKeyEngine.keyInstance._disposed;
  }

  /** The open song's instruments; the template's when no song is open. */
  override ensureModule(): Promise<void> {
    const file = (getFormatStoreRefOrNull()?.getState() as { t0astFileData?: ArrayBuffer | null } | undefined)?.t0astFileData;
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
      (err) => console.error('[T0astKeyEngine] the edit is not heard on keys:', err),
    );
  }

  override dispose(): void {
    super.dispose();
    if (T0astKeyEngine.keyInstance === this) T0astKeyEngine.keyInstance = null;
  }
}
