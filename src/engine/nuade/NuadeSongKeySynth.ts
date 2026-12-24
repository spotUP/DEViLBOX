/**
 * NuadeSongKeySynth.ts - the keyboard voice of an instrument that only its song's own player can make.
 *
 * A key starts the instrument on a second player that the nuade worklet holds on the song's module with every voice
 * parked (nuade-wasm patches 0009-0012). The key order and the output hold are MedleySynth's. A format gives its
 * module test, its player and the note number its C key routine takes.
 */
import { useFormatStore } from '@/stores/useFormatStore';
import { getInstrumentStoreRefOrNull } from '@/stores/storeAccess';
import { NuadeEngine } from '@/engine/nuade/NuadeEngine';
import { MedleySynth } from '@/engine/medley/MedleySynth';

export interface NuadeKeyFormat {
  playerId: string;
  fileName: string;
  isModule: (bytes: Uint8Array) => boolean;
  /** A real module of the format: the instrument bank when the loaded song is another format. Silent without one. */
  standaloneUrl?: string;
}

/** Fetched standalone modules, once per session each. */
const standalone = new Map<string, Promise<ArrayBuffer | null>>();

function loadStandalone(url: string): Promise<ArrayBuffer | null> {
  let load = standalone.get(url);
  if (!load) {
    load = fetch(encodeURI(url))
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${url}: HTTP ${r.status}`))))
      .catch((e: unknown) => { standalone.delete(url); console.error('[nuade] standalone module load failed:', e); return null; });
    standalone.set(url, load);
  }
  return load;
}

/**
 * The module's instrument a key plays, 0-based; null when the module has none.
 * shortcut: an instrument outside its song has no record of its own, so it plays the standalone module's instrument
 * with that number (wrapped), until its type gets an editable config like SynTracker's.
 */
export function instrumentInModule(index: number, exists: (index: number) => boolean): number | null {
  let count = 0;
  while (exists(count)) count++;
  return count > 0 && index >= 0 ? index % count : null;
}

export abstract class NuadeSongKeySynth extends MedleySynth {
  protected abstract readonly format: NuadeKeyFormat;
  private _unwatch: (() => void) | null = null;

  /** The editors change the instruments in the store: a held key follows them (keyBytes decides whether a byte changed). */
  override triggerAttack(note?: string | number, time?: number, velocity?: number): void {
    this._unwatch ??= getInstrumentStoreRefOrNull()?.subscribe(() => this.refreshHeldKey()) ?? null;
    super.triggerAttack(note, time, velocity);
  }

  override dispose(): void {
    this._unwatch?.();
    this._unwatch = null;
    super.dispose();
  }

  /** The loaded song's module (it can play on UADE or on nuade), else the format's standalone module. */
  protected songModule(): ArrayBuffer | null {
    const { uadeEditableFileData, nuadeFileData } = useFormatStore.getState();
    return [uadeEditableFileData, nuadeFileData].find((b) => b && this.format.isModule(new Uint8Array(b))) ?? null;
  }

  /** The bytes the key player opens for `module`; SynTracker writes the edited instruments into a copy. */
  protected keyBytes(module: ArrayBuffer): ArrayBuffer { return module; }

  protected override async loadKeyModule(): Promise<ArrayBuffer | null> {
    const { standaloneUrl, playerId, fileName } = this.format;
    const module = this.songModule() ?? (standaloneUrl ? await loadStandalone(standaloneUrl) : null);
    if (!module) return null;
    const bytes = this.keyBytes(module);
    await NuadeEngine.getInstance().keyLoad(bytes, playerId, fileName);
    return bytes;
  }

  protected abstract override startKey(module: ArrayBuffer, midi: number): void;
}
