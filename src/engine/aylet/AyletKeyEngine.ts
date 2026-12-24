/**
 * AyletKeyEngine.ts - the keyboard voice of the songs the aylet wasm plays (.strc, .pt3, .ay with a PT3 module).
 *
 * Their replayers have no note-on: a key loads a copy of the song that holds only that note (ayletKeyCopy.ts), and the
 * release stops it. A second worklet node has its own wasm, so the playing song on AyletEngine is not touched.
 */
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull, getTrackerStoreRef } from '@/stores/storeAccess';
import type { Pattern } from '@/types';
import { keyOnWholeSongPlayer } from '../wholeSongKeyboard';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { AyletEngine } from './AyletEngine';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

export class AyletKeyEngine extends AyletEngine implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  private static keyInstance: AyletKeyEngine | null = null;
  /** Bumped by every key and release: a key whose copy is still being made when its release comes must not start. */
  private key = 0;
  /** The key still waiting for the engine: its release follows it. */
  private attack: Promise<void> | null = null;

  protected override get logsLoads(): boolean { return false; }

  static override getInstance(): AyletKeyEngine {
    const held = AyletKeyEngine.keyInstance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (AyletKeyEngine.keyInstance = new AyletKeyEngine());
  }

  static override hasInstance(): boolean {
    return !!AyletKeyEngine.keyInstance && !AyletKeyEngine.keyInstance._disposed;
  }

  /** 0-based instrument, XM note. The AY formats have no key velocity. */
  noteOn(instrument: number, xmNote: number): void {
    this.attack = this.startKey(++this.key, instrument + 1, xmNote)
      .catch((err) => console.error('[AyletKeyEngine] the key has no sound:', err));
  }

  noteOff(): void {
    const key = this.key;
    releaseAfterAttack(this.attack, () => { if (key === this.key) this.stop(); });
  }

  private async startKey(key: number, sample: number, xmNote: number): Promise<void> {
    const file = (getFormatStoreRefOrNull()?.getState() as { ayFileData?: ArrayBuffer | null } | undefined)?.ayFileData;
    if (!file) return;
    const { patterns, patternOrder } = getTrackerStoreRef().getState() as { patterns: Pattern[]; patternOrder: number[] };
    const { ayletKeyCopy, hasAyletInstruments } = await import('./ayletKeyCopy');
    const bytes = new Uint8Array(file);
    if (!hasAyletInstruments(bytes)) { keyOnWholeSongPlayer('This AY tune'); return; }
    const [copy] = await Promise.all([ayletKeyCopy(bytes, patterns, patternOrder, sample, xmNote), this.ready()]);
    if (key !== this.key || this._disposed) return;
    this.attack = null;
    if (copy) this.workletNode?.port.postMessage({ type: 'loadModule', moduleData: copy, track: -1 });
    else this.stop(); // the format has no such note: the key before it ends all the same
  }

  override dispose(): void {
    super.dispose();
    if (AyletKeyEngine.keyInstance === this) AyletKeyEngine.keyInstance = null;
  }
}
