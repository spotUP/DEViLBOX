/**
 * RobHubbardSTKeyEngine.ts - the keyboard voice of Rob Hubbard ST songs (.rho).
 *
 * The player has no note-on: a key loads a copy of the song that holds only that note (rhstKeyCopy), and the release stops
 * it. It runs nuade's robhubbardst player in a worklet node of its own, so the playing song (UADE or NuadeEngine) is not touched.
 */
import { isRobHubbardSTFormat, rhstKeyCopy, rhstKeyRange } from '@/lib/import/formats/RobHubbardSTParser';
import { xmNoteToString } from '@/lib/xmConversions';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import { WASMSingletonBase, createWASMAssetsCache, type WASMAssetsCache, type WASMLoaderConfig } from '@engine/wasm/WASMSingletonBase';
import { silentKeyNotice } from '../wholeSongKeyboard';
import type { WholeSongKeyboardEngine } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

export class RobHubbardSTKeyEngine extends WASMSingletonBase implements WholeSongKeyboardEngine {
  readonly takesNotes = true;
  private static instance: RobHubbardSTKeyEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();
  /** Bumped by every key and release: a key let go before the wasm is ready must not start. */
  private key = 0;
  /** The key still waiting for the engine: its release follows it. */
  private attack: Promise<void> | null = null;

  private constructor() {
    super();
    this.initialize(RobHubbardSTKeyEngine.cache);
  }

  static getInstance(): RobHubbardSTKeyEngine {
    const held = RobHubbardSTKeyEngine.instance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (RobHubbardSTKeyEngine.instance = new RobHubbardSTKeyEngine());
  }

  static hasInstance(): boolean {
    return !!RobHubbardSTKeyEngine.instance && !RobHubbardSTKeyEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return { dir: 'nuade', workletFile: 'Nuade.worklet.js', wasmFile: 'Nuade.wasm', jsFile: 'Nuade.js' };
  }

  protected createNode(): void {
    const { wasmBinary, jsCode } = RobHubbardSTKeyEngine.cache;
    this.workletNode = new AudioWorkletNode(this.audioContext, 'nuade-processor', { numberOfOutputs: 1, outputChannelCount: [2] });
    this.workletNode.port.onmessage = ({ data }: MessageEvent<{ type: string; message?: string }>) => {
      if (data.type === 'ready') this._resolveInit?.();
      else if (data.type === 'error') console.error('[RobHubbardSTKeyEngine] the key has no sound:', data.message);
    };
    this.workletNode.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: this.audioContext.sampleRate });
    this.workletNode.connect(this.output);
  }

  /** 0-based instrument, XM note, velocity 0-64 (the level of the output). */
  noteOn(instrument: number, xmNote: number, velocity: number): void {
    const key = ++this.key;
    const state = getFormatStoreRefOrNull()?.getState() as { uadeEditableFileData?: ArrayBuffer | null; nuadeFileData?: ArrayBuffer | null } | undefined;
    const song = [state?.uadeEditableFileData, state?.nuadeFileData].find((b) => b && isRobHubbardSTFormat(b));
    const copy = song ? rhstKeyCopy(song, instrument, xmNote) : null;
    if (!song || !copy || typeof copy === 'string') { // no such note: the key before it ends all the same
      this.stop();
      const range = song && copy === 'no note' ? rhstKeyRange(song) : null;
      if (range) silentKeyNotice('Rob Hubbard ST range', `Rob Hubbard ST has only the notes ${xmNoteToString(range.low)} to ${xmNoteToString(range.high)}, so this key has no sound. Play in a lower or higher octave.`);
      if (copy === 'not played') silentKeyNotice(`Rob Hubbard ST ${instrument}`, `The song never plays instrument ${instrument + 1} and the file gives it no volume, so this key has no sound.`);
      return;
    }
    this.attack = this.ready()
      .then(() => {
        if (key !== this.key || this._disposed) return;
        this.attack = null;
        this.output.gain.value = velocity / 64;
        this.workletNode?.port.postMessage({ type: 'loadModule', bytes: copy.buffer, playerId: 'robhubbardst', fileName: 'key.rho' });
        this.workletNode?.port.postMessage({ type: 'play' });
      })
      .catch((err) => console.error('[RobHubbardSTKeyEngine] the key has no sound:', err));
  }

  noteOff(): void {
    const key = this.key;
    releaseAfterAttack(this.attack, () => { if (key === this.key) this.stop(); });
  }

  private stop(): void {
    this.workletNode?.port.postMessage({ type: 'stop' });
  }

  override dispose(): void {
    super.dispose();
    if (RobHubbardSTKeyEngine.instance === this) RobHubbardSTKeyEngine.instance = null;
  }
}
